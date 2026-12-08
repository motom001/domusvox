# Das Hausgedächtnis

Ein 3D-Grundriss zeigt, wie das Haus aussieht und was gerade an ist. Das Hausgedächtnis ergänzt, was sich das Haus **merken** soll: wann die Heizung zuletzt gewartet wurde, wo das Handbuch der Waschmaschine liegt, dass hinter der Steckdose die Wasserleitung verläuft. Das Wissen hängt genau dort, wo die Sache ist: an einem Raum, einem Gerät, einem Fenster, einer Wand oder am ganzen Haus. Leitfrage: Renate tippt am Tablet auf den Flur, sieht in Ruhe, dass die Rauchmelder fällig sind, sagt nach dem Prüfen „Erledigt“ und braucht dafür nie ein Handbuch.

## Was sich das Haus merkt

| Art | Beispiel | Was gespeichert wird |
| --- | --- | --- |
| Wartung | Rauchmelder prüfen, alle 12 Monate | Titel, Abstand in Monaten, jedes Mal, wenn sie erledigt wurde (Tag, Notiz und Nachweis nach Wunsch) |
| Dokument | Handbuch der Heizung, Garantie der Spülmaschine, Foto vom Typenschild | Titel, Art (Handbuch, Datenblatt, Garantie, Rechnung, Vertrag, Foto, Sonstiges) und wo es liegt: eine Webadresse oder eine Mappe in Ablago |
| Notiz | „Sicherungskasten hinter der Garderobe, oben links“ | Titel, Text, Tag |
| Gerätedaten | Waschmaschine: Acme W 100, eingebaut am 3. März 2024, Garantie bis 2. März 2027 | Titel, Hersteller, Modell, Tag des Kaufs oder Einbaus, letzter Tag der Garantie (alles freiwillig) |

