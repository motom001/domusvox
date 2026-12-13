# Homey Pro verbinden

DomusVox zeigt, was dein Homey Pro weiß: Lichter, Fenster- und Türkontakte, Garagentore, Rollläden, Temperaturen, Luftfeuchte, Lüfter, Bodenfeuchte und Bewässerungsventile. Lichter kannst du vom Flur-Tablet aus schalten und Rollläden bewegen. DomusVox spricht mit Homey nur in deinem Heimnetz, über Homeys lokale Web-API. Für die Verbindung braucht es kein Athom-Cloud-Konto.

Der API-Schlüssel bleibt auf dem Gerät, auf dem DomusVox läuft (zum Beispiel dein NAS). Das Flur-Tablet sieht ihn nie, es spricht nur mit DomusVox.

## 1. API-Schlüssel in Homey anlegen

1. Öffne die Homey-Web-App oder die Homey-App und gehe zu **Einstellungen → API-Schlüssel**.
2. Lege einen neuen Schlüssel an, Name `DomusVox`.
3. Erlaube nur, was DomusVox braucht:
    - **Geräte ansehen** und **Geräte steuern**
    - **Zonen ansehen**
    - wahlweise **Standort ansehen**: DomusVox schlägt dir dann beim Einrichten die Adresse aus Homeys Standort vor
4. Kopiere den Schlüssel. Homey zeigt ihn nur einmal.

## 2. Homeys Adresse finden

Vielleicht findet DomusVox Homey selbst: Wenn du **Werkbank → Zuhause festlegen** öffnest, fragt der DomusVox-Server einmal im Heimnetz (mDNS) nach und bietet einen gefundenen Homey mit seiner Adresse an. In Docker klappt das nur mit `network_mode: host`. Wird nichts angeboten, findest du die Adresse so:

In der Homey-App unter **Einstellungen → Allgemein** (oder in der Geräteliste deines Routers) steht Homeys IP-Adresse, zum Beispiel `192.168.1.20`. Gib Homey im Router eine feste Adresse, damit sie sich nicht ändert.

**Homey Self-Hosted Server** (Homey im Docker-Container) hört auf Port **4859**. Gib den Port mit an: `192.168.1.20:4859`. Läuft er auf demselben NAS wie DomusVox:

- Meist klappt die eigene Adresse des NAS mit Port 4859.
- Wenn nicht (zum Beispiel bei einem macvlan-Netz), starte DomusVox ebenfalls mit `network_mode: host` und nimm `127.0.0.1:4859`, oder ergänze `extra_hosts: ["host.docker.internal:host-gateway"]` und nimm `host.docker.internal:4859`.

Nimm keine öffentliche Internetadresse: Homey und DomusVox stehen nebeneinander, und der Schlüssel ginge über das Internet. `https://` klappt nur, wenn Homeys Zertifikat zur Adresse passt, und bei einer reinen IP-Adresse passt es nie.

## 3. DomusVox Bescheid geben

Öffne **Werkbank → Smart Home**, wähle **Homey hinzufügen**, trag Adresse und Schlüssel ein und drück **Verbinden**. DomusVox probiert die Verbindung sofort und sagt, ob Homey den Schlüssel annimmt.

Adresse und Schlüssel liegen dann auf dem Server im Datenordner (`/data/integrations/homes/<haus>/homey.json`, nur für DomusVox lesbar); der Schlüssel wird nie wieder angezeigt. Um später die Adresse zu ändern, wählst du **Ändern** und lässt den Schlüssel leer, dann bleibt er. Ohne Datenordner (kein Volume auf `/data`) gilt die Verbindung nur bis zum Neustart des Containers.

Solange DomusVox keine Benutzerkonten hat, kann das jeder ändern, der DomusVox in deinem Heimnetz öffnen kann.

### Oder mit Umgebungsvariablen

Mit Docker Compose ([Auf einem NAS installieren](install-nas.md)) kannst du Homey stattdessen in einer Datei einrichten. Leg neben `docker-compose.yml` eine Datei `homey.env` an:

```sh
HOMEY_ADDRESS=192.168.1.20
HOMEY_API_KEY=hier-den-Schlüssel-einfügen
```

Dann entfernst du in `docker-compose.yml` das `#` vor den beiden `env_file`-Zeilen und startest neu mit `docker compose up -d`. Im Protokoll steht `Homey: connecting to http://192.168.1.20`. Den Schlüssel schreibt DomusVox nie ins Protokoll.

Ohne Docker: `HOMEY_ADDRESS=192.168.1.20 HOMEY_API_KEY=... npx domusvox --host 0.0.0.0`.

Umgebungsvariablen haben Vorrang vor der Werkbank: Homey steht dort dann als eingerichtet und lässt sich nur in der Datei ändern.

