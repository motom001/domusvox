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
| Folder `domusvox-data` | Answers from OpenStreetMap kept for 30 days (`cache/overpass`, only the rough area, no address), later your house data. Include it in the NAS backup |
| `restart: unless-stopped` | Starts again after an update or power cut |
| Health check | The NAS shows whether DomusVox is healthy |
| Read-only, no extra rights | The container cannot change itself or the NAS |

## Homey Pro

To show your own devices, connect DomusVox to your Homey Pro: [Connect Homey Pro](homey.md).

## Updates

```sh
docker compose pull && docker compose up -d
```

Use a fixed version such as `ghcr.io/motom001/domusvox:0.3.0` in the file if you want to decide yourself when to update. Every release lists its changes on [GitHub](https://github.com/motom001/domusvox/releases) and can be verified with `gh attestation verify`.

## Privacy

DomusVox runs only in your home network. Do not forward port 8080 on your internet router.
