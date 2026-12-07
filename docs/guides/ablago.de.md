# Dokumente aus Ablago verknüpfen

Das Hausgedächtnis hält Handbücher, Garantien und Rechnungen direkt an dem Raum oder Gerät, zu dem sie gehören ([Das Hausgedächtnis](../concept/15-house-memory.md)). Die Dokumente selbst bleiben in [Ablago](https://ablago.app/), der selbst gehosteten Dokumentenablage: DomusVox merkt sich nur einen Verweis. Ohne Ablago funktionieren Verweise auf Webadressen genauso.

## Was du brauchst

- DomusVox läuft auf deinem Server (Container, NAS oder `npx domusvox`), nicht die Online-Demo.
- Ablago im selben Heimnetz.
- Einen API-Schlüssel aus Ablago mit der Stufe **nur lesen** (**Mein Konto → Schnittstellen → API-Schlüssel**). Ablago zeigt ihn einmal; DomusVox behält ihn auf seinem Server, nie auf einem Tablet.

Tipp: Ein eigener Ablago-Benutzer für DomusVox, der nur die Mappen rund ums Haus lesen darf (Heizung, Geräte, Verträge fürs Haus), hält alles andere fern.

## Ablago verbinden

1. Am Flur-Tablet einen Raum öffnen oder unter dem Status **Hausgedächtnis öffnen**.
2. **Zum Hausgedächtnis hinzufügen** → **Dokument** → **Aus Ablago**.
3. Adresse von Ablago (zum Beispiel `http://nas:8080`) und API-Schlüssel eintragen, dann **Ablago verbinden**. DomusVox fragt Ablago einmal, ob der Schlüssel passt.

Danach sucht **Aus Ablago** Mappen nach einem Wort aus dem Titel. Mappe wählen und nach Wunsch ein Dokument darin. Ein Tipp auf den Verweis öffnet später die Mappe in Ablago, mit Ablagos eigener Anmeldung.

**Erledigt** bei einer Wartung kann genauso einen Nachweis aus Ablago tragen, etwa die Rechnung des Heizungsbauers.

## Über die Umgebung einrichten

Im Container können Adresse und Schlüssel auch aus Umgebungsvariablen kommen. Sie haben dann Vorrang und lassen sich in DomusVox nicht ändern:

| Variable | Bedeutung |
| --- | --- |
| `ABLAGO_ADDRESS` | Adresse von Ablago, z. B. `http://nas:8080` |
| `ABLAGO_API_KEY` | der API-Schlüssel (Stufe nur lesen) |
| `ABLAGO_API_KEY_FILE` | stattdessen: eine Datei mit dem Schlüssel, z. B. ein Docker-Secret |

Mit Datenordner (`DOMUSVOX_DATA`) liegt ein in DomusVox eingetragener Schlüssel in `integrations/ablago.json`, nur für den Benutzer des Servers lesbar; ohne bis zum nächsten Neustart.

## Was wohin geht

- DomusVox → Ablago: nur lesende Anfragen mit dem Schlüssel (Mappen suchen, die Dokumentliste einer Mappe lesen).
- Ablago → DomusVox: nichts. Dokumente werden nie kopiert.
- Das Tablet fragt nur den DomusVox-Server; nur Seiten von DomusVox selbst dürfen diese Anfragen stellen.
