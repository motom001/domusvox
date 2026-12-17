# Install on a NAS with Docker

DomusVox runs on any device in your home network that is always on and can run Docker containers: a NAS (Synology, QNAP, UGREEN, Unraid, TrueNAS), a mini PC or a Raspberry Pi. The image is built for both common processor types (amd64 and arm64), so Docker picks the right one by itself. A Homey Pro does not run DomusVox; DomusVox runs next to it and talks to it over the home network.

!!! note "What runs today"
    Today the container shows the demo house. Once DomusVox connects to your smart home (milestone "My home"), the same container shows your own house, and its data lives in the folder you set up below.

## With Docker Compose (recommended)

1. Create a folder on the NAS, for example `docker/domusvox`.
2. Put the file [`docker-compose.yml`](https://github.com/motom001/domusvox/blob/main/deploy/docker-compose.yml) from the repository into it.
3. Start it:

    ```sh
    docker compose up -d
    ```

4. Open `http://<address-of-the-NAS>:8080` in the browser of the hallway tablet, then [install it as an app](hallway-tablet.md).

On a Synology NAS, the same file works in **Container Manager → Project → Create**: choose the folder and paste the file. On QNAP it works in **Container Station → Applications → Create**, on UGREEN (UGOS Pro, e.g. DXP4800 Plus) in the **Docker** app under **Project → Create**. Menu names can differ slightly between system versions.

## What the file sets up

| Setting | Why |
| --- | --- |
| Port 8080 | Address for the tablet. If 8080 is taken on the NAS, change the left number, e.g. `"8090:8080"` |
| Folder `domusvox-data` | Answers from OpenStreetMap kept for 30 days (`cache/overpass`, only the rough area, no address), and the versions of your homes (`homes/`, one file per home, and `homes/index.json` with their names, so every device in the house finds them), and what the pages share across devices, such as the contact directory (`docs/`, and `homes/<home>/docs/` per home), and the own settings of each person or tablet (`own/`, named by a hash). Include it in the NAS backup. Keys and passwords in it (smart home, Ablago, tablets) are encrypted |
| Folder `domusvox-keys` | The key for those keys and passwords, created on the first start. Keep a copy apart from the backup of `domusvox-data` (on a USB stick, say): a copy of the data folder alone hands out no keys, and a restore on a new NAS needs both folders. Instead of the folder, a passphrase of at least 16 characters in `DOMUSVOX_SECRET_KEY` works too |
| Folder `domusvox-backups` | The backups of the whole DomusVox (Workbench → Backup), encrypted. Ideally on another disk than `domusvox-data` |
| `restart: unless-stopped` | Starts again after an update or power cut |
| Health check | The NAS shows whether DomusVox is healthy. `http://<nas>:8080/healthz` also names each smart home connection, e.g. `Homey: up` or `Home Assistant: down`; DomusVox stays healthy when one is down |
| Read-only, no extra rights | The container cannot change itself or the NAS |

## Back up and restore

Workbench → **Backup** backs up the whole DomusVox in one file: every home with its floor plans and versions, photos, packages and integrations, tablets and persons with their passkeys and second factors. DomusVox keeps running meanwhile. Left out are the OpenStreetMap answers (fetched again) and signed-in sessions: after a restore everyone signs in again.

- Every backup is **encrypted** with a key derived from the key in `domusvox-keys`. That key never goes into a backup. Download the **emergency sheet** once (on the page); only then can the automatic backup be switched on.
- Each backup can be **downloaded**, checked and deleted. Every Sunday DomusVox restores the newest one as a trial into a temporary folder and checks it.
- **Restore** on the running system: choose the backup, look at the versions then and now, confirm. DomusVox backs up the current state first, puts the backup in place and starts anew.
- **On a new NAS**: write the key line of the emergency sheet into `domusvox-keys/secret.key` before the first start (or copy the old `domusvox-keys` folder), start DomusVox, open Workbench → Backup, **Upload a backup …** and restore it.
- Only someone who sets up every home may back up and restore; a person or tablet of one home may not.

The backup page and the backup itself come from basis-app (`@basis-app/workbench`, `@basis-app/server/backup`).

## Homey Pro

To show your own devices, connect DomusVox to your Homey Pro: [Connect Homey Pro](homey.md).

## Updates

```sh
docker compose pull && docker compose up -d
```

**Workbench → Versions and packages** shows which version runs, its channel and when it was built, so you can see whether the update arrived.

Use a fixed version such as `ghcr.io/motom001/domusvox:0.3.0` in the file if you want to decide yourself when to update. Every release lists its changes on [GitHub](https://github.com/motom001/domusvox/releases) and can be verified with `gh attestation verify`.

### Update by itself every night

If you want to follow a channel without doing anything, let a second container pull the new image and restart DomusVox. Watchtower does that; the original project is no longer maintained, so take the maintained fork [nicholas-fedor/watchtower](https://github.com/nicholas-fedor/watchtower). Add this to the same `docker-compose.yml`:

```yaml
services:
  domusvox:
    image: ghcr.io/motom001/domusvox:next   # or :beta, :latest
    labels:
      com.centurylinklabs.watchtower.enable: "true"
    # … everything else as before

  watchtower:
    image: nickfedor/watchtower:latest
    container_name: watchtower
    restart: unless-stopped
    environment:
      TZ: Europe/Berlin
    # Only containers with the label above, every night at 04:30, old images removed.
    command: --label-enable --cleanup --schedule "0 30 4 * * *"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
```

Then `docker compose up -d` once. From then on the NAS fetches the new image at 04:30, after the night's `next` (03:00) is out, and DomusVox starts again with it; your data folder stays as it is. `docker logs watchtower` shows what it did.

| Channel | New image | Good for |
| --- | --- | --- |
| `next` | every night with changes on main | trying the newest state on your own NAS |
| `beta` | Mondays | early users |
| `latest` | a beta after 7 days without a critical bug | everyone |

!!! warning "Watchtower may control Docker"
    Watchtower needs the Docker socket and can therefore start and stop every container on the NAS. The label keeps it to DomusVox. Leave it out if you do not want that, and update by hand as above.

## Who may write the data folder

Nothing to set by hand: no PUID/PGID, no `chown`. DomusVox starts as root only for a moment, looks who owns `domusvox-data` and then runs as that user for good. A folder Docker created as root (and `domusvox-keys`, `domusvox-backups` next to it) goes to the image's user (1000). For this the container needs `cap_add: [SETUID, SETGID, CHOWN]` next to `cap_drop: [ALL]`, as in `deploy/docker-compose.yml`. If something is missing, DomusVox's address (`http://<nas>:8080`) shows a page instead of DomusVox: it says what is wrong (the missing rights, or a folder it cannot write, with the folder, the ids and the command that fixes it) and links the help. Once the folder can be written, DomusVox starts by itself; after adding the rights, start the container again.

## Accounts for people

Tablets on the wall are paired once and need no sign-in. Everyone who sets DomusVox up from their own laptop or phone gets an account: in the Workbench under **People**, add the person and give them the setup link (QR code); they choose a passkey or a password there. Whoever may set up needs a passkey or an authenticator app as well. The accounts lie in `domusvox-data/persons/`, encrypted like the keys ([Person accounts](../concept/24-accounts.md)).

Passkeys (fingerprint, face, device PIN) only work when DomusVox is opened over **HTTPS with a name**, for example through the reverse proxy of the NAS with its certificate (`https://domusvox.example.lan`), or on `localhost`. On `http://<address-of-the-NAS>:8080` people sign in with a password and the code from an authenticator app.

## Privacy

DomusVox runs only in your home network. Do not forward port 8080 on your internet router.
