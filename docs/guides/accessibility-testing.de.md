# Mit Screenreader testen

Jeder Pull Request wird automatisch im Browser geprüft: axe-core gegen WCAG 2.2 AA, nur Tastatur, sichtbarer Fokus, Lesereihenfolge, große Schrift auf schmalem Bildschirm (siehe `packages/wall/e2e`). Wie DomusVox klingt, kann eine Maschine aber nicht hören. Vor jedem Release macht deshalb ein Mensch den kurzen Test unten mit einem echten Screenreader und hält das Ergebnis fest.

Er dauert etwa 15 Minuten. Nimm die [Online-Demo](https://motom001.github.io/domusvox/demo/?demo=still) (`?demo=still` hält das Haus still, damit sich beim Zuhören nichts ändert).

## Screenreader

| Gerät | Screenreader | Einschalten |
| --- | --- | --- |
| Android-Tablet (das Flur-Tablet) | TalkBack | Einstellungen → Bedienungshilfen → TalkBack, oder beide Lautstärketasten 3 Sekunden halten |
| iPhone oder iPad | VoiceOver | Einstellungen → Bedienungshilfen → VoiceOver, oder dreimal die Seitentaste drücken, wenn eingerichtet |
| Android mit Schaltern oder Tastatur | Schalterzugriff | Einstellungen → Bedienungshilfen → Schalterzugriff |

## Der Test

Mach jeden Schritt auf Deutsch und auf Englisch (die Sprachumschaltung ist oben). Ein Schritt ist bestanden, wenn du ihn schaffst, ohne auf den Bildschirm zu schauen.

| Nr. | Schritt | Bestanden, wenn |
| --- | --- | --- |
| 1 | Seite öffnen und zuhören | Der Titel „Flurblick“ oder „Hallway View“ wird vorgelesen, dann die Statuszeile als ganzer Satz |
| 2 | Herausfinden, ob du gehen kannst | Die Statuszeile nennt jedes offene Fenster, jede offene Tür und jedes Licht, das an ist, mit dem Raum |
| 3 | Zur Liste wechseln | Der Knopf sagt „Liste“ und dass er gewählt ist; Etagen und Räume werden als Überschriften vorgelesen |
| 4 | Über Überschriften von Raum zu Raum springen | Jeder Raum ist erreichbar, Etage für Etage |
| 5 | Küchenlicht einschalten | Der Knopf sagt Gerät, Raum und „An“ oder „Aus“; nach dem Doppeltippen wird der neue Zustand vorgelesen |
| 6 | Die Änderung in der Statuszeile hören | Nach wenigen Sekunden wird die Statuszeile mit dem neuen Licht erneut angesagt |
| 7 | Rollladen im Schlafzimmer herunterfahren | Der Rollladen sagt seinen Zustand und „Zum Runterfahren tippen“; „Fährt runter“ wird vorgelesen, später „Unten“ |
| 8 | Grundriss | Jeder Raum wird als Gruppe mit Namen vorgelesen; die Geräte darin sagen dasselbe wie in der Liste |
| 9 | Schriftgröße und hoher Kontrast | Im Menü „Darstellung“ oben rechts als Zeilen, die sagen, welche gewählt ist; an der Wand auch als zwei Knöpfe in der Leiste |
| 10 | Schalterzugriff | Beim Durchlaufen mit dem Schalterzugriff lässt sich jeder Knopf wählen; nichts braucht eine Wischgeste oder hat ein Zeitlimit |

## Ergebnis festhalten

Trag in deinem Pull Request eine Zeile in die Tabelle unten ein, oder öffne ein Issue mit dem, was nicht ging (welcher Schritt, welcher Screenreader, was du gehört hast).

| Datum | Version | Gerät und Screenreader | Sprache | Ergebnis | Notizen |
| --- | --- | --- | --- | --- | --- |
| | | | | | noch nicht durchgeführt |