**Lebenslauf eines Geräts:** Ein Gerät mit Gerätedaten zeigt darunter zugeklappt seinen Lebenslauf: wann es eingebaut wurde, jede erledigte Wartung (mit ihrer Notiz), jede Notiz und das Ende der Garantie, das Neueste zuerst. Kurz bevor die Garantie endet (30 Tage), sagt es der Raum in Ruhe; die Statuszeile bleibt still, denn eine Garantie ist keine Aufgabe. Eine Ablago-Frist am letzten Tag der Garantie wird nicht noch einmal gezeigt (#412).

Der nächste Termin einer Wartung folgt aus dem letzten Mal. Nie erledigt zählt als fällig: Eine neu angelegte Wartung bittet um ein erstes „Erledigt“, statt ein Datum zu raten. **Fällig** heißt, der Tag ist da; **bald** heißt, innerhalb von 30 Tagen. Fällige Wartungen stehen in der Statuszeile und auf dem Ruhebild, bald fällige nur im Raum. Nichts blinkt oder piept; ist es erledigt, ist es weg.

Legt jemand eine Wartung an, bietet DomusVox an, was für dieses Teil üblich ist (Rauchmelder jährlich nach DIN 14676, Wasserfilter alle sechs Monate rückspülen nach DIN EN 806-5, Fensterbeschläge jährlich ölen, am Sicherungskasten mit FI-Schutzschalter alle sechs Monate die Prüftaste drücken …), mit dem Grund in einer Zeile. Ein Vorschlag ist nur ein Angebot und wird nie von selbst gesetzt.

## Dokumente bleiben in Ablago

[Ablago](https://ablago.app/) ist die selbst gehostete Dokumentenablage: Mappen, Volltextsuche, Fristen, Fotos vom Handy. DomusVox speichert **keine Dokumente**, nur Verweise darauf ([Architektur](05-architecture.md)).

- **Ablagos Schnittstelle** (`/api/v1`, geprüft am 06.12.2026): API-Schlüssel mit der Stufe „lesen“ (`Authorization: Bearer dms_…`), Mappen per Suche oder Ansicht, eine Mappe mit ihren Dokumenten, Erinnerungen und Aufgaben; die Beschreibung liegt bei jeder Installation unter `/api/openapi.json`.
- **Der Schlüssel bleibt auf dem Server.** Wie bei Homey werden Adresse und Schlüssel von Ablago einmal in der Werkbank (oder als Umgebungsvariablen) eingetragen und liegen auf dem DomusVox-Server zu Hause. Tablets fragen den DomusVox-Server, der fragt Ablago. Ablago lässt Seiten anderer Adressen ohnehin nicht direkt zu, das passt.
- **Verweis statt Kopie:** Der Eintrag merkt sich die Mappe, nach Wunsch ein Dokument und den Titel beim Verknüpfen. Ein Tipp öffnet die Mappe in Ablago in einem neuen Tab; dort gelten Ablagos eigene Anmeldung und Rechte.
- **Nachweis:** Ein „Erledigt“ kann ein Dokument als Nachweis tragen, etwa die Rechnung des Heizungsbauers. So kann Viktor jede Wartung belegen.
- **Ohne Ablago** geht alles mit Webadressen; nichts im Hausgedächtnis braucht Ablago.
- **Fotos zu Hause (#410):** Die eine Ausnahme von „keine Kopien“ ist ein Foto, direkt am Raum aufgenommen (das Typenschild, das Rohr hinter der Wand). Wo DomusVox auf einem eigenen Server läuft, lässt sich ein Dokument der Art „Foto“ am Tablet aufnehmen oder auswählen. Die Seite zeichnet es neu, höchstens 1600 Pixel breit, als JPEG, sodass das, was die Kamera in die Datei geschrieben hat (Ort, Gerät), auf dem Tablet bleibt, und schickt es an den DomusVox-Server. Der legt es im Datenordner neben den Hausständen ab (`photos/<home>/`), benannt nach dem SHA-256 seiner Bytes. Das Haus merkt sich nur diesen Namen; das Foto geht nie an einen anderen Server. Angenommen werden nur JPEG, PNG und WebP bis 8 MB, erkannt an ihren ersten Bytes. Die Online-Demo hat keinen Server und bietet nur Verweise.

Ablago kennt selbst Fristen (Garantieende, Kündigungsfristen). Sie stehen am Gerät, das die Mappe verlinkt (#412), unter „Fristen in Ablago“: geplante Erinnerungen, die nicht angehalten sind, und offene Aufgaben mit Datum, nur die kommenden, die nächste zuerst. Eine Regel: **Dasselbe erinnert nie doppelt.** An seine Fristen erinnert Ablago, deshalb kommen sie nie in die Statuszeile oder auf den Ruhebildschirm; und eine Frist an dem Tag, an dem eine Wartung desselben Teils fällig ist, gehört zu dieser Wartung und wird nicht noch einmal gezeigt. Jedes Tablet, das das Hausgedächtnis sieht, darf sie sehen (`GET /api/ablago/folders/<id>/deadlines`); in Ablago suchen braucht weiter das Recht zum Einrichten.

## Gespeichert als eigene Folie

Das Hausgedächtnis gehört zum Haus und hat seine Versionen mit (D57, #52), liegt aber getrennt von Gebäude und Wohnung, damit die Übergabe eines Plans keine privaten Notizen mitgibt. In IFCX ist es die Folie **memory**:

- eine Wartung ist ein `IfcTask`, ein Dokumentverweis eine `IfcDocumentReference` mit `Location`, eine Notiz hat keine Klasse;
- jeder Eintrag ist Kind des Teils, um das es geht (Raum, Gerät, Möbel, Wand, Öffnung, Geschoss; das Gebäude für das ganze Haus);
- der Eintrag, wie DomusVox ihn führt, reist in `domusvox::memory` mit, damit auf dem Rückweg nichts verloren geht.

Das ist nah an dem, was Architekten und Gebäudeverwalter schon nutzen: COBie übergibt Wartungsaufgaben und Dokumente je Bauteil auf dieselbe Art. Der **Wartungsnachweis** einer Wohnung (#411) funktioniert wie das Job-Blatt von COBie: eine Seite je Wohnung mit jeder Wartung, den Tagen, an denen sie erledigt wurde (neueste zuerst), und wo der jeweilige Nachweis liegt. Er nimmt die eigenen Räume der Wohnung und was darin ist, die Gemeinschaftsflächen und das ganze Haus, nie eine andere Wohnung. Notizen, die Notizen beim „Erledigt“ und Dokumente, die kein Nachweis sind, bleiben draußen, und die Seite sagt das. Gedruckt oder als Tabelle (CSV) gespeichert wird er aus dem Hausgedächtnis; die Tage in der Tabelle bleiben JJJJ-MM-TT, damit jede Tabellenkalkulation sie richtig sortiert.

## Für wen

| Persona | Wunsch |
| --- | --- |
| Renate | sieht in Ruhe, was in einem Raum fällig ist, und sagt gleich „Erledigt“ |
| Mara | bemerkt eine fällige Wartung im Vorbeigehen in der Statuszeile |
| Viktor | verknüpft Rechnungen und Verträge aus Ablago und kann jede Wartung belegen |
| Ben | verbindet Ablago einmal auf dem Server, mit einem nur lesenden Schlüssel |

## Stufen

**Erste Stufe** (#405): das Gedächtnis im Kern mit seiner Folie (#406), im Raum-Panel (#407), fällige Wartung in der Statuszeile (#408), Verweise aus Ablago (#409).

**Zweite Stufe:** der Wartungsnachweis je Wohnung (#411), Ablagos eigene Fristen am Gerät (#412) Fotos, die zu Hause bleiben (#410), und der Lebenslauf eines Geräts.
