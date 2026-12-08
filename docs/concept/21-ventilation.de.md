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

## Tauwasser in der Wand

Bevor er eine Außenwand dämmt, trägt Ben in der Ansicht Heizung ihre Schichten von innen nach außen ein (#570): Putz, Ziegel, Dämmung, Dampfbremse und so weiter, jeweils mit Dicke. Die Schichten stehen an einer gezeichneten Wand (`wall.layers`) oder, für alle Außenwände ohne eigene, am Gebäude (`building.outsideWallLayers`), damit auch ein Haus ohne gezeichnete Wände es sagen kann; die Schimmel-Abschätzung oben nimmt dann den U-Wert aus den Schichten, wenn kein U-Wert eingetragen ist. Die Materialwerte (λ, μ) sind gerundete Bemessungswerte aus DIN 4108-4 und EN ISO 10456; Folien sind über ihren üblichen sd-Wert angegeben.

Die Prüfung ist das Glaser-Verfahren nach DIN 4108-3 / EN ISO 13788 im Normwinter (20 °C und 50 % innen, −5 °C und 80 % außen, Rsi 0,25, Rse 0,04 m²K/W): Temperatur und Dampfdruck durch jede Schicht, und jede Schicht, in der der Dampfdruck über die Sättigung steigen würde, wird genannt. Sie sagt, ob und wo Wasser kondensieren kann, nicht wie viel und ob es im Sommer wieder austrocknet; eine hygrothermische Simulation (WUFI) bleibt Sache der Fachleute (D28).

## Vermieter und Mieter

Wissen fließt vom Vermieter zum Mieter, Daten fließen nicht zurück (#486, D66).

- Viktor trägt ein, was er weiß, im Gebäude und in der Wohnung: Baujahr, U-Werte, wie die Lüftungsanlage bedient wird. Das reist mit der Wohnungsdatei (D26). Maras DomusVox rechnet alles lokal; Viktor sieht davon nichts.
- Nur wenn Mara es einschaltet: eine Wochenübersicht je Wohnung (IfcZone), z. B. „Schlafzimmer, Außenwand nach Norden: an 3 von 7 Tagen Schimmel wahrscheinlich“. Sie schickt sie selbst (D70).
- Hilfe, kein Beweismittel: der Zustimmungstext und die Übersicht selbst sagen das. Gemeinschaftsräume (Keller, Treppenhaus) gehören nicht in die Übersicht eines Mieters: was Viktor dort mit eigenen Sensoren misst, sind seine eigenen Daten.

### Datenschutzprüfung (D70)

Wer ist wer: Maras DomusVox läuft in ihrem Haushalt; was dort bleibt, fällt unter die Haushaltsausnahme der DSGVO (Art. 2 Abs. 2 lit. c). Sobald etwas bei Viktor ankommt, ist er dafür Verantwortlicher und braucht eine Rechtsgrundlage.

- **Personenbezogen auch ohne Messwerte.** Eine Übersicht betrifft eine Wohnung, also die Menschen, die darin wohnen. Feuchte, Temperatur und Öffnungszeiten zeigen, wann jemand zu Hause ist, schläft, duscht oder verreist ist. Sie betreffen außerdem das Innere einer Wohnung, das das Grundgesetz besonders schützt (Art. 13 GG).
- **Nur Einwilligung, und die muss freiwillig sein.** Ein berechtigtes Interesse des Vermieters (Art. 6 Abs. 1 lit. f) wiegt einen dauernden Blick in die Wohnung nicht auf, und das Mietverhältnis braucht die Daten nicht (Art. 6 Abs. 1 lit. b). Bleibt die Einwilligung (Art. 6 Abs. 1 lit. a). Zwischen Vermieter und Mieter ist sie nur freiwillig, wenn Weglassen nichts kostet (Art. 7 Abs. 4, Erwägungsgrund 43): aus als Voreinstellung, nie Bedingung für Mietvertrag oder Wohnungsdatei, jederzeit widerrufbar, und dann wird gelöscht.
- **Mietrecht wirkt in beide Richtungen.** Im Schimmelstreit geht es darum, ob das Gebäude oder die Nutzung schuld ist (BGH, 5. Dezember 2018, VIII ZR 271/17 und VIII ZR 67/18: Wärmebrücken, die den Regeln ihrer Bauzeit entsprachen, sind kein Mangel). Rohwerte oder „hinter dem Schrank“ wären Belege darüber, wie Mara wohnt und einrichtet, nicht über das Gebäude. Die Übersicht nennt deshalb nur, was Viktor ohnehin gehört, Raum und Wand, und sagt, dass sie eine grobe Schätzung ist.
- **Datensparsamkeit, wie gebaut.** Die Positivliste hat vier Einträge: Raum, Himmelsrichtung der Außenwand, Zahl der Tage mit Schimmelrisiko (1 bis 7), Länge der Woche. Möbel sind draußen (wo das Bett steht, gehört zum Haushalt), Tage mit „Feuchte im Blick behalten“ sind draußen (sie folgen Duschen, Kochen und Wäsche), Raumnamen sind draußen (sie können den Namen eines Kindes enthalten: die Übersicht sagt „Schlafzimmer“ oder „Raum 4“). Eine Woche ohne Risiko schickt nichts, damit eine ruhige Woche keinen Urlaub verrät.
- **Speicherbegrenzung.** Solange das Teilen aus ist, wird nichts notiert. Eingeschaltet: ein Eintrag je Tag, Raum und Wand, auf dem Gerät des Mieters, nach sieben Tagen vergessen. Ausschalten löscht ihn.
- **Kein eigener Kanal.** DomusVox schickt die Übersicht nicht und kennt keine Adresse des Vermieters. Es zeigt den genauen Wortlaut und kopiert ihn; Mara schickt ihn selbst, so wie sie Viktor ohnehin schreibt. Damit gibt es keinen neuen Empfänger, keinen Auftragsverarbeiter, keine Übermittlung ins Ausland und keinen automatischen Fluss, der unbemerkt weiterläuft.

Was offen bleibt: ein automatisches wöchentliches Senden an Viktors DomusVox machte DomusVox zum Kanal und braucht eine eigene Prüfung (Einwilligung je Wohnung in Textform, Verarbeitungsverzeichnis bei Viktor, Löschfristen dort). Bis dahin gibt es nur den Weg von Hand.
