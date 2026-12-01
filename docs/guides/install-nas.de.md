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
| Ordner `domusvox-data` | Antworten von OpenStreetMap, 30 Tage aufbewahrt (`cache/overpass`, nur das ungefähre Gebiet, keine Adresse), später deine Hausdaten. In die NAS-Sicherung aufnehmen |
| `restart: unless-stopped` | Startet nach einem Update oder Stromausfall wieder |
| Gesundheitsprüfung | Das NAS zeigt, ob DomusVox läuft |
| Nur lesen, keine Zusatzrechte | Der Container kann weder sich selbst noch das NAS verändern |

## Homey Pro

Damit DomusVox deine eigenen Geräte zeigt, verbinde es mit deinem Homey Pro: [Homey Pro verbinden](homey.md).

## Updates

```sh
docker compose pull && docker compose up -d
```

Trag eine feste Version wie `ghcr.io/motom001/domusvox:0.3.0` in die Datei ein, wenn du selbst entscheiden willst, wann aktualisiert wird. Jedes Release nennt seine Änderungen auf [GitHub](https://github.com/motom001/domusvox/releases) und lässt sich mit `gh attestation verify` prüfen.

## Datenschutz

DomusVox läuft nur in deinem Heimnetz. Gib Port 8080 nicht im Internet-Router frei.
