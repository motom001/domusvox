# Ergebnisse an die Hausautomation geben

DomusVox rechnet Dinge aus, die keine Zentrale selbst weiß: ob vor dem Gehen noch etwas offen ist, welche Wartung fällig ist, später Lüftungshinweise, Schimmelrisiko und WLAN-Ausleuchtung. Home Assistant, Homey und MQTT können diese Ergebnisse lesen. So siehst du sie am PC und nutzt sie in Automationen, auch ohne Tablet (Epic [#540](https://github.com/motom001/domusvox/issues/540)).

Es gehen nur DomusVox' eigene Ergebnisse hinaus. Ein Fenstersensor aus Homey bleibt Homeys; DomusVox schickt ihn nie als zweiten Sensor zurück (ein Gerät, eine Quelle).

## Was hinausgeht

| Gruppe | Werte | Voreinstellung |
| --- | --- | --- |
| Status | Hausstatus (ok, Achtung), etwas offen, offene und gekippte Fenster, offene Türen und Tore, Lichter an, nicht erreichbare Geräte; offen und Lichter an je Raum | an |
| Wartung | Status je Eintrag (ok, bald, fällig), nächster Termin, Anzahl fällig | an |
| Elektrik | Spannungsfall, Kabelverlust, Kabel zu dünn je Stromkreis (Planwerte) | aus |

Jeder Wert hat eine feste Kennung (zum Beispiel `room.kitchen.open`), einen Datentyp (binär, Zahl, Auswahl, Text, Datum, Ereignis), eine Einheit, wo es eine gibt, und seine Grundlage (gemessen, angenommen, geplant).

## Zentrale koppeln

Eine Zentrale koppelt sich wie ein Flur-Tablet und bekommt dieselben Rechte: ihre Rolle und, sobald Wohnungen eingerichtet sind, ihre Wohnungen.

1. Einen Koppelcode für eine Zentrale erstellen (Werkbank → Tablets; bis die Werkbank Zentralen anbietet: `POST /api/tablets/pairings` mit `{ "name": "Home Assistant", "role": "view", "kind": "hub" }` von einem Gerät mit Einrichten-Recht).
2. Die Zentrale schickt den Code einmal: `POST /api/pair/hub` mit `{ "code": "…" }`. Die Antwort enthält einmalig ihren Schlüssel (`dvx_…`); die Zentrale bewahrt ihn auf und schickt ihn als `Authorization: Bearer dvx_…`.
3. Die Zentrale liest `GET /api/export` (alle Werte jetzt) und hält `GET /api/export/events` offen: zuerst ein Ereignis `entries` mit allem, danach `changed` mit `{ entries, removed }`.

Mit mehreren Häusern auf dem Server `?home=<id>` anhängen.

## Datenschutz

Home Assistant speichert Werte lange. Offene Fenster, Lichter und Lüften verraten, wann jemand zu Hause ist. Deshalb gehen voreingestellt nur Status und Wartung hinaus. Kamerabilder, Namen von Personen oder WLAN-Geräten, Notizen und Dokumente gehen nie hinaus.
