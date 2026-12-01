# Plan-Elemente: ein Vorrat, der die Regeln kennt

Im Grundriss-Editor sollen Menschen nicht wissen müssen, wie eine Tür in einer Wand sitzt oder wie weit ein Schrank von ihr absteht. Ein **Vorrat** neben dem Plan hält Elemente zum Hineinziehen bereit. Jede Elementart kennt ihre Platzierungsregel, und der Plan zeigt die Regel beim Ziehen. Leitfrage: Was erleichtert Mara und Renate die Arbeit mit einem Grundriss? (Issues #164, #165; Teil von #139.)

## Raum zuerst

Die Außenhülle kommt meist aus der Adresse oder einem Scan. Was fehlt, ist das Innenleben. Der Editor beginnt deshalb mit Räumen, nicht mit Wänden:

1. **Räume aufziehen**: ein Rechteck ziehen und sagen, was der Raum ist. Die Wände entstehen und werden mit Nachbarn geteilt (#162).
2. **Räume teilen**: eine Linie quer durch einen Raum macht zwei daraus (#163).
3. **Elemente** aus dem Vorrat: Türen, Fenster, Durchgänge, später Möbel und Einbauten (#164, #165).
4. Einzelne Wände bleiben für Feinarbeit und für alle, die in Wänden denken.

## Platzierungsregeln

Jede Elementart hat genau eine Platzierungsregel. Sie bestimmt, wo das Element einrastet, welche Hilfslinien erscheinen und welche Ziele die Tastatur anbietet.

| Regel | Bedeutung | Beispiele | Hilfen beim Platzieren |
| --- | --- | --- | --- |
| In einer Wand | Sitzt in der Wand, bewegt sich nur an ihr entlang, übernimmt ihre Dicke | Tür, Fenster, Durchgang | Rastet in die nächste Wand; Abstand zu beiden Enden; Schwenkbogen |
| Frei | Steht irgendwo im Raum, frei drehbar | Kamin, Tisch, Sofa | Winkel beim Drehen, Abstand zu Wänden |
| An einer Wand | Steht mit dem Rücken zur Wand, hält Abstand | Schrank, Küchenzeile, Heizkörper | Rastet an der Wandfläche ein; Abstand in cm |
| Unter einem anderen | Passt unter ein Element bestimmter Höhe | Stuhl unter Tisch, Spülmaschine unter Arbeitsplatte | Zeigt, ob die Höhe passt |

## Öffnungen: Anschlag und Schwenkbogen

Türen und Fenster wissen, auf welcher Seite das Band sitzt (links oder rechts) und wohin sie öffnen (nach innen oder außen). Der Plan zeichnet Flügel und Schwenkbogen, sodass eine Tür, die an eine Wand oder eine andere Tür stößt, sofort auffällt. Umschaltknöpfe und der Eigenschaften-Kasten ändern beides; der Bogen wird auch in Worten beschrieben („öffnet in den Flur, Band links“).

## Ein Element finden

Sobald der Vorrat mehr als eine Handvoll Elemente hat, steht oben ein Suchfeld. Es findet Namen und Synonyme in der Sprache der Person („Couch“ findet das Sofa, „window“ das Fenster), ordnet die Treffer nach Art und zeigt zuletzt benutzte Elemente zuerst. Mit der Tastatur genügt Tippen und Enter, um den ersten Treffer zu wählen; die Suche ist damit auch der schnellste Weg, ohne Maus ein Element zu setzen.

## Barrierefrei von Anfang an

- **Tastatur und Screenreader**: Element im Vorrat wählen, dann das Ziel aus einer Liste (Wände für „in einer Wand“, Räume für „frei“). Pfeiltasten verschieben, eine Taste dreht oder spiegelt.
- **Zwei Kanäle**: Jede Hilfslinie ist auch eine Zahl oder ein Satz in der Statuszeile.
- **Keine versteckten Gesten**: Ziehen und Ablegen ist ein Weg; Element antippen, Ziel antippen ist der andere.

## Später

Möbel mit echten Maßen über den EAN-Code (#46), Höhen für „unter einem anderen“ und Kollisionsprüfung zwischen Elementen. Jede Art ist Daten (Größe, Regel, optional Höhe), sodass Pakete eigene beisteuern können.
