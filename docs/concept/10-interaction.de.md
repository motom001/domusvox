# Bedienelemente

DomusVox nutzt eine kleine, feste Menge an Bedienelementen, und jedes sieht immer gleich aus und verhält sich gleich, im Einrichtungsassistenten, im Flurblick und in jedem Paket. Braucht eine neue Oberfläche eine Auswahl, kommt das Element aus dieser Tabelle, statt ein neues zu erfinden. Passt keines, wird es zuerst hier ergänzt (Entscheidung D46).

Jedes Element funktioniert mit Finger, Maus, Tastatur und Screenreader, hat eine sichtbare Beschriftung, eine Tippfläche von mindestens 44 px auf Touchbildschirmen (36 px mit Maus) und verlässt sich nicht allein auf Farbe.

| Element | Wofür | Wie es aussieht und sich verhält | Gebaut aus |
| --- | --- | --- | --- |
| Hauptknopf | Der eine Schritt nach vorn auf einer Seite („Weiter“, „Ja, das ist mein Haus“) | Gefüllt in der Akzentfarbe, höchstens einer pro Seite oder umrahmtem Bereich, am Ende; gesperrt mit sichtbarem Grund, solange etwas fehlt | `button.setup__primary` |
| Nebenknopf | Alles andere, das etwas tut („Zurück“, „Später weitermachen“, „Rückgängig“) | Umrandet; gedrückter Zustand nur bei Schaltern (`aria-pressed`) | `button.toggle` |
| Link | Irgendwohin gehen: eine andere Seite, ein Schritt des Assistenten, eine Website außerhalb | Unterstrichener Text in der Akzentfarbe, nie ein Rahmen; ein Link, der DomusVox verlässt, sagt, wohin er führt | `a href` |
| Kopfleiste | Wissen, wo man ist, und überallhin kommen ([Aufbau](11-layout.md)) | Auf jeder Seite: Name, Zuhause · Werkbank als gerahmte Reiter (D54), der aktuelle auf zarter Fläche, rechts das Menü Darstellung | `AppHeader` |
| Ansichten | Die Ansichten eines Bereichs (Grundriss, Liste, 3D; einrichten, Scan prüfen) | Links in einer Spalte neben der Arbeitsfläche, am Handy als Reihe darüber; die aktuelle markiert wie in der Kopfleiste | `ViewsNav` |
| Ansichtenbaum | Direkt zu einem Teil einer Ansicht: ein Geschoss im Grundriss oder in 3D, ein Schritt der Einrichtung | Unter einem kleinen Titel „Ansichten“; die Teile einer Ansicht eingerückt darunter, mit einer Linie zusammengehalten; ein Pfeilknopf (`aria-expanded`, Enter oder Leertaste) klappt sie weg und wieder auf, das Gerät merkt es sich; Teile sind Links (`aria-current="location"`, bei Schritten `"step"`), noch nicht erreichte Teile sind schlichter Text; auf schmalen Bildschirmen stehen nur die Ansichten, die Seite behält ihre eigene Geschoss- oder Schrittwahl | `ViewsNav` mit `sub` |
| Menü | Wenige zusammengehörige, selten geänderte Einstellungen (Darstellung: Sprache, Aussehen, Schriftgröße, Stil) | Umrahmte Zeile mit Pfeil nach unten; die Fläche mit schlichten Zeilen in Gruppen unter kleinen grauen Überschriften, die gewählte mit Haken (wie in Ablago), auf schmalen Bildschirmen als Blatt von unten, öffnet sich darunter, schließt mit Escape oder einem Tipp daneben | `details.menu` |
| Etikett | Etwas kennzeichnen, das man nicht drücken kann („früh“, „aus dem Scan“, der Zustand eines Fensters) | Klein, zarte Fläche, kein Rahmen, damit es nie wie ein Knopf aussieht | `span` mit zartem Hintergrund |
| Sichtbare Auswahl | Eine Wahl aus bis zu vier kurzen Möglichkeiten, die auf dieser Seite zählen („Das ganze Haus“ oder „Eine Wohnung“) | Optionsfelder in einem Rahmen mit der Frage als Titel | `fieldset.setup__choices` mit Optionsfeldern |
| Auswahlliste | Eine Wahl aus einer längeren Liste oder wenn die übliche Antwort schon gewählt ist („Ist das dein Haus?“) | Zu zeigt sie die Frage und das Gewählte mit einem Pfeil; aufgeklappt die Möglichkeiten als Optionsfelder; eine Wahl klappt sie wieder zu | `ChoiceList` |
| Mehrfachauswahl | Beliebig viele Möglichkeiten aus einer Liste („Gehören weitere Gebäude zu deinem Grundstück?“) | Wie die Auswahlliste, mit Kästchen; zu nennt sie das Angehakte oder „keine“; bleibt beim Anhaken offen | `ChoiceList multiple` |
| Kästchen | Ein einzelnes Ja oder Nein („Das Haus hat einen Keller“) | Kästchen mit der Aussage daneben | `label.setup__check` |
| Umschalter | Ein Modus, der ändert, was ein anderes Element tut („Was ein Tippen hinzufügt: Fenster, Tür, Balkon“) | Eine Reihe Knöpfe, der aktive gedrückt; stehen mehrere Reihen zusammen, hat jede vorn einen sichtbaren Titel („Geschoss“, „Stil“) | `.segmented` mit `aria-pressed` |
| Zahlenfeld | Eine Anzahl oder Größe („Geschosse über der Erde“, Meter) | Beschriftung in Worten mit Einheit, darunter ein Hinweis bei Schätzungen; nur gültige Werte werden übernommen | `input type=number` in `label.setup__field` |
| Textfeld | Freie Worte („Name von Gebäude 2“, die Adresse) | Beschriftung darüber oder daneben; nie ein Platzhalter statt einer Beschriftung | `input type=text` |
| Aufklappbereich | Freiwillige Hilfe oder Details („Was wird wohin geschickt?“, „Aus einem Foto vorschlagen“) | Anfangs zu, eine Zeile sagt, was drin ist, mit einem Pfeil davor: zu nach rechts, offen nach unten | `details`/`summary` |
| Erweitert-Bereich | Einstellungen, die kaum jemand braucht, für Bastler („Erweitert: Datenquellen“) | Ein Aufklappbereich am Ende der Seite, anfangs zu, beginnt mit „Erweitert:“; die Voreinstellungen funktionieren, ohne ihn je zu öffnen, und ein Knopf stellt sie wieder her | `details.setup__advanced` |
| Zeichnung | Sehen, wo etwas ist (Karte der Gebäude, Ansicht einer Hausseite, Grundriss) | Immer neben einer Liste oder Feldern, die dasselbe können, damit nichts die Zeichnung braucht; eine gestrichelte Linie (das Grundstück) bekommt einen Satz unter der Zeichnung, und die Seiten mit Fenstern und Türen stehen am Ende als Liste in Worten | `svg role=img` plus Liste |
| Bearbeitbare Zeichnung | Dinge mit dem Finger setzen (Fenster und Türen einer Seite) | Tippen auf eine freie Stelle fügt hinzu, Tippen auf etwas wählt es aus (dicker gestrichelter Rand, und die Statuszeile sagt, was ausgewählt ist), Ziehen verschiebt es; Knöpfe darunter können dasselbe (verschieben, ein Geschoss höher oder tiefer, breiter, schmaler, löschen, nächstes auswählen), und jede Änderung lässt sich rückgängig machen | `svg role=img` mit Pointer-Events plus Knöpfe `.setup__edit` |
| Orientierungskarte | Zeigen, welcher Teil gemeint ist (welche Hausseite man anschauen soll) | Kleine Karte, Norden oben, der Teil dick gezeichnet, der Standpunkt als Punkt mit Blick dorthin; ein Satz daneben sagt dasselbe | `SideMap`, `svg role=img` |
| Tabelle | Mehrere gleichartige Dinge mit je ein paar Angaben (die Räume eines Stockwerks mit Fläche, Türen, Fenstern) | Eine Zeile pro Ding, sein Name als Zeilenkopf, Zahlen rechtsbündig; ein Knopf „Ändern“ pro Zeile öffnet die Aktionen direkt unter dieser Zeile (umbenennen, neu scannen, entfernen); auf dem Handy wird jede Zeile zweizeilig | `table.setup__table` |
| Statusmeldung | Was gerade passiert ist oder passiert („Dein Haus wird gesucht …“, „Vorschlag: Fenster 4“) | Text in einem Statusbereich direkt am auslösenden Element, den Screenreader vorlesen; keine Pop-ups. Solange es arbeitet, sagt das Element das („Einen Moment …“) und lässt sich nicht doppelt drücken | `role=status` neben dem Element |
| Problem | Etwas, das die Person braucht („Bitte gib jedem angehakten Gebäude einen Namen“) | Text neben dem betroffenen Schritt, in Worten, mit dem, was zu tun ist | `p.setup__error` |
| Schritt | Eine Aufgabe pro Seite in einem geführten Ablauf | Die Überschrift bekommt den Fokus, Fortschritt „Schritt 2 von 5“, Zurück und Später weitermachen immer da | Einrichtungsassistent |
| Schrittliste | Sehen, wo man im geführten Ablauf ist, und zu jedem erreichten Schritt zurückkehren | Die Schritte der Reihe nach; der aktuelle fett, erreichte als Links, spätere als Text, bis die Angaben davor da sind; ein Schritt, den man nach einer Änderung weiter vorn erneut ansehen sollte, sagt „bitte prüfen“ | `nav.setup__steps` |

