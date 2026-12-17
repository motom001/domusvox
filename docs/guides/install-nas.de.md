# Auf einem NAS mit Docker installieren

DomusVox läuft auf jedem Gerät im Heimnetz, das immer an ist und Docker-Container ausführen kann: ein NAS (Synology, QNAP, UGREEN, Unraid, TrueNAS), ein Mini-PC oder ein Raspberry Pi. Das Image gibt es für beide üblichen Prozessorarten (amd64 und arm64), Docker wählt das passende selbst. Auf einem Homey Pro läuft DomusVox nicht; DomusVox läuft daneben und spricht über das Heimnetz mit ihm.

!!! note "Was heute läuft"
    Heute zeigt der Container das Musterhaus. Sobald DomusVox sich mit deinem Smart Home verbindet (Meilenstein „My home“), zeigt derselbe Container dein eigenes Haus, und seine Daten liegen in dem Ordner, den du unten einrichtest.

## Mit Docker Compose (empfohlen)

1. Lege auf dem NAS einen Ordner an, zum Beispiel `docker/domusvox`.
2. Lege die Datei [`docker-compose.yml`](https://github.com/motom001/domusvox/blob/main/deploy/docker-compose.yml) aus dem Repository hinein.
3. Starte es:

    ```sh
    docker compose up -d
    ```

4. Öffne `http://<Adresse-des-NAS>:8080` im Browser des Flur-Tablets und [installiere es als App](hallway-tablet.md).

Auf einem Synology-NAS funktioniert dieselbe Datei im **Container Manager → Projekt → Erstellen**: Ordner wählen und Datei einfügen. Bei QNAP in der **Container Station → Anwendungen → Erstellen**, bei UGREEN (UGOS Pro, z. B. DXP4800 Plus) in der App **Docker** unter **Projekt → Erstellen**. Die Menünamen können je nach Systemversion leicht abweichen.

## Was die Datei einrichtet

| Einstellung | Warum |
| --- | --- |
| Port 8080 | Adresse für das Tablet. Ist 8080 auf dem NAS belegt, die linke Zahl ändern, z. B. `"8090:8080"` |
| Ordner `domusvox-data` | Antworten von OpenStreetMap, 30 Tage aufbewahrt (`cache/overpass`, nur das ungefähre Gebiet, keine Adresse), und die Versionen deiner Zuhause (`homes/`, eine Datei je Zuhause, dazu `homes/index.json` mit ihren Namen, damit jedes Gerät im Haus sie findet), dazu, was die Seiten auf allen Geräten gleich zeigen, etwa das Adressbuch (`docs/`, und `homes/<zuhause>/docs/` je Zuhause), sowie die eigenen Einstellungen jeder Person und jedes Tablets (`own/`, benannt nach einem Hash). In die NAS-Sicherung aufnehmen. Schlüssel und Passwörter darin (Smart Home, Ablago, Tablets) sind verschlüsselt |
| Ordner `domusvox-keys` | Der Schlüssel dazu, beim ersten Start angelegt. Bewahre eine Kopie getrennt von der Sicherung von `domusvox-data` auf (etwa auf einem USB-Stick): Eine Kopie des Datenordners allein verrät keine Schlüssel, und für eine Wiederherstellung auf einem neuen NAS braucht es beide Ordner. Statt des Ordners geht auch eine Passphrase mit mindestens 16 Zeichen in `DOMUSVOX_SECRET_KEY` |
| Ordner `domusvox-backups` | Die Sicherungen des ganzen DomusVox (Werkbank → Sicherung), verschlüsselt. Am besten auf einer anderen Platte als `domusvox-data` |
| `restart: unless-stopped` | Startet nach einem Update oder Stromausfall wieder |
| Gesundheitsprüfung | Das NAS zeigt, ob DomusVox läuft. `http://<nas>:8080/healthz` nennt dazu jede Smart-Home-Verbindung, z. B. `Homey: up` oder `Home Assistant: down`; DomusVox bleibt gesund, wenn eine ausfällt |
| Nur lesen, keine Zusatzrechte | Der Container kann weder sich selbst noch das NAS verändern |

## Sichern und wiederherstellen

Werkbank → **Sicherung** sichert das ganze DomusVox in einer Datei: jedes Zuhause mit Grundrissen und Versionen, Fotos, Pakete und Integrationen, Tablets und Personen mit ihren Passkeys und zweiten Faktoren. DomusVox läuft dabei weiter. Draußen bleiben die Antworten von OpenStreetMap (werden neu geholt) und angemeldete Sitzungen: Nach einer Wiederherstellung meldet sich jede Person neu an.

- Jede Sicherung ist **verschlüsselt**, mit einem Schlüssel, der aus dem Schlüssel in `domusvox-keys` abgeleitet ist. Dieser Schlüssel kommt nie in eine Sicherung. Lade einmal das **Notfallblatt** herunter (auf der Seite); erst dann lässt sich die automatische Sicherung einschalten.
- Jede Sicherung lässt sich **herunterladen**, prüfen und löschen. Jeden Sonntag spielt DomusVox die neueste zur Probe in einen vorläufigen Ordner und prüft sie.
- **Wiederherstellen** im laufenden Betrieb: Sicherung wählen, Versionen damals und heute ansehen, bestätigen. DomusVox sichert vorher den jetzigen Stand, spielt die Sicherung zurück und startet neu.
- **Auf einem neuen NAS**: Vor dem ersten Start die Schlüsselzeile vom Notfallblatt in `domusvox-keys/secret.key` schreiben (oder den alten Ordner `domusvox-keys` kopieren), DomusVox starten, Werkbank → Sicherung öffnen, **Sicherung hochladen …** und zurückspielen.
- Sichern und wiederherstellen darf nur, wer jedes Zuhause einrichtet; eine Person oder ein Tablet eines einzelnen Zuhauses nicht.

Die Seite und die Sicherung selbst kommen aus basis-app (`@basis-app/workbench`, `@basis-app/server/backup`).

## Homey Pro

Damit DomusVox deine eigenen Geräte zeigt, verbinde es mit deinem Homey Pro: [Homey Pro verbinden](homey.md).

## Updates

```sh
docker compose pull && docker compose up -d
```

**Werkbank → Versionen und Pakete** zeigt, welche Version läuft, ihren Kanal und wann sie gebaut wurde. So siehst du, ob das Update angekommen ist.

Trag eine feste Version wie `ghcr.io/motom001/domusvox:0.3.0` in die Datei ein, wenn du selbst entscheiden willst, wann aktualisiert wird. Jedes Release nennt seine Änderungen auf [GitHub](https://github.com/motom001/domusvox/releases) und lässt sich mit `gh attestation verify` prüfen.

### Jede Nacht von selbst aktualisieren

Wenn du einem Kanal folgen willst, ohne etwas zu tun, lass einen zweiten Container das neue Image holen und DomusVox neu starten. Das macht Watchtower; das ursprüngliche Projekt wird nicht mehr gepflegt, nimm deshalb den gepflegten Fork [nicholas-fedor/watchtower](https://github.com/nicholas-fedor/watchtower). Ergänze in derselben `docker-compose.yml`:

```yaml
services:
  domusvox:
    image: ghcr.io/motom001/domusvox:next   # oder :beta, :latest
    labels:
      com.centurylinklabs.watchtower.enable: "true"
    # … alles andere wie bisher

  watchtower:
    image: nickfedor/watchtower:latest
    container_name: watchtower
    restart: unless-stopped
    environment:
      TZ: Europe/Berlin
    # Nur Container mit dem Label oben, jede Nacht um 04:30, alte Images werden entfernt.
    command: --label-enable --cleanup --schedule "0 30 4 * * *"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
```

Danach einmal `docker compose up -d`. Ab dann holt der NAS um 04:30 das neue Image, nachdem das nächtliche `next` (03:00) erschienen ist, und startet DomusVox damit neu; dein Datenordner bleibt, wie er ist. `docker logs watchtower` zeigt, was passiert ist.

| Kanal | Neues Image | Gut für |
| --- | --- | --- |
| `next` | jede Nacht, wenn sich main geändert hat | den neuesten Stand auf dem eigenen NAS ausprobieren |
| `beta` | montags | frühe Nutzer |
| `latest` | eine Beta nach 7 Tagen ohne kritischen Fehler | alle |

!!! warning "Watchtower darf Docker steuern"
    Watchtower braucht den Docker-Socket und kann damit jeden Container auf dem NAS starten und stoppen. Das Label beschränkt es auf DomusVox. Lass es weg, wenn du das nicht willst, und aktualisiere wie oben von Hand.

## Wer den Datenordner schreiben darf

Nichts von Hand einzustellen: kein PUID/PGID, kein `chown`. DomusVox startet nur einen Moment als root, schaut, wem `domusvox-data` gehört, und läuft dann für immer als dieser Benutzer. Einen Ordner, den Docker als root angelegt hat (und `domusvox-keys`, `domusvox-backups` daneben), bekommt der Benutzer des Images (1000). Dafür braucht der Container `cap_add: [SETUID, SETGID, CHOWN]` neben `cap_drop: [ALL]`, wie in `deploy/docker-compose.yml`. Fehlt etwas, zeigt die Adresse von DomusVox (`http://<nas>:8080`) statt DomusVox eine Seite: Sie sagt, was fehlt (die Rechte oder ein Ordner, den DomusVox nicht schreiben kann, mit dem Ordner, den IDs und dem Befehl, der es behebt), und verlinkt die Hilfe. Sobald der Ordner beschreibbar ist, startet DomusVox von selbst; nach dem Ergänzen der Rechte den Container neu starten.

## Konten für Personen

Tablets an der Wand werden einmal gekoppelt und brauchen keine Anmeldung. Wer DomusVox vom eigenen Laptop oder Handy aus einrichtet, bekommt ein Konto: In der Werkbank unter **Personen** die Person hinzufügen und ihr den Einrichtungslink (QR-Code) geben; dort wählt sie Passkey oder Passwort. Wer einrichten darf, braucht zusätzlich einen Passkey oder eine Authenticator-App. Die Konten liegen in `domusvox-data/persons/`, verschlüsselt wie die Schlüssel ([Personenkonten](../concept/24-accounts.de.md)).

Passkeys (Fingerabdruck, Gesicht, Geräte-PIN) gehen nur, wenn DomusVox über **HTTPS mit einem Namen** geöffnet ist, zum Beispiel über den Reverse Proxy des NAS mit dessen Zertifikat (`https://domusvox.example.lan`), oder auf `localhost`. Unter `http://<Adresse-des-NAS>:8080` melden sich Personen mit Passwort und dem Code einer Authenticator-App an.

## Datenschutz

DomusVox läuft nur in deinem Heimnetz. Gib Port 8080 nicht im Internet-Router frei.
