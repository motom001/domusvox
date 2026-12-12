# Ergebnisse an die Hausautomation geben

DomusVox rechnet Dinge aus, die keine Zentrale selbst weiß: ob vor dem Gehen noch etwas offen ist, welche Wartung fällig ist, später Lüftungshinweise, Schimmelrisiko und WLAN-Ausleuchtung. Home Assistant, Homey und MQTT können diese Ergebnisse lesen. So siehst du sie am PC und nutzt sie in Automationen, auch ohne Tablet (Epic [#540](https://github.com/motom001/domusvox/issues/540)).

Es gehen nur DomusVox' eigene Ergebnisse hinaus. Ein Fenstersensor aus Homey bleibt Homeys; DomusVox schickt ihn nie als zweiten Sensor zurück (ein Gerät, eine Quelle).

## Was hinausgeht

| Gruppe | Werte | Voreinstellung |
| --- | --- | --- |
| Status | Hausstatus (ok, Achtung), etwas offen, offene und gekippte Fenster, offene Türen und Tore, Lichter an, nicht erreichbare Geräte; offen und Lichter an je Raum | an |
| Wartung | Status je Eintrag (ok, bald, fällig), nächster Termin, Anzahl fällig | an |
| Raumklima | Lüftungshinweis je Raum (keiner, jetzt lüften, Lüfter läuft, Lüfter hilft), Schimmelrisiko je Raum (keins, beobachten, Risiko), Räume zum Lüften, Räume mit Schimmelrisiko; nie die Luftfeuchte selbst | an |
| Elektrik | Spannungsfall, Kabelverlust, Kabel zu dünn je Stromkreis (Planwerte) | aus |
| Tablets | je Tablet: online, Akku, wo es startet; nie für eine Zentrale, die auf eine Wohnung beschränkt ist | an |

Welche Gruppen hinausgehen, wählst du je Zuhause, in der Werkbank mit diesem Zuhause geöffnet. Ein Zuhause ohne eigene Wahl nimmt die bisherige.

Jeder Wert hat eine feste Kennung (zum Beispiel `room.kitchen.open`), einen Datentyp (binär, Zahl, Auswahl, Text, Datum, Ereignis), eine Einheit, wo es eine gibt, und seine Grundlage (gemessen, angenommen, geplant).

## Home Assistant und Homey

Für beide gibt es einen fertigen Client, der Koppeln und Abo übernimmt:

| Zentrale | Client | Installation |
| --- | --- | --- |
| Home Assistant | [domusvox-clients-homeassistant](https://github.com/motom001/domusvox-clients-homeassistant) | HACS, als benutzerdefiniertes Repository vom Typ *Integration* |
| Homey (Pro und Self-Hosted Server) | App `de.domusvox` in [domusvox-clients](https://github.com/motom001/domusvox-clients/tree/main/homey) | vorerst `homey app install`, später App Store |

Beide finden DomusVox von selbst und warten, bis du sie in der Werkbank einlässt (siehe unten); sonst gibst du die Adresse von DomusVox und einen Code aus der Werkbank ein. In Home Assistant wird jeder Raum ein Gerät in seinem Bereich; in Homey fügst du erst das Haus und dann die gewünschten Räume hinzu. Nimm für Home Assistant entweder die Integration oder MQTT, nicht beides, sonst erscheint jeder Wert doppelt.

## Von selbst gefunden

DomusVox meldet sich im Heimnetz per mDNS als `_domusvox._tcp` (TXT: `version`, `id`). Wenn du ein Gerät hinzufügst, schlagen Homey und Home Assistant das gefundene DomusVox vor, du tippst also weder Adresse noch Code:

1. Die Zentrale fragt einmal: `POST /api/pair/hub/request` mit `{ "name": "Homey Pro" }`. Die Antwort ist `{ id, token, expires }` und gilt 10 Minuten. Derselbe Name von derselben Adresse ersetzt die frühere Anfrage; höchstens 5 warten gleichzeitig.
2. Die Werkbank zeigt sie unter **Tablets → An die Hausautomation weitergeben → Wartet auf Verbindung**. Wer einrichten darf, wählt *Lesen* oder *Lesen und handeln* und lässt sie ein oder weist sie ab.
3. Die Zentrale fragt mit ihrem Token nach: `POST /api/pair/hub/request/<id>` mit `{ "token": "…" }`. 202 solange sie wartet, 201 mit `{ tablet, key }` sobald sie eingelassen ist (der Schlüssel kommt einmal), 403 wenn sie abgewiesen wurde, 410 wenn die Zeit abgelaufen ist.

Die Ankündigung lässt sich mit `DOMUSVOX_MDNS=off` abschalten und läuft nie, solange DomusVox nur auf der Loopback-Adresse lauscht. In Docker braucht sie das Netz des Hosts (`network_mode: host`, siehe `deploy/docker-compose.yml`); sonst nimm den Code unten.

## Zentrale mit Code koppeln

Eine Zentrale koppelt sich wie ein Flur-Tablet und bekommt dieselben Rechte: ihre Rolle und, sobald Wohnungen eingerichtet sind, ihre Wohnungen.

1. In der Werkbank unter **Tablets → An die Hausautomation weitergeben** anhaken, was hinausgeht, einen Namen eingeben (zum Beispiel „Home Assistant“) und **Code anzeigen** wählen. Ohne Werkbank: `POST /api/tablets/pairings` mit `{ "name": "Home Assistant", "role": "view", "kind": "hub" }` von einem Gerät mit Einrichten-Recht.
2. Die Zentrale schickt den Code einmal: `POST /api/pair/hub` mit `{ "code": "…" }`. Die Antwort enthält einmalig ihren Schlüssel (`dvx_…`); die Zentrale bewahrt ihn auf und schickt ihn als `Authorization: Bearer dvx_…`.
3. Die Zentrale liest `GET /api/export` (alle Werte jetzt) und hält `GET /api/export/events` offen: zuerst ein Ereignis `entries` mit allem, danach `changed` mit `{ entries, removed }`.

Mit mehreren Häusern auf dem Server `?home=<id>` anhängen.

## Was eine Zentrale tun darf

Eine Zentrale handelt nur mit ihrem eigenen Schlüssel (`Authorization: Bearer dvx_…`), nie mit dem Cookie eines Browsers, und nur mit dem, was sie selbst liest: `POST /api/export/actions`.

| Aktion | Inhalt | Rolle der Zentrale |
| --- | --- | --- |
| Wartung erledigt | `{ "action": "maintenance_done", "entry": "<id>", "date": "JJJJ-MM-TT" }` (Datum optional, sonst heute) | Schalten |
| Tablet neu laden, zum Start, aufwecken | `{ "action": "tablet_command", "tablet": "<id>", "command": "reload" }` (`start`, `wake`) | Schalten |
| Wo ein Tablet startet | `{ "action": "tablet_start_view", "tablet": "<id>", "view": "3d" }` (`plan`, `list`) | Einrichten |

Eine Zentrale mit der Rolle *Ansehen* liest nur. „Wartung erledigt“ wird als neuer Stand unter dem Namen der Zentrale gespeichert, wie eine Änderung von einem Tablet.

## MQTT

Wenn du einen Broker betreibst (zigbee2mqtt bringt einen mit), kann DomusVox seine Ergebnisse selbst dorthin schicken. Home Assistant legt die Entitäten dann per MQTT-Discovery von selbst an; ioBroker, openHAB und Node-RED lesen dieselben Topics.

| Variable | Bedeutung |
| --- | --- |
| `MQTT_URL` | `mqtt://broker:1883`, oder `mqtts://broker:8883` mit TLS |
| `MQTT_USERNAME`, `MQTT_PASSWORD` oder `MQTT_PASSWORD_FILE` | die Anmeldung am Broker, falls er eine verlangt |
| `MQTT_BASE_TOPIC` | Vorgabe `domusvox` |
| `MQTT_DISCOVERY_PREFIX` | Vorgabe `homeassistant` |
| `MQTT_LANGUAGE` | `en` (Vorgabe) oder `de`: Namen der Entitäten in Home Assistant |

Topics: `domusvox/status` (online, offline), `domusvox/<haus>/<kennung als pfad>` mit dem Wert, zum Beispiel `domusvox/demo/room/kitchen/open`, und `…/attributes` mit Zusätzen als JSON. Alles wird gehalten (retained). Jeder Raum wird in Home Assistant ein Gerät, im Bereich mit dem Namen des Raums.

Wer den Broker lesen darf, sieht das ganze Haus. Für Wohnungen bekommt jeder Mieter einen eigenen Broker-Benutzer, der nur seinen Zweig lesen darf; eigene Zweige je Wohnung kommen, sobald die Werkbank sie anbietet ([#534](https://github.com/motom001/domusvox/issues/534)).

## Datenschutz

Home Assistant speichert Werte lange. Offene Fenster, Lichter und Lüften verraten, wann jemand zu Hause ist. Deshalb gehen voreingestellt nur Status und Wartung hinaus. Kamerabilder, Namen von Personen oder WLAN-Geräten, Notizen und Dokumente gehen nie hinaus.