## Regeln

- Links führen irgendwohin, Knöpfe tun etwas. Ein Knopf öffnet nie nur eine andere Seite, und ein Link ändert nie etwas.
- Ein Rahmen heißt: Das kann man drücken. Etiketten, Zustände und Hinweise haben keinen Rahmen, damit nichts, das nur etwas zeigt, wie ein Knopf aussieht.
- Höchstens ein gefüllter Hauptknopf pro Seite oder umrahmtem Bereich; alles andere, das etwas tut, ist umrandet.
- Ein Knopf, der noch nicht geht, sieht entweder blass aus (es gibt noch nichts zu tun) oder sagt daneben, warum nicht und was hilft.
- Sprache und Darstellung (Aussehen, Schriftgröße) sehen auf jeder Seite gleich aus und stehen an derselben Stelle.
- Rückmeldung erscheint dort, wo die Person zuletzt hingeschaut hat: am gedrückten Knopf, nicht unten auf der Seite.
- Zeigen, was da ist, sobald es da ist; langsamere Quellen ergänzen später, mit einem kurzen Hinweis, dass noch etwas kommt.
- Rückgängig statt „Bist du sicher?“-Dialogen. Keine Pop-up-Dialoge, wo sich ein Schritt rückgängig machen lässt.
- „Neu beginnen“ löscht alle Angaben, nicht nur den Schritt, sagt das dort, wo man es gedrückt hat, und bietet Rückgängig an.
- Nie fragen, was DomusVox selbst herausfinden kann; die Annahme zeigen und korrigieren lassen.
- Eine Zeichnung ist nie der einzige Weg: Zu jedem Tippziel gibt es ein Feld, eine Liste oder einen Knopf, die dasselbe tun.
- Worte vor Symbolen: Symbole nur neben Text, nie statt Text.
- Sprache: die erste der Browsersprachen, die DomusVox spricht, sonst Englisch. Die Sprachknöpfe auf jeder Seite gehen vor, und die Wahl gilt dann auf allen Seiten.
- Was DomusVox schätzt (die Straßenseite, die Geschosse), steht als Auswahlliste mit der Schätzung schon gewählt, damit eine Korrektur nur einen Tipp entfernt ist.
- Was unterschiedlich aussieht, wird gezeigt und nicht nur benannt: Dachformen mit kleinem Bild, die Giebelrichtung mit kleiner Karte; immer neben den Wörtern.
- Geschosse stehen als Liste von unten nach oben, eine Auswahlliste pro Ebene (Vollgeschoss, Dachgeschoss ausgebaut oder nicht, Spitzboden), vorgeschlagen aus den Daten.
- Eine neue Version meldet sich oben auf der Seite mit einem Knopf „Neu laden“, damit niemand hart neu laden muss. Der Flurblick an der Wand lädt von selbst neu, sobald eine Minute lang niemand ihn bedient.
- Assistent und Einstellungen sind eins: Der geführte Ablauf ist der erste Durchgang; sind alle Schritte erledigt, heißt dieselbe Seite „Dein Haus“, und jeder Schritt lässt sich über die Schrittliste wieder öffnen. Wer einen früheren Schritt ändert, behält, was spätere Schritte ergänzt haben (Räume, Geräte), soweit es noch passt.
- Neue Elemente brauchen einen Eintrag hier, eine Barrierefreiheitsprüfung in den End-to-End-Tests und beide Sprachen.

