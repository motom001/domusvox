# Home Assistant verbinden

DomusVox zeigt, was dein Home Assistant weiß: Lampen, Fenster- und Türsensoren, Garagentore und Tore, Rollläden und Jalousien, Temperaturen, Luftfeuchte, Lüfter, Kameras, Bodenfeuchte und Bewässerungsventile. Lampen schaltest du und Rollläden fährst du vom Flur-Tablet aus. DomusVox spricht mit Home Assistant nur in deinem Heimnetz, über dessen WebSocket-Schnittstelle, und erfährt jede Änderung in dem Moment, in dem Home Assistant sie kennt. Ein Cloud-Konto ist nicht beteiligt.

Der Zugriffstoken bleibt auf dem Gerät, auf dem DomusVox läuft (zum Beispiel dein NAS). Das Flur-Tablet sieht ihn nie; es spricht nur mit DomusVox.

Homey und Home Assistant lassen sich gleichzeitig verbinden. Jedes Gerät gehört zu dem System, aus dem es kommt. Taucht eine Lampe in beiden auf (weil Home Assistant Homey spiegelt, zum Beispiel), setze nur eine der beiden in einen Raum. Ein Zigbee-Gerät, das auch aus zigbee2mqtt kommt, erscheint nur einmal, aus zigbee2mqtt ([zigbee2mqtt verbinden](zigbee2mqtt.md)).

## 1. Langlebigen Zugriffstoken anlegen

1. Öffne Home Assistant und klicke unten links auf deinen Namen (dein **Profil**).
2. Öffne den Reiter **Sicherheit** und scrolle zu **Langlebige Zugriffstoken**.
3. Wähle **Token erstellen** und nenne ihn `DomusVox`.
4. Kopiere den Token. Home Assistant zeigt ihn nur einmal.

Ein Token darf, was sein Benutzer darf. Willst du das begrenzen, lege in Home Assistant einen eigenen Benutzer `DomusVox` ohne Administratorrechte an und erstelle den Token als dieser Benutzer.

## 2. Adresse von Home Assistant finden

Es ist die Adresse, mit der du Home Assistant öffnest, zum Beispiel `http://homeassistant.local:8123` oder `http://192.168.1.30:8123`. Ohne `http://` und Port ergänzt DomusVox den üblichen Port 8123. Gib Home Assistant im Router eine feste Adresse, damit sie sich nicht ändert.

Läuft Home Assistant auf demselben NAS wie DomusVox, klappt meist die Adresse des NAS mit Port 8123. Sonst starte DomusVox ebenfalls mit `network_mode: host` und nimm `127.0.0.1:8123`.

Nimm lieber die Adresse im Heimnetz als eine öffentliche Internetadresse. Eine öffentliche `https://`-Adresse geht auch, wenn ihr Zertifikat gültig ist.

## 3. DomusVox Bescheid geben

Öffne **Werkbank → Smart Home**, wähle **Home Assistant hinzufügen**, gib Adresse und Token ein und tippe auf **Verbinden**. DomusVox probiert die Verbindung sofort und sagt, ob Home Assistant den Token annimmt.

Nimmt Home Assistant den Token nicht an, versucht DomusVox es nicht von selbst wieder: Home Assistant würde die Adresse von DomusVox nach ein paar Fehlversuchen sperren. Lege einen neuen Token an und gib ihn unter **Ändern** ein.

Adresse und Token liegen auf dem Server im Datenordner (`/data/integrations/homes/<haus>/homeassistant.json`, nur für DomusVox lesbar; jedes Zuhause hat sein eigenes), der Token wird nie wieder angezeigt. Um später die Adresse zu ändern, wähle **Ändern** und lass den Token leer, dann bleibt er. Ohne Datenordner (kein Volume unter `/data`) hält die Verbindung nur bis zum nächsten Neustart des Containers.

Bis DomusVox Benutzerkonten hat, kann das jede Person ändern, die DomusVox in deinem Heimnetz öffnen kann.

### Oder mit Umgebungsvariablen

Mit Docker Compose ([Auf einem NAS installieren](install-nas.md)) schreibst du die Einstellungen in eine Datei `homeassistant.env` neben `docker-compose.yml`:

```sh
HOMEASSISTANT_ADDRESS=http://192.168.1.30:8123
HOMEASSISTANT_TOKEN=hier-den-token-einfuegen
```

Trage die Datei unter `env_file` in `docker-compose.yml` ein und starte neu mit `docker compose up -d`. Im Protokoll steht `Home Assistant: connecting to http://192.168.1.30:8123`. Den Token schreibt es nie hinein.

