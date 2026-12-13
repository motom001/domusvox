# zigbee2mqtt verbinden

DomusVox liest deine Zigbee-Geräte direkt aus zigbee2mqtt, über den MQTT-Broker, mit dem zigbee2mqtt spricht: Lampen, Schalter und Steckdosen (mit ihrer Leistung, wenn sie messen), Rollläden, Fensterkontakte, Rauch-, Gas- und Wassermelder, Bewegungsmelder, Temperatur- und Feuchtesensoren und Heizkörperthermostate. Lampen und Steckdosen schaltest du, Rollläden fährst du und Thermostate stellst du vom Flur-Tablet aus. Homey oder Home Assistant braucht es dazwischen nicht, ein Cloud-Konto auch nicht.

Das Passwort des Brokers bleibt auf dem Gerät, auf dem DomusVox läuft (zum Beispiel dein NAS). Das Flur-Tablet sieht es nie; es spricht nur mit DomusVox.

## 1. Ein Benutzer am Broker

Gib DomusVox einen eigenen Benutzer am Broker, zum Beispiel `domusvox` in der Passwortdatei von Mosquitto. Er muss unter dem Basis-Topic von zigbee2mqtt lesen und schreiben dürfen (`zigbee2mqtt/#`, wenn du es nicht geändert hast); DomusVox schreibt nur `…/set` und `…/get`.

## 2. DomusVox Bescheid geben

Öffne **Werkbank → Smart Home**, wähle **zigbee2mqtt hinzufügen** und trage ein:

- **MQTT-Broker**: seine Adresse im Heimnetz, zum Beispiel `192.168.1.40` (dann gilt Port 1883) oder `mqtts://broker.local:8883` für eine verschlüsselte Verbindung. Heißt das `base_topic` von zigbee2mqtt nicht `zigbee2mqtt`, häng es als Pfad an: `mqtt://broker.local/mein-topic`.
- **Benutzer** und **Passwort** am Broker.

DomusVox verbindet sich sofort und listet die Geräte, die zigbee2mqtt kennt. Nimmt der Broker Benutzer oder Passwort nicht an, versucht DomusVox es nicht von selbst wieder, damit der Broker es nicht sperrt; korrigiere sie unter **Ändern**.

Das Passwort liegt im Datenordner auf dem Server und wird nie wieder angezeigt; lass es unter **Ändern** leer, dann bleibt es.

### Oder mit Umgebungsvariablen

```sh
ZIGBEE2MQTT_URL=mqtt://192.168.1.40:1883
ZIGBEE2MQTT_USERNAME=domusvox
ZIGBEE2MQTT_PASSWORD=hier-das-passwort
```

`ZIGBEE2MQTT_PASSWORD_FILE` liest es aus einer Datei (Docker Secrets), `ZIGBEE2MQTT_BASE_TOPIC` setzt das Basis-Topic. Ein Broker ohne Benutzer geht nur so: Benutzer und Passwort weglassen. Im Protokoll steht `zigbee2mqtt: reading zigbee2mqtt/ on 192.168.1.40:1883`; das Passwort steht nie darin.

## Namen und Räume

zigbee2mqtt kennt keine Räume. Nennst du Geräte zum Beispiel `Erdgeschoss/Küche/Deckenlampe`, zeigt DomusVox `Deckenlampe` und bietet `Küche` und `Erdgeschoss` als Orte an. Umbenennen in zigbee2mqtt bricht in DomusVox nichts: Geräte werden an ihrer Zigbee-Adresse erkannt.

## Zusammen mit Home Assistant oder Homey

Alle lassen sich gleichzeitig verbinden. Ein Zigbee-Gerät, das Home Assistant auch kennt (über ZHA oder über die MQTT-Discovery von zigbee2mqtt), erscheint nur einmal, aus zigbee2mqtt, das dem Gerät am nächsten ist. Ein Raum, in dem schon die Home-Assistant-Fassung steckt, funktioniert weiter.

## Gut zu wissen

- zigbee2mqtt hält Gerätezustände standardmäßig nicht auf dem Broker. DomusVox fragt Lampen, Steckdosen und Rollläden beim Verbinden nach ihrem; Sensoren mit Batterie schlafen und erscheinen mit ihrer nächsten Meldung.
- `battery` (Prozent) und `battery_low` eines Geräts gehören zu ihm: Eine schwache Batterie nennt die Statuszeile ruhig mit ihrem Raum, eine leere zeigt das Gerät als nicht erreichbar. Ohne `battery_low` gilt eine Batterie ab 20 % als schwach (**Batterie schwach ab** in der Werkbank unter **Smart Home**).
- Hält zigbee2mqtt an, graut DomusVox seine Geräte aus und sagt es.
- Gruppen und Szenen von zigbee2mqtt erscheinen noch nicht.