## Farben und Linien

Ruhig als Grundsatz: Das Haus und seine Zustände fallen auf, der Rahmen darum nicht. Die Werte stehen als Tokens oben in `packages/wall/src/styles.css`; keine Seite setzt eigene Farben.

| Token | Verwendung |
| --- | --- |
| `--bg` | Grund der Seite, ein helles Graublau |
| `--surface` | Karten, Kopfleiste, Felder und Knöpfe, weiß |
| `--line` | Feine Trennlinien, die man nicht drücken kann (Kopfleiste, Trennlinie) |
| `--border` | Rahmen von allem, was man drücken oder ausfüllen kann, mindestens 3:1 gegen die Fläche (WCAG 1.4.11) |
| `--frame` | Breite dieses Rahmens: 1px, im hohen Kontrast 2px |
| `--accent` | Dunkelblau: nur der Hauptknopf, Links und der aktuelle Ort (Bereich, Ansicht, gedrückte Wahl) |
| `--accent-soft` | Zarte Fläche des aktuellen Orts und gedrückter Knöpfe |
| `--attention-*`, `--ok-*`, `--open-*` | Zustände: vor dem Gehen zu erledigen, alles gut, offenes Fenster oder offene Tür |
| `--active-*`, `--room-lit` | Ein eingeschaltetes Licht und der Raum, den es erhellt |

