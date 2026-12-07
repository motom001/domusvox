# Verbindungen und Verläufe

Jede Installation im Haus wird in zwei Stufen erfasst, gleich für Elektrik, Wasser, Heizung, Gas, Netzwerk und alles, was später dazukommt (#464). Leitfrage: Ben weiß sicher, was woran hängt, und trägt das in Minuten ein, ohne zu zeichnen; wo ein Kabel oder Rohr wirklich läuft, ergänzt er später dort, wo er es braucht: vor dem Bohren, als Plan für den Elektriker oder um es im Raum zu sehen (#466).

## Die zwei Stufen

| Stufe | Wort (DE / EN) | Sagt | Beispiel |
| --- | --- | --- | --- |
| 1 | **Verbindung** / **connection** | A ist mit B verbunden, egal welchen Weg die Leitung nimmt | Sicherungskasten → LS F1.3 → Schalter → Badlampe; Hauptventil → Küchenhahn; Switch-Port 3 → Accesspoint |
| 2 | **Verlauf** / **route** | wo diese Verbindung läuft: im Fußboden, in der Decke, in einer Wand, im Erdreich oder auf Putz, als Linie im Grundriss | das Kabel verlässt den Kasten an Klemme X1, geht hoch in die Decke, über die Badtür und hinunter zum Schalter |

Eine Verbindung genügt für sich. Ein Verlauf sagt immer, welche Verbindung er trägt; eine Leitung ohne Verbindung bleibt erlaubt (man weiß, dass dort ein Rohr liegt, aber nicht wohin) und heißt „noch nicht zugeordnet“.

## Verbindung

| Feld | Bedeutung |
| --- | --- |
| von, nach | Elemente des Hauses: Verteiler, Bauteil, Raum, Steckdose, Schalter, Lampe, Ventil, Hahn, Heizkörper, Router, Gerät …; jedes Ende kann einen **Port oder eine Klemme** nennen (Switch-Port 3, Klemme X1) |
| Art | wie die Verbindung gemeint ist, nach Brick / ASHRAE 223P: `feeds` (versorgt), `controls` (schaltet), `connectsTo` (einfache Verbindung, z. B. Netzwerkkabel) |
| Gewerk | Elektrik, Wasser, Heizung, Gas, Netzwerk, … (das Wort für diese Gruppe ist noch offen, siehe Umschalter in der Werkbank) |
| was | optional: Kabel oder Rohr, z. B. NYM-J 3 × 1,5 mm², PE 20 mm, Cat 7; bei Netzwerk das Medium (Kabel, Mesh, Powerline) |

**Nichts doppelt.** Wo ein Gewerk seine Verbindungen schon führt, sind das seine Verbindungen, gelesen über eine gemeinsame Sicht `connectionsOf(house)`; es gibt keinen zweiten Speicher:

- Elektrik: die Stromkreise des Sicherungskastens (`circuits.feeds`, `controls` Schalter → Lampen, `fedBy` Verteiler → FI → LS, Kabel je Stromkreis; D62). Ein Stromkreis, der mehrere Teile versorgt, ergibt mehrere Verbindungen mit demselben Kabel. Seine feste Kennung ist die Stromkreis-Kennung (bzw. die des Schalters) plus das Ziel;
- Netzwerk: die Verbindungen zwischen Router, Switches und Accesspoints (`network.links`, Art `connectsTo`);
- Wasser und Gas (#557): `water` und `gas` führen je Armaturen (Hausanschluss, Zähler, Absperrventile, Filter, Druckminderer, Rückflussverhinderer, Warmwasserbereiter, Entnahmestellen) und Leitungen von einem Ende zum anderen (kalt, warm, Zirkulation; Werkstoff, DN). Ein Ende kann eine Armatur oder ein Teil des Grundrisses sein: Spüle, WC, Waschmaschine. Jede Leitung ist eine Verbindung der Art `feeds`, benannt nach der Leitung. Daraus beantwortet DomusVox „Wo ist der Haupthahn?“ und „Was drehe ich zu, damit an der Küchenspüle nichts mehr kommt?“ (jedes Ventil auf dem Weg zurück, das nächste zuerst). Wörter nach IFC 4.3: `IfcPipeFitting` ENTRY, `IfcFlowMeter`, `IfcValve` (ISOLATING, GASCOCK, PRESSUREREDUCING, CHECK, FAUCET, GASTAP), `IfcFilter`, `IfcTank`, `IfcPipeSegment`; IFCX-Folien `water` und `gas`;
- Heizung: Wärmequellen, Verteiler und Heizkreise im eigenen Modell (#477), genauso gelesen.

## Verlauf

Der Verlauf ist die im Grundriss-Editor gezeichnete Leitung (openPlan3D-Fork #83): eine Linie von Punkt zu Punkt mit Gewerk, Höhe über dem Boden, Durchmesser, Abzweigdosen und Unterbrechungen. Ihr **Verlauf** (das Wort, das der Editor schon nutzt) sagt, wo sie liegt: Wand, Fußboden, Decke, Erdreich, auf Putz. Ein Verlauf bekommt einen Bezug zu seiner Verbindung; an einer Steckdose oder einem Hahn zeigt der Grundriss den Verlauf, an einer Leitung, was sie verbindet.

Das Haus speichert seine Verläufe in `routes` (#555), in Metern in den Koordinaten des Hauses, jeden auf seiner Etage und mit der id der Verbindung, die er trägt. Der Editor gibt seine Leitungen bei jedem Speichern ab und bekommt sie beim nächsten Öffnen zurück, auch auf einem anderen Gerät; im IFCX bilden sie die Folie `routes`: `IfcCableSegment`, `IfcPipeSegment`, `IfcDuctSegment` oder `IfcCableCarrierSegment` im Geschoss, `domusvox::carries` nennt die Verbindung.

**Vorgeschlagene Verläufe** (#465): DomusVox schlägt für eine Verbindung einen groben Verlauf vor, und Ben korrigiert ihn per Ziehen. Der Vorschlag folgt dem Gebäude, nicht der Luftlinie: im Fußboden durch die Türöffnungen, in der Decke über den Türen, in der Wand der kürzeste sinnvolle Weg innerhalb der Installationszonen nach DIN 18015-3. Dieselben Regeln prüfen auch von Hand gezeichnete Verläufe: Ein Kabel in der Wand in 60 cm Höhe quer durch eine Tür läge sichtbar, also sagt der Grundriss das ruhig und nennt, was passen würde (über der Tür oder im Fußboden in Türbreite). Ein vorgeschlagener Verlauf sieht anders aus als ein bestätigter oder gemessener, bis Ben ihn bestätigt.

## Standardbegriffe

| DomusVox | IFC | Brick / 223P |
| --- | --- | --- |
| Gewerk, eine Gruppe von Verbindungen | `IfcDistributionSystem` (`ELECTRICAL`, `DOMESTICCOLDWATER`, `HEATING`, `GAS`, `DATA`, …) | — |
| Stromkreis | `IfcDistributionCircuit` | — |
| Ende mit Port oder Klemme | `IfcDistributionPort` | `connectionPoint` |
| Verbindung | `IfcRelConnectsPorts` | `feeds`, `connectsTo`; `controls` für Schalter → Lampe |
| Verlauf | `IfcCableSegment`, `IfcPipeSegment`, `IfcCableCarrierSegment` (Leerrohr), im Geschoss platziert | — |

## Ehrlich zur Genauigkeit

Der Plan ist nur so gut wie das, was eingetragen wurde. Jede Ansicht von Verläufen, im Grundriss und in AR, sagt das deutlich und hält vorgeschlagen, bestätigt und gemessen auseinander (D59). Sie ersetzt kein Leitungssuchgerät vor dem Bohren; Arbeiten an Strom, Gas und Wasser nur durch Fachleute.

## Ruhig von Anfang an

Ein neues Haus zeigt nichts davon. Ben schaltet ein Gewerk in der Werkbank ein, wenn er daran arbeiten will; Mara und Renate sehen den Grundriss ohne Leitungen.
