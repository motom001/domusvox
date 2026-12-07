# Lüftung und Schimmel

Lüfter, Luftfeuchte, wohin frische Luft kommt und wo Schimmel wachsen kann. Leitfragen: Mara will wissen, ob der Badlüfter hilft und wie lange sie das Fenster öffnen soll; Viktor, ihr Vermieter, will Schimmel in seinen Wohnungen vermeiden, ohne seine Mieter zu beobachten (#482–#486). Alles hier ist eine grobe Abschätzung nach üblichen Regeln, nie eine Messung oder ein Gutachten (D28), und jede Ansicht sagt, worauf sie beruht.

## Elemente und Geräte

| Teil | Im Plan | Aus dem Smart Home |
| --- | --- | --- |
| Wandlüfter (Option Wärmerückgewinnung), Luftventil (Zu- oder Abluft), Lüftungsgerät, Außenluftgitter | Registry `building_services`, Kategorie `ventilation` | Geräteart `fan` (Matter Fan Control: an, Prozent) |
| Luftentfeuchter | Registry `appliances` | Geräteart `fan` |
| Feuchtesensor | – | Geräteart `humidity` (Matter Relative Humidity Measurement) |
| Lüftungskanal | Leitung der Art `ventilation` | – |

Lüftung ist ein eigenes Gewerk in den Verbindungen aus [Kapitel 18](18-connections-routes.de.md) (`ventilation`).

## Jetzt: Lüfter und Luftfeuchte

Die Feuchte eines Raums ist der Mittelwert seiner Sensoren. Die letzten 24 Stunden bleiben nur im Speicher, ein Wert pro Minute, nichts wird geschrieben. Ab 70 % sagt eine ruhige Zeile „jetzt lüften“; läuft ein Lüfter, sagt sie, ob und wie schnell die Feuchte sinkt (#483).

## Luftwege: gekippt oder ganz offen

Räume sind Knoten, offene Türen verbinden Räume, offene Außenfenster und -türen bringen frische Luft; keine Strömungssimulation. Querlüftung sind zwei ganz offene Außenöffnungen auf gegenüberliegenden Seiten. Grobe Zeiten für einen Luftwechsel nach üblichen Luftwechselraten:

| Öffnung | Luftwechsel pro Stunde | Ein Luftwechsel |
| --- | --- | --- |
| Gekippt | 0,3–1,5 | 40–200 Minuten |
| Ganz offen | 9–15 | 4–7 Minuten |
| Querlüftung | 15–40 | 2–4 Minuten |

„Ausprobieren“ setzt Fenster und Türen auf zu, gekippt oder offen, ohne etwas Echtes zu bewegen; ausprobierte Zustände heißen „ausprobiert, nicht echt“, Öffnungen ohne Sensor „Zustand unbekannt“ (#484).

## Schimmel an kalten Außenwänden

Nach DIN 4108-2 und DIN EN ISO 13788, stationär: θsi = θi − Rsi / RT · (θi − θe) mit RT = 1/U − 0,13 + Rsi; innerer Wärmeübergangswiderstand Rsi 0,25 m²K/W an freier Wand, 0,5 hinter Möbeln mit wenig Abstand (bis 10 cm), 1,0 direkt dahinter. Die Luft behält ihr Wasser, daher folgt die Feuchte an der Oberfläche aus den Sättigungsdrücken (Magnus-Formel). Schimmel braucht etwa 80 % an der Oberfläche über mehrere Tage (#485).

- **U-Wert**: der eigene der Wand (`Wall.uValue`, IFC `ThermalTransmittance`, z. B. aus dem Energieausweis), sonst angenommen nach Baujahr (`building.built`, IFC `Pset_BuildingCommon.YearOfConstruction`) nach der deutschen Gebäudetypologie, sonst keine Abschätzung.
- **Drinnen**: gemessene Temperatur und Feuchte; eine anhaltende Feuchte (Mittel über mindestens 12 Stunden) kann „Schimmelgefahr“ ergeben, eine kurze nur „Feuchte im Blick behalten“, einmal Duschen ist kein Schimmel. Nichts gemessen: Normklima 20 °C / 50 %, und nur echte Gefahren werden gezeigt.
- **Draußen**: 0 °C als typischer kalter Tag, bis ein Sensor oder Wetterpaket es besser weiß.
- **Stufen**: nichts, „Feuchte im Blick behalten“ (ab 70 %), „Schimmelgefahr“ (ab 80 %), mit Rat: Möbel von der Wand abrücken, morgens weit lüften.

## Vermieter und Mieter

Wissen fließt vom Vermieter zum Mieter, Daten fließen nicht zurück (#486, D66).

- Viktor trägt ein, was er weiß, im Gebäude und in der Wohnung: Baujahr, U-Werte, wie die Lüftungsanlage bedient wird. Das reist mit der Wohnungsdatei (D26). Maras DomusVox rechnet alles lokal; Viktor sieht davon nichts.
- Nur wenn Mara es einschaltet: eine Wochenübersicht je Wohnung (IfcZone), z. B. „Schlafzimmer, hinter dem Schrank: Schimmelgefahr an 3 von 7 Tagen“. Sie enthält nur Raum, Stelle und Anzahl der Tage, nach einer Positivliste, die vor dem Verlassen des Hauses geprüft wird: keine Feuchte- oder Temperaturwerte, keine Uhrzeiten, keine Öffnungszeiten, keine Geräte. Mara sieht genau, was gesendet wird, und kann es jederzeit abschalten.
- Hilfe, kein Beweismittel: Zustimmungsdialog und Hilfe sagen das. Gemeinschaftsräume (Keller, Treppenhaus) darf Viktor ohne Zustimmung sehen.
- Bevor die Übersicht irgendwohin gesendet wird, prüft der Blickwinkel Sicherheit DSGVO und Mietrecht. Bis dahin gibt es nur den lokalen Teil: was eine Übersicht enthielte und die Prüfung gegen die Positivliste.
