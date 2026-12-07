# Themen

Elektrik, Wasser, Heizung, Gas, Netzwerk und Werkstatt sind **Themen**. Ein Thema erscheint erst, wenn jemand es einschaltet; so wird kein Zuhause mit Technik überladen, um die sich dort niemand kümmert. Leitfrage: Mara sieht nie einen Sicherungskasten, nach dem sie nicht gefragt hat, und Ben sagt mit einem Tipp „ich kümmere mich jetzt um die Elektrik“.

Das Wort ist „Thema“ (englisch „topic“). „Blickwinkel“ bleibt für die Review-Blickwinkel in den [Leitlinien](07-guidelines.md).

## Zwei Fragen, zwei Stellen

| | Welche Themen hat dieses Zuhause? | Woran arbeite ich gerade? |
| --- | --- | --- |
| Wo | Werkbank → „Werkbank anpassen“ (Link unter dem Strich der Ansichtenliste) | Menü „Thema“ in der Leiste des Grundriss-Editors, neben Geschoss und 2D/3D |
| Element | Haken „für alle“ und „nur für mich“, Speicherleiste (wie Ablago #281) | Menü mit ✓-Zeilen (wie „Darstellung“) |
| Gespeichert | Im Haus für alle (`House.topics`); „nur für mich“ auf dem Gerät | Auf dem Gerät, bis es geändert wird |
| Ohne Wahl | Kein Thema; das Menü fehlt | „Alles“ |
| Wirkt auf | Gruppen in der Ansichtenliste, Wahlen des Menüs | Ebenen, Katalog, Leitungswerkzeug und Prüfung im Grundriss |

Ausblenden schaltet nichts ab: Eingetragenes bleibt, Links und die Suche führen weiter hin. Ein ausgeblendetes Thema, zu dem schon etwas eingetragen ist (ein Sicherungskasten, ein Netzwerkgerät), trägt das Etikett „eingerichtet, aber ausgeblendet“.

## Was ein Thema mitbringt

Ein Thema ist eine kurze Beschreibung im Kern (`packages/core/src/topics.ts`), kein eigener Bildschirm. Pakete aus der Registry können eigene Themen mitbringen oder ein eingebautes ergänzen (weitere Ansichten, Kategorien oder Wahlen in der Leiste). Sie nennen sie in ihrem Manifest unter `topics`; das Thema Garten (Pflanzen, Beete, Bewässerung, Regen) kommt so mit dem Paket `garden`, damit die eingebaute Liste bei sieben bleibt.

| Thema | Leitungsarten | Katalogkategorien | Ansichten | Gewerke (D63) |
| --- | --- | --- | --- | --- |
| Elektrik | Elektro, Leerrohr | Elektro, Beleuchtung | Sicherungskasten | electrical |
| Wasser | Wasser | Sanitär, Bad | – | water |
| Heizung | Heizung | Heizung | – | heating |
| Gas | Gas | Gas | – | gas |
| Netzwerk | Netzwerk, Leerrohr | Netzwerk | – | network |
| Werkstatt | Druckluft | Werkstatt | – | other |

Höchstens sieben Themen stehen gleichzeitig in der Liste (Ablago C2).

## Ein Thema im Grundriss wählen

1. **Ebenen:** Die Leitungen des Themas sind an, alle anderen Arten aus. Möbel bleiben sichtbar, aber blass; Wände und Räume bleiben wie sie sind. Jede Ebene lässt sich weiter einzeln umschalten.
2. **Katalog:** Er öffnet mit den Kategorien des Themas, gekennzeichnet mit dem Etikett „Thema Elektrik“ und einem Knopf „Alle Kategorien“; nichts ist versteckt.
3. **Werkzeuge:** Das Leitungswerkzeug beginnt mit der ersten Leitungsart des Themas; die Prüfung nennt zuerst die Hinweise des Themas.
4. **Zurück:** „Alles“ im selben Menü stellt die Ebenen wieder her, wie sie vorher waren.

Die Statuszeile sagt in Worten, was sich geändert hat („Thema Elektrik: Leitungen Elektro und Leerrohr an, 3 andere Arten aus“). Wer eine Ansicht eines Themas öffnet (den Sicherungskasten), hat damit dieses Thema gewählt.

## Zuhause bleibt ruhig

Zuhause hat kein Thema-Menü. Ansichten eines Themas (der Sicherungskasten in Zuhause) erscheinen nur, solange das Thema gezeigt wird; „Weitere Informationen“ bietet die Ebenen eines Themas nur dann an. Die Hilfe „eine Sicherung ist rausgeflogen“ bleibt für alle über die Suche erreichbar.

## Elemente

Nichts Neues: Haken in einer Feldgruppe mit Speicherleiste, ein Menü mit ✓-Zeilen, Etiketten ohne Rahmen, der Paket-Chip für Themen aus Paketen, ein Link auf „Werkbank anpassen“ ([Bedienelemente](10-interaction.md)). Farben bleiben Zuständen vorbehalten; nur die Leitungen behalten ihre Farbe je Art.