Ohne Docker: `HOMEASSISTANT_ADDRESS=192.168.1.30 HOMEASSISTANT_TOKEN=... npx domusvox --host 0.0.0.0`.

Umgebungsvariablen haben Vorrang vor der Werkbank: Home Assistant erscheint dort dann als eingerichtet und lässt sich nur in der Datei ändern.

| Einstellung | Was sie tut |
| --- | --- |
| `HOMEASSISTANT_ADDRESS` | Adresse von Home Assistant (`http://` und Port 8123 werden ergänzt, wenn sie fehlen) |
| `HOMEASSISTANT_TOKEN` | Der Token aus Schritt 1 |
| `HOMEASSISTANT_TOKEN_FILE` | Statt des Tokens selbst: eine Datei, die ihn enthält (Docker Secrets) |

Läuft DomusVox als Home-Assistant-Add-on mit Zugriff auf die Home-Assistant-Schnittstelle, verbindet es sich von selbst mit diesem Home Assistant; ein Token ist dann nicht nötig.

## 4. Geschosse, Räume und Geräte

Die **Etagen** und **Bereiche** von Home Assistant werden zu Geschossen und Räumen in DomusVox: Ein leeres Haus bietet an, sie zu übernehmen, damit du sie nicht noch einmal eintippst (Werkbank → Smart Home → **Räume aus Home Assistant**). Bereiche ohne Etage kommen ins Erdgeschoss; Bereiche außerhalb des Hauses, etwa der Garten, bleiben weg.