- Nur ein gefüllter Knopf in der Akzentfarbe je Bildschirm (die Hauptaktion); gedrückte Umschalter bekommen die zarte Fläche mit Akzentrahmen, nicht die volle Akzentfarbe.
- Zustände stehen auch in Worten; die Farbe hilft nur beim Finden.
- Ein Knopf für alles: weiß mit feinem Rahmen, fette Schrift. Nur die Hauptaktion eines Bildschirms ist in der Akzentfarbe gefüllt (`.primary`). Gedrückte Wahlknöpfe bekommen die zarte Akzentfläche. Löschen sieht aus wie jeder Knopf und wird bei Hover und Fokus rot. Statusfarben färben nie einen Knopf; ein eingeschaltetes Licht zeigt die zarte Lichtfarbe seines Raums und sagt „An“.
- Karten und Flächen, die man nicht drücken kann, bekommen eine feine `--line`, nicht den Rahmen der Bedienelemente.
- Auswahl in Karten und Zeichnungen (das gewählte Gebäude, der Streifen, der Raum) nutzt `--select-bg` und `--select-line`, keine Statusfarbe.
- Schrift wie in Ablago: 14 px Fließtext, Überschriften 24, 17 und 15 px; Schriftgröße Klein, Normal und Groß (0,9-, 1- und 1,15-fach, wie in Ablago). Knöpfe und Felder sind mit Maus 36 px hoch, auf Touchbildschirmen 44 px.
- Aussehen wie in Ablago: Automatisch (nach Gerät), Hell, Dunkel und Hoher Kontrast, alle mit denselben Tokens und eigenen Werten. Der hohe Kontrast ist hell mit kräftigeren Werten (schwarze Schrift, dunklere Rahmen, 4 px Rundung der Karten, 3 px Fokusring, unterstrichene Links) und behält 2px-Rahmen und die volle Fläche für gedrückte Knöpfe. Der 3D-Look „Hoher Kontrast“ folgt dem Aussehen: schwarz auf weiß bei Hell und Hohem Kontrast, weiß auf schwarz bei Dunkel. Den Look selbst wählt man weiter getrennt.
- Das Ergebnis eines Knopfs steht als zarte Zeile direkt darunter, in einem von vier Tönen (gut, Info, Warnung, schlecht), wie in Ablago (`Result`).

Die Werte folgen den Tokens von Ablago (`web/src/tokens.css` in [motom001/dms](https://github.com/motom001/dms), Apache-2.0), angepasst an die größeren Tippflächen an der Wand.

Mehrere dieser Regeln folgen dem Baustein-Handbuch von Ablago, einer Dokumenten-App desselben Entwicklers ([help.ablago.app](https://help.ablago.app/entwickler/aktuell/bausteine/)), damit sich beide Apps ähnlich anfühlen. Sie sind an DomusVox angepasst, nicht kopiert.
