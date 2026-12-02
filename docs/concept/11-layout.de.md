# Aufbau: Zuhause und Werkbank

Alle DomusVox-Seiten teilen einen Rahmen: oben eine Kopfleiste, links die Ansichten, rechts eine große Arbeitsfläche. Die Kopfleiste wechselt zwischen zwei Bereichen: **Zuhause** für den Alltag und **Werkbank** zum Einrichten. Der Rahmen folgt Ablago, einer Dokumenten-App desselben Entwicklers, damit sich beide ähnlich anfühlen (Entscheidung D49).

## Kopfleiste

| Teil | Was er tut |
| --- | --- |
| Logo und Name des Zuhauses | Zeigt, wessen Zuhause das ist; Link zum Anfang von Zuhause |
| Zuhause · Werkbank | Wechselt den Bereich; gerahmte Reiter (D54), der aktuelle zart gefüllt |
| Suche | Findet Geräte, Räume und Informationen (siehe unten) |
| Darstellung | Sprache, Aussehen (automatisch, hell, dunkel, hoher Kontrast) und Schriftgröße, auf jeder Seite gleich |
| Anmeldung | Wer DomusVox gerade nutzt, später mit Bild; fehlt, solange man sich nicht anmelden kann |

## Zuhause

Der Alltag, für den Flurblick an der Wand und das Handy auf dem Sofa.

- **Ansichten links:** „Bevor du gehst“, Grundriss, Liste, 3D und „Weitere Informationen“. Eine Ansicht ändert, was die Arbeitsfläche zeigt; sie ist ein Link, damit „Zurück“ im Browser funktioniert. Ansichten mit Teilen zeigen sie als Baum, nach dem Vorbild von Ablago: Grundriss und 3D listen die Geschosse (oberstes zuerst), so braucht die Arbeitsfläche auf breiten Bildschirmen keine eigene Geschosswahl mehr.
- **Arbeitsfläche rechts:** das Zuhause selbst, als Grundriss oder in 3D; dieselben Räume, Zustände und Knöpfe in jeder Ansicht. Titel, Status („Bevor du gehst“) und Geschosswahl gehören ebenfalls zur Arbeitsfläche; links steht nur die Liste der Ansichten.
- **Immer das eigene Zuhause:** Zuhause zeigt das in der Werkbank eingerichtete Zuhause; einen Umschalter zum Musterhaus gibt es nicht. Ohne eigenes Zuhause bietet Zuhause „Zuhause einrichten“ (ein Link in die Werkbank) und „Mit Musterhaus ausprobieren“ an.
- **Weitere Informationen** legt eine Fläche über den Grundriss, in der man Ebenen wählt: Strom (wo gerade Strom fließt), Wasser, Wetter, Sonne und was Pakete später ergänzen. Die Fläche nennt jede Ebene in Worten; das Haus bleibt darunter sichtbar.

## Werkbank

Das Zuhause einrichten und ändern: der Einrichtungsassistent (Adresse, Haus, eigener Bereich, Grundrissrahmen; Fenster, Türen und Räume entstehen in openPlan3D, #206, #207), Geräte und Anbindungen, Datenquellen und die Prüfung eines Raumscans. Links die Ansichten der Werkbank (Zuhause einrichten mit seinen Schritten als Baum: Adresse, Haus, eigener Bereich, Grundrissrahmen; Grundriss bearbeiten, Raumscan prüfen, später Einstellungen und Musterdaten laden oder entfernen), rechts die Arbeit daran, an derselben Stelle und im selben Aussehen wie in Zuhause. Der erste Durchgang ist ein geführter Ablauf; danach öffnet sich jeder Teil wieder (Regel „Assistent und Einstellungen sind eins“ unter [Bedienelemente](10-interaction.md)).

## Trennlinie

Zwischen Ansichten und Arbeitsfläche steht eine Trennlinie mit Anfasser, wie in Ablago. Sie ist ein Fensterteiler (WAI-ARIA `separator`): Ziehen oder die Pfeiltasten machen die Spalte der Ansichten breiter oder schmaler; Enter oder Antippen klappt die Spalte weg und wieder auf; Pos1 klappt sie weg, Ende macht sie am breitesten. Die Breite bleibt auf dem Gerät gespeichert und ist auf jeder Seite gleich. Schmale Bildschirme haben keine Trennlinie, dort stehen die Ansichten in einer Reihe.

## Suche mit dem Finger

Tippen auf einer Tastatur ist am Wand-Tablet mühsam, deshalb geht die Suche vor allem mit Antippen:

1. Ein Tipp ins Suchfeld zeigt Chips mit Arten von Dingen: Lampen, Heizung, Fenster, Rollläden, Sensoren.
2. Nach der Wahl fragt eine zweite Zeile, wo: die Geschosse und Räume.
3. Die Treffer leuchten auf der Arbeitsfläche auf und stehen als Liste daneben, mit ihren Knöpfen.

Tippen geht trotzdem und findet Räume, Geräte und Informationen beim Namen.

## Auf verschiedenen Bildschirmen

| Bildschirm | Kopfleiste | Ansichten | Arbeitsfläche |
| --- | --- | --- | --- |
| Tablet an der Wand, Vollbild, quer | Ruhig, eine Zeile | Schmale Spalte, die sich an den Rand einklappen lässt, damit das Zuhause fast den ganzen Bildschirm hat | Groß; der Flurblick startet mit „Bevor du gehst“ und dem Grundriss |
| Tablet oder Laptop | Eine Zeile | Spalte links | Groß |
| Handy | Name, Bereichswechsel, Suche als Lupe | Eine Reihe Ansichten über der Arbeitsfläche | Volle Breite |

Die Werkbank an der Wand wird später geschützt (zum Beispiel mit einer PIN), damit Gäste die Einrichtung nicht versehentlich ändern.

## Schritte

1. Kopfleiste mit Zuhause · Werkbank, Menü Darstellung, Ansichtenspalte im Flurblick; die bestehenden Seiten bleiben eigene Seiten hinter demselben Rahmen.
2. 3D als Ansicht in Zuhause statt als eigene Seite.
3. Suche mit dem Finger.
4. „Weitere Informationen“ mit den ersten Ebenen (Sonne und Wetter gibt es schon, Strom, sobald eine Anbindung ihn liefert).
5. Anmeldung, sobald DomusVox Personen und Rollen kennt.