| Einstellung | Wirkung |
| --- | --- |
| `HOMEY_ADDRESS` | Homeys Adresse im Heimnetz (`http://` wird ergänzt, wenn es fehlt) |
| `HOMEY_API_KEY` | Der Schlüssel aus Schritt 1 |
| `HOMEY_API_KEY_FILE` | Statt des Schlüssels selbst: eine Datei, die ihn enthält (Docker Secrets) |
| `HOMEY_POLL_MS` | Wie oft DomusVox die Zustände liest, solange Homeys Echtzeit-Kanal nicht steht, in Millisekunden (Standard 1000) |
| `HOMEY_REALTIME` | `off`, um die Zustände nur abzufragen und nie Homeys Echtzeit-Kanal zu hören |

DomusVox hört Homeys Echtzeit-Kanal, den auch die Homey-App nutzt: Eine Lampe, die du mit der App oder am Schalter schaltest, zeigt das Flur-Tablet sofort. Steht dieser Kanal nicht, liest DomusVox jede Sekunde alle Zustände, bis er wieder da ist.

## 4. Geräte in Räume legen

Öffne **Werkbank → Smart Home**:

1. Öffne das Zuhause, zu dem das Smart Home gehört. Jedes Zuhause hat sein eigenes Smart Home: Ein Homey, das in einem Zuhause verbunden ist, erscheint in keinem anderen. Ist Homey mit einem anderen Zuhause verbunden, holst du es mit **Zu diesem Zuhause holen** hierher.
2. **… Geräte in die vorgeschlagenen Räume legen** übernimmt die Vorschläge:
    - Eine Lampe in der Homey-Zone „Küche“ kommt in den Raum „Küche“ oder „Kitchen“ (Groß- und Kleinschreibung, Umlaute und Sprache spielen keine Rolle, darüberliegende Zonen zählen auch).
    - Heißt kein Raum so, entscheidet die Raumart: Die Zone „Büro“ kommt in den Raum „Office“, „Badezimmer“ in „Bathroom“. Gibt es zwei Räume dieser Art, wählt ein Geschoss im Zonen- oder Gerätenamen („Obergeschoss“, „OG“) einen aus; sonst rät DomusVox nicht.
    - Die Zonen „Garten“, „Terrasse“ und „Balkon“ (oder „Garden“, „Terrace“, „Balcony“) kommen nach draußen, in Garten, Terrasse oder Balkon deines Grundstücks, nie in einen Raum. Fehlt der Bereich noch, legst du das erste Gerät unter **Draußen** von Hand dorthin; DomusVox legt den Bereich dann an. Das Flur-Tablet zeigt diese Geräte unter **Draußen**; die Statuszeile meldet dort nur ein offenes Tor, eine offene Tür oder ein offenes Schloss.
3. Unter **Ohne Raum** kreuzt du die übrigen Geräte an (oder **Alle aus … wählen** für eine ganze Homey-Zone), wählst rechts das Geschoss (oder **Draußen**) und tippst auf ihren Raum. Du kannst Geräte auch auf einen Raum ziehen. **Rückgängig** nimmt den letzten Schritt zurück.
4. Im Reiter eines Geschosses tippst du ein Gerät in seiner Raumkarte an. Rechts änderst du Geschoss und Raum, und unter **Sitzt an** wählst du, wozu das Gerät im Grundriss gehört:
    - Fenster-, Tür- und Torkontakte: das Fenster oder die Tür; der Grundriss zeigt sie dann offen, gekippt oder zu;
    - Lampen: die Leuchte, die du in openPlan3D eingezeichnet hast (Deckenleuchte, Pendelleuchte, Kronleuchter …); der Lichtschein beginnt dann dort;
    - Rollläden: ihr Fenster.

Geräte mit Raum verschwinden aus **Ohne Raum**, so zeigt der Reiter, was noch zu tun ist; du findest sie in ihrem Geschoss. **Aus dem Raum nehmen (nicht anzeigen)** legt ein Gerät zurück, dann zeigt der Plan es nicht.

Kommt in Homey später ein Gerät ohne Raum dazu, fragt die Seite Zuhause unter dem Status: **Neues Gerät: Wo ist es?** Ein Tipp auf **In … legen** übernimmt den vorgeschlagenen Raum; **Räume auswählen** führt hierher; **Später** fragt bei diesen Geräten nicht mehr, sie bleiben in dieser Liste.

Welches Gerät wo sitzt, wird mit dem Haus gespeichert. Springst du zu einer früheren Version des Hauses zurück, kommt auch die alte Zuordnung zurück.

Kontaktsensoren gelten als Fenster, außer der Name sagt Tür oder Tor („Haustür“, „Front door“, „Garagentor“). Homey-Geräte der Klasse Garagentor sind Tore.

## Was DomusVox liest