Geräte kommen wie bei Homey in die Räume: Eine Lampe im Bereich „Küche“ kommt in den Raum „Küche“; hat eine Entität keinen eigenen Bereich, zählt der Bereich ihres Geräts. Wie du Räume wählst und woran ein Gerät sitzt, steht unter [Homey Pro verbinden, Schritt 4](homey.md#4-gerate-in-raume-legen).

## Von 3D Floorplan kommend

Hast du dein Haus in 3D Floorplan gezeichnet, dem Grundriss-Planer für Home Assistant, bringst du es mit, statt es neu zu zeichnen:

1. Exportiere das Haus in 3D Floorplan (dasselbe JSON-Format, das sein Import liest, `schemaVersion` 1).
2. Öffne in DomusVox **Werkbank → Grundriss**. Unter **Wie willst du anfangen?** wähle **Plan mitbringen**, oder öffne direkt `plan-import.html`.
3. Wähle die Datei. DomusVox liest sie im Browser und zeigt, was mitkommt (Geschosse, Räume, Türen, Fenster, Geräte), eine Zeichnung je Geschoss und was zurückbleibt und warum.
4. **Plan übernehmen**. Er wird eine neue Version des geöffneten Zuhauses: Name und Adresse bleiben, und der bisherige Plan bleibt in den Versionen.

Die Wände entstehen wie in 3D Floorplan aus den Räumen. Türen und Fenster sitzen in der nächsten Wand mit der Größe ihrer Vorlage. Lampen, Fenstersensoren, Rollläden, Temperatursensoren und Kameras, die eine Home-Assistant-Entität nennen, werden Geräte mit denselben Kennungen wie über die Verbindung oben, ihre Live-Zustände erscheinen also sofort. Grundstück, Dach, Treppen und Möbel bleiben vorerst zurück; die Prüfung listet sie auf. DomusVox liest nur das Dateiformat: Code von 3D Floorplan ist nicht Teil von DomusVox.

## Was DomusVox liest

| Home Assistant | DomusVox |
| --- | --- |
| `light.*` | Lampe, schaltbar |
| `binary_sensor.*` der Klasse Fenster oder Öffnung | Fenster: offen oder zu |
| `binary_sensor.*` der Klasse Tür | Tür: offen oder zu |
| `binary_sensor.*` der Klasse Garagentor, `cover.*` der Klasse Garage oder Tor | Tor: offen oder zu |
| `cover.*` der Klasse Rollladen, Jalousie, Rollo, Vorhang, Markise oder Fenster, oder ohne Klasse | Rollladen, fahrbar (auf eine Stellung oder auf und zu) |
| `sensor.*` der Klasse Temperatur (°C, °F oder K) | Temperatur in °C |
| `sensor.*` der Klasse Luftfeuchte | Luftfeuchte in % |
| `fan.*` (Stufe aus `percentage`) | Lüfter, schaltbar |
| `climate.*` (`current_temperature`, `temperature`, `hvac_action`) | Thermostat: gemessene und eingestellte Temperatur, in der Liste ½ °C wärmer oder kälter stellbar |
| `sensor.*` der Klasse moisture | Bodenfeuchte in % |
| `valve.*` | Ventil: Bewässerungsventil oder Stellantrieb einer Fußbodenheizungsschleife, offen oder zu, schaltbar (`open_valve`, `close_valve`) |
| `lock.*` | Elektrisches Türschloss: abgeschlossen, aufgeschlossen oder klemmt; abschließen mit einem Tipp, aufschließen nur auf einem Tablet, das einrichten darf, und erst nach Rückfrage (`lock`, `unlock`) |
| `switch.*` der Klasse outlet | Zwischenstecker: an oder aus, schaltbar. Im Plan an einen Heizlüfter oder Ölradiator gehängt, zeigt er sich vor dem Gehen, mit dem Fenster, wenn eins im Raum offen ist |
| `media_player.*` (Geräteklasse speaker oder keine) | Lautsprecher: was er spielt und wie laut; spielt und hält an mit einem Tipp (`media_play`, `media_pause`) |
| `binary_sensor.*` der Klasse smoke, carbon_monoxide, gas, heat oder moisture | Melder: still oder löst aus; ein auslösender Melder füllt den Bildschirm des Flur-Tablets mit dem Raum in Worten |
| `binary_sensor.*` der Klasse motion, occupancy oder presence | Bewegungsmelder: Bewegung oder keine, nur angezeigt |
| `camera.*` | Kamera (das Livebild kommt später) |
| `vacuum.*`, `lawn_mower.*`, `humidifier.*`, `water_heater.*`, `siren.*`, andere Abdeckungen, Fernseher und Receiver | Anderes Gerät mit neutralem Symbol: an oder aus, wo Home Assistant es sagt, nur angezeigt |

Ausgeblendete und deaktivierte Entitäten sowie Einstellungen und Diagnosewerte eines Geräts (Batterie, Signal) bleiben weg. Einen Zustand, den Home Assistant nicht kennt (`unavailable`, `unknown`), zeigt DomusVox als „antwortet nicht“, nie geraten. Bricht die Verbindung ab, zeigen alle Geräte „antwortet nicht“, und DomusVox verbindet sich von selbst wieder.

## Batterien

Ein Batteriesensor desselben Geräts (`sensor.*` der Klasse battery in Prozent, `binary_sensor.*` der Klasse battery als schwach) gehört zu dem Kontakt, Thermostat oder Bewegungsmelder, den er versorgt. Wird eine Batterie schwach, nennt die Statuszeile sie ruhig mit ihrem Raum: „2 Batterien schwach: Küchenfenster, Thermostat Flur“. Meldet Home Assistant selbst „schwach“, gilt das; sonst gilt eine Batterie ab 20 % als schwach, was du in der Werkbank unter **Smart Home** (**Batterie schwach ab**) ändern kannst. Ein Gerät mit leerer Batterie zeigt sich als nicht erreichbar, nie als geschlossen.

## Kamerabilder

Ein Tipp auf eine Kamera im Flurblick zeigt ihr Bild mit der Uhrzeit, zu der es
aufgenommen wurde. **Live ansehen** zeigt das bewegte Bild; es endet nach zwei
Minuten von selbst. DomusVox holt das Bild über den Kamera-Proxy von Home
Assistant und reicht es an das Tablet weiter: Der Token bleibt auf dem
DomusVox-Server, nichts wird gespeichert. Kamerabilder sehen nur Tablets, die
schalten dürfen.

## Klingeln

Klingeln und Sprechanlagen, die Home Assistant als Ereignis-Entität der Klasse
*doorbell* zeigt, klingeln auf dem Wand-Tablet: Eine Minute lang sagt der ganze
Bildschirm „Es klingelt“ mit dem Namen der Tür und der Uhrzeit, nie nur mit Ton.
**Wer ist da?** zeigt die Kamera desselben Geräts (Video-Klingel), sonst eine
Kamera an derselben Tür, sonst die einzige Kamera im Raum.

## Datenschutz und Sicherheit

- DomusVox spricht nur mit Home Assistant und mit den Browsern in deinem Heimnetz. Gib seinen Port im Internet-Router nicht frei.
- Jede Person in deinem Heimnetz, die DomusVox öffnen kann, kann die angezeigten Lampen schalten. Benutzerkonten kommen später.
- Namen von Etagen, Bereichen und Geräten gehen ans Flur-Tablet, damit es sie zeigen kann. Sie verlassen dein Heimnetz nie.
- Der Standort des Zuhauses in Home Assistant (Einstellungen → System → Allgemein) bleibt auf dem DomusVox-Server und erscheint nur in der Werkbank. Erst wenn du **Adresse vorschlagen** tippst, geht die Position an OpenStreetMap (Nominatim), um die Adresse nachzuschlagen; übernommen wird nichts, bevor du sie bestätigst.
