# Homey Pro verbinden

DomusVox zeigt, was dein Homey Pro weiß: Lichter, Fenster- und Türkontakte, Garagentore, Rollläden und Temperaturen. Lichter kannst du vom Flur-Tablet aus schalten und Rollläden bewegen. DomusVox spricht mit Homey nur in deinem Heimnetz, über Homeys lokale Web-API. Für die Verbindung braucht es kein Athom-Cloud-Konto.

Der API-Schlüssel bleibt auf dem Gerät, auf dem DomusVox läuft (zum Beispiel dein NAS). Das Flur-Tablet sieht ihn nie, es spricht nur mit DomusVox.

## 1. API-Schlüssel in Homey anlegen

1. Öffne die Homey-Web-App oder die Homey-App und gehe zu **Einstellungen → API-Schlüssel**.
2. Lege einen neuen Schlüssel an, Name `DomusVox`.
3. Erlaube nur, was DomusVox braucht:
    - **Geräte ansehen** und **Geräte steuern**
    - **Zonen ansehen**
4. Kopiere den Schlüssel. Homey zeigt ihn nur einmal.

## 2. Homeys Adresse finden

In der Homey-App unter **Einstellungen → Allgemein** (oder in der Geräteliste deines Routers) steht Homeys IP-Adresse, zum Beispiel `192.168.1.20`. Gib Homey im Router eine feste Adresse, damit sie sich nicht ändert.

## 3. DomusVox Bescheid geben

Mit Docker Compose ([Auf einem NAS installieren](install-nas.md)) legst du neben `docker-compose.yml` eine Datei `homey.env` an:

```sh
HOMEY_ADDRESS=192.168.1.20
HOMEY_API_KEY=hier-den-Schlüssel-einfügen
```

Dann entfernst du in `docker-compose.yml` das `#` vor den beiden `env_file`-Zeilen und startest neu mit `docker compose up -d`. Im Protokoll steht `Homey: connecting to http://192.168.1.20`. Den Schlüssel schreibt DomusVox nie ins Protokoll.

Ohne Docker: `HOMEY_ADDRESS=192.168.1.20 HOMEY_API_KEY=... npx domusvox --host 0.0.0.0`.

| Einstellung | Wirkung |
| --- | --- |
| `HOMEY_ADDRESS` | Homeys Adresse im Heimnetz (`http://` wird ergänzt, wenn es fehlt) |
| `HOMEY_API_KEY` | Der Schlüssel aus Schritt 1 |
| `HOMEY_API_KEY_FILE` | Statt des Schlüssels selbst: eine Datei, die ihn enthält (Docker Secrets) |
| `HOMEY_POLL_MS` | Wie oft DomusVox die Zustände liest, in Millisekunden (Standard 1000) |

## 4. Räume

DomusVox legt jedes Homey-Gerät in den Raum, dessen Name zu seiner Homey-Zone passt: Eine Lampe in der Zone „Küche“ kommt in den Raum „Küche“ oder „Kitchen“ (Groß- und Kleinschreibung, Umlaute und Sprache spielen keine Rolle). Gibt es keinen solchen Raum, versucht DomusVox die Zone darüber. Geräte, deren Zonen zu keinem Raum passen, werden noch nicht angezeigt; benenne dann die Zone oder den Raum passend um.

Kontaktsensoren gelten als Fenster, außer der Name sagt Tür oder Tor („Haustür“, „Front door“, „Garagentor“). Homey-Geräte der Klasse Garagentor sind Tore.

## Was DomusVox liest

| Homey | DomusVox |
| --- | --- |
| Klasse Licht, oder Steckdose als Licht, mit `onoff` | Licht, schaltbar |
| `alarm_contact` | Fenster, Tür oder Tor: offen oder zu |
| Klasse Garagentor, `garagedoor_closed` | Tor: offen oder zu |
| Klasse Rollläden mit `windowcoverings_set` | Rollladen, bewegbar |
| Sensor oder Thermostat mit `measure_temperature` | Temperatur |
| Klasse Kamera | Kamera (das Live-Bild kommt später) |

Antwortet Homey nicht, zeigt jedes Gerät „antwortet nicht“, nie einen geratenen Zustand, und DomusVox versucht es von selbst weiter.

## Datenschutz und Sicherheit

- DomusVox spricht nur mit Homey und mit den Browsern in deinem Heimnetz. Leite seinen Port im Internet-Router nicht weiter.
- Wer in deinem Heimnetz DomusVox öffnen kann, kann die gezeigten Lichter schalten, wie mit der Homey-App auf einem gemeinsamen Tablet. Benutzerkonten kommen später.
- Geräte- und Zonennamen gehen an das Flur-Tablet, damit es sie anzeigen kann. DomusVox speichert sie nicht, und sie verlassen dein Heimnetz nie.