| Homey | DomusVox |
| --- | --- |
| Klasse Licht, oder Steckdose als Licht, mit `onoff` | Licht, schaltbar |
| `alarm_contact` | Fenster, Tür oder Tor: offen oder zu |
| Klasse Garagentor, `garagedoor_closed` | Tor: offen oder zu |
| Klasse Rollläden mit `windowcoverings_set` | Rollladen, bewegbar |
| Sensor oder Thermostat mit `measure_temperature` (ohne eingestellte Temperatur) | Temperatur |
| Klasse Thermostat oder Heizung mit `target_temperature` | Thermostat: gemessene und eingestellte Temperatur, in der Liste ½ °C wärmer oder kälter stellbar (Wärmebedarf aus `valve_position`) |
| Klasse `valve` mit `onoff` | Stellantrieb (z. B. am Fußbodenheizungsverteiler): offen oder zu, schaltbar |
| `locked` (ohne `alarm_contact`) | Elektrisches Türschloss: abgeschlossen oder aufgeschlossen; abschließen mit einem Tipp, aufschließen nur auf einem Tablet, das einrichten darf, und erst nach Rückfrage |
| Klasse Steckdose (nicht als Licht angezeigt) oder Heizung ohne `target_temperature`, mit `onoff` | Zwischenstecker: an oder aus, schaltbar; mit `measure_power` auch, was er zieht („An, 1.830 W“), und das Gerät daran ist im Plan umrandet, solange es mehr als 5 W zieht. Im Plan an einen Heizlüfter oder Ölradiator gehängt, zeigt er sich vor dem Gehen, mit dem Fenster, wenn eins im Raum offen ist |
| `speaker_playing` (Klasse speaker, mit `speaker_track`, `speaker_artist`, `volume_set`) | Lautsprecher: was er spielt und wie laut; spielt und hält an mit einem Tipp |
| `alarm_smoke`, `alarm_co`, `alarm_gas`, `alarm_heat` oder `alarm_water` (Batterie aus `alarm_battery`) | Melder: still oder löst aus; ein auslösender Melder füllt den Bildschirm des Flur-Tablets mit dem Raum in Worten, eine schwache Batterie zeigt sich vor dem Gehen |
| Sensor oder Thermostat mit `measure_humidity` | Luftfeuchte (ein Klimasensor erscheint zweimal: Temperatur und Luftfeuchte) |
| `alarm_motion` | Bewegungsmelder: Bewegung oder keine, nur angezeigt. Ein Sensor, der auch Temperatur misst, erscheint zweimal: Temperatur und Bewegung |
| Klasse `fan` mit `onoff` (Stufe aus `fan_speed` oder `dim`) | Lüfter, schaltbar |
| Sensor mit `measure_moisture` | Bodenfeuchte in % |
| Klasse `sprinkler` oder `watervalve` mit `onoff` | Bewässerungsventil: offen oder zu (nur angezeigt, nicht geschaltet); mit `meter_water` auch die durchgeflossenen Liter |
| Klasse Kamera | Kamera (das Live-Bild kommt später) |
| Jedes andere Gerät | Anderes Gerät mit neutralem Symbol: an oder aus, wenn es `onoff` hat, nur angezeigt |

Antwortet Homey nicht, zeigt jedes Gerät „antwortet nicht“, nie einen geratenen Zustand, und DomusVox versucht es von selbst weiter.

## Batterien

DomusVox liest `measure_battery` (Prozent) und `alarm_battery` (schwach) jedes Geräts, nicht nur der Rauchmelder; der Ladestand eines Hausspeichers ist keine Batterie zum Wechseln. Wird eine Batterie schwach, nennt die Statuszeile sie ruhig mit ihrem Raum: „2 Batterien schwach: Küchenfenster, Thermostat Flur“. Meldet Homey selbst „schwach“, gilt das; sonst gilt eine Batterie ab 20 % als schwach, was du in der Werkbank unter **Smart Home** (**Batterie schwach ab**) ändern kannst. Ein Gerät mit leerer Batterie zeigt sich als nicht erreichbar, nie als geschlossen.

## Kamerabilder

Ein Tipp auf eine Kamera im Flurblick zeigt das Bild, das ihre Homey-App
bereithält, mit der Uhrzeit, zu der DomusVox es geholt hat. Ein Livebild hat
Homey nicht. Der Schlüssel bleibt auf dem DomusVox-Server, nichts wird
gespeichert. Kamerabilder sehen nur Tablets, die schalten dürfen.

## Klingeln

Ein Homey-Gerät der Klasse *doorbell* klingelt auf dem Wand-Tablet, solange
Homey seinen Alarm (`alarm_generic`) meldet. Hält die Klingel ein Bild in
Homey bereit, zeigt **Wer ist da?** es. Mit einer echten Klingel in Homey noch
nicht ausprobiert.

## Datenschutz und Sicherheit

- DomusVox spricht nur mit Homey und mit den Browsern in deinem Heimnetz. Leite seinen Port im Internet-Router nicht weiter.
- Wer in deinem Heimnetz DomusVox öffnen kann, kann die gezeigten Lichter schalten, wie mit der Homey-App auf einem gemeinsamen Tablet. Benutzerkonten kommen später.
- Geräte- und Zonennamen gehen an das Flur-Tablet, damit es sie anzeigen kann. DomusVox speichert sie nicht, und sie verlassen dein Heimnetz nie.
- Homeys Standort bleibt auf dem DomusVox-Server und erscheint nur in der Werkbank. Erst wenn du **Adresse vorschlagen** tippst, geht die Position an OpenStreetMap (Nominatim), um die Adresse nachzuschlagen; übernommen wird nichts, bevor du sie bestätigst.
