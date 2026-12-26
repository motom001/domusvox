# Grundriss bearbeiten

Raumscans sind selten perfekt: eine Wand etwas daneben, eine Ecke, die nicht trifft, ein Raum, der nicht sauber im Haus sitzt. In der Werkbank kannst du das unter **Grundriss bearbeiten** richten, oder einen Grundriss ganz ohne Scan zeichnen. Das geht mit dem Finger auf dem Tablet und mit der Tastatur.

## Beginnen

- Ein Haus, in dem noch nichts gezeichnet ist, fragt zuerst **Wie willst du anfangen?**: gleich hier die Wände zeichnen (wo sie sich schließen, entsteht von selbst ein Raum), mit einer Vorlage beginnen (sie wird in deinen Umriss gesetzt, wenn eine passt; der Umriss bleibt), mit dem Laser messen (laserlog) oder einen Raumscan laden. Jeder Weg führt zum selben Grundriss.
- Solange du deinen ersten Grundriss zeichnest, stehen drei Schritte darüber: Wände, Türen und Fenster und ein Blick auf dein Zuhause, wie das Flur-Tablet es zeigt. Jeder bekommt seinen Haken von selbst. **Schritte ausblenden** räumt sie für immer weg.
- Mit deinem eigenen Zuhause aus **Zuhause einrichten** zeigt der Editor dessen Wände. Jede Änderung wird sofort in diesem Browser gespeichert.
- Ohne eigenes Zuhause zeigt er das Musterhaus. Du kannst alles ausprobieren; nichts wird gespeichert.
- Ein Geschoss ohne Wände bietet **Wänden um die Räume** (aus gezeichneten oder gescannten Räumen) und **Wänden entlang des Hausumrisses** (aus öffentlichen Kartendaten) an.

## Plan aus einem anderen Planer mitbringen

Du hast dein Zuhause in Sweet Home 3D, Floorplanner, magicplan, Planner 5D, RoomSketcher oder einem anderen Planer angefangen? Wähle unter **Wie willst du anfangen?** **Plan mitbringen**, oder öffne `plan-import.html`.

- **Wo hast du angefangen?** listet die Programme. Die Wahl ist freiwillig: Sie zeigt, wie du die Datei aus dem Programm bekommst und ob das Programm für den Export Geld verlangt.
- Lege die Datei oder ZIP ab. DomusVox erkennt sie am Inhalt, nicht am Namen, und sagt, was sie ist.
- Ein Zuhause aus Sweet Home 3D (`.sh3d`, gespeichert ab Version 5.3), ein Floorplanner-Projekt (die ZIP aus **Quick Export** mit FML oder die `.fml`-Datei) und eine Datei aus 3D Floorplan werden gleich dort gelesen: Du siehst, was mitkommt und was zurückbleibt, und übernimmst sie als neue Version. Aus Sweet Home 3D kommen die Ebenen als Geschosse, Wände mit Dicke und Höhe, Räume mit ihren Namen, Türen und Fenster in ihren Wänden und Möbel als Blöcke ihrer Größe in ihrem Raum. Gebogene Wände kommen gerade an; Leuchten, Beschriftungen, Maßlinien und das Hintergrundbild bleiben zurück. Ein Floorplanner-Projekt bringt dasselbe, aus dem ersten Entwurf jedes Geschosses; seine Möbel kommen als einfache Blöcke, weil die Datei nicht sagt, was ein Stück ist.
- Ein Plan aus openPlan3D, ein Raumscan oder ein Bild des Plans führt zu der Seite, die ihn liest.
- Ein IFC-Gebäudemodell (`.ifc`, IFC2X3 oder IFC4) vom Architekten oder aus magicplan wird dort ebenfalls gelesen: Geschosse werden zu Geschossen, Räume kommen mit ihren Namen, Wände, Türen und Fenster mit ihren Maßen. Möbel bleiben zurück. Ein Modell aus magicplan gilt als Scan, eines aus einem Planungsprogramm als Plan.
- CAD-Zeichnungen (DXF, DWG) werden erkannt, aber noch nicht gelesen. Bis dahin zeichnest du die Räume über einem Screenshot oder PDF des Plans nach.
- Die Datei wird in diesem Browser gelesen. Nichts wird hochgeladen.

## Einfache Ansicht und mehr Werkzeuge

Zuerst zeigt der Editor nur, was die meisten brauchen: Räume aufziehen und teilen, Türen und Fenster einsetzen, rückgängig machen, zoomen. **Mehr Werkzeuge** holt einzelne Wände, Einrasten, Winkel, Längen, Räume aus Wänden finden und Wände mit Zahlen dazu; die Wahl bleibt in diesem Browser gespeichert.

## Räume aufziehen

Der schnellste Weg zum Innenleben deines Hauses: **Räume aufziehen** ist von Anfang an an. Wähl, was der Raum ist (Küche, Bad, Flur …), und zieh dann von einer Ecke des Raums zur gegenüberliegenden, oder tippe auf eine freie Stelle für einen Raum in typischer Größe für seine Nutzung. Er richtet sich an Wänden und der Hausumrandung in der Nähe aus, und du passt ihn danach an. Die Wände entstehen von selbst, und nebeneinander liegende Räume teilen sich ihre Wand. Ziehst du einen Raum in schon vorhandene Wände hinein, wird der Rest ein eigener Raum. Ziehst du ihn über einen Raum, der noch keine Wände hat, bekommt dieser die Wände und behält seinen Namen. **Raum mit Zahlen anlegen** geht ohne Zeigen: eine Ecke, die Breite nach Osten und die Tiefe nach Süden (leer gelassen die typische Größe). Räume sind nach ihrer Nutzung leicht eingefärbt; der Name sagt es immer auch.

## Einen Raum als Ganzes ändern

Tippe auf einen Raum, um ihn zu wählen: Er zeigt seine Größe und an jeder Seite einen Griff. Zieh an einem Griff, um den Raum größer oder kleiner zu machen; ein Nachbarraum, der diese Wand teilt, ändert sich mit. Eine Wand, die über die Ecke des Raums hinaus weiterläuft, bleibt, wo sie ist, und bekommt eine kurze Wand zur verschobenen Seite. Zieh den Raum selbst (mit **Auswählen und verschieben**), um ihn als Ganzes zu verschieben. **Größe und Lage** in der Raumliste, langes Drücken oder ein Rechtsklick auf den Raum öffnet Breite und Tiefe als Zahlen und Knöpfe, die ihn um je 10 cm verschieben. Jeder Schritt lässt sich rückgängig machen.

## Räume teilen

**Räume teilen** trennt einen Raum mit einer Wand: Wähl, was der neue Teil ist, und zieh eine Linie quer durch den Raum. Sie muss die Wände nicht treffen; sie wird bis zu ihnen verlängert. In der Raumliste gibst du jedem Raum seine Nutzung; ein Raum, dessen Name nur sagte, was er ist („Raum 3“, „Küche“), bekommt das neue Wort als Namen.

## Wände zeichnen

Wähle **Wände zeichnen**. Zieh von einer Ecke zur anderen, oder tippe auf den Anfang und dann auf das Ende. Die Wand rastet zuerst an Ecken ein, dann an Hausecken, dann auf Wänden und dem Umriss, und richtet sich gerade zu ihrem Anfang aus. Ein Kreis zeigt, wo sie einrastet, und der Text über dem Plan sagt, woran. **An Ecken und Wänden einrasten** schaltet das ab.

Ein Ende mitten auf einer Wand teilt diese Wand, damit beide verbunden sind.

## Wände ändern

Wähle **Auswählen und verschieben**:

- Zieh eine Wand, um sie zu verschieben. Die anschließenden Wände dehnen sich mit.
- Zieh einen Punkt, um eine Ecke zu verschieben. Alle Wände, die dort zusammenkommen, folgen.
- Im Feld daneben: eine genaue **Länge** eingeben (Komma geht auch) und wählen, welches Ende bleibt; die Wand um 10 cm in eine Himmelsrichtung schieben; **In der Mitte teilen**; **Wand löschen**. Türen und Fenster bleiben in ihrer Wand.

**Rückgängig** und **Wiederholen** nehmen jeden Schritt zurück (auch Strg+Z und Strg+Y).

## Türen und Fenster

Wähl eine Wand, dann **Tür einsetzen** oder **Fenster einsetzen**: sie kommen in die Mitte der Wand. Zieh sie an der Wand entlang, oder wähl sie in der Liste und gib Breite und Abstand von einem Ende der Wand ein. **Richtung …** schiebt sie um 10 cm; die Pfeiltasten machen das Gleiche bei der gewählten Tür oder dem gewählten Fenster. Sie bleiben immer in ihrer Wand und gehören zu den Räumen auf beiden Seiten.

## Türen, Fenster und Durchgänge einsetzen

Über dem Plan lassen sich **Tür**, **Fenster** und **Durchgang** auf eine Wand ziehen; sie rasten in die nächste ein. Oder du wählst eins und tippst auf die Wand (oder wählst die Wand mit der Tastatur in der Liste). Türen und Fenster zeigen ihren Flügel und den Schwenkbogen: Eine Tür öffnet zu der Seite, von der du sie gesetzt hast, ein Fenster in den Raum. Im Eigenschaften-Kasten drehen **Band ans andere Ende** und **Zur anderen Seite öffnen** sie um, und ein Satz sagt, wie sie aufgeht.

## Räume aus Wänden

**Räume aus Wänden finden** macht aus jeder Fläche, die Wände umschließen, einen Raum. Ein Raum, den es schon gab, behält Namen, Geräte und Möbel und nimmt die Form seiner Wände an; eine neue Fläche wird „Raum 6“ usw., den du in der Raumliste umbenennst. Ein Raum, den die Wände nicht ringsum umschließen, wird über dem Plan genannt, damit du die Lücke schließen kannst. Jede Wand und Tür kennt danach die Räume auf ihren Seiten.

## Lücken und Räume entfernen

Räume werden nur gefunden, wo Wände ringsum schließen. Ein Wandende, das auf keine andere Wand trifft, ist mit rotem Ring und Nummer markiert, und der Kasten über dem Plan nennt die Anzahl; **Wo sind die Lücken?** listet jede mit dem Abstand zur nächsten Wand. **Lücken schließen** richtet, was Raumscans typischerweise hinterlassen: Wände, die sich kreuzen, werden dort geteilt, Enden wenige Zentimeter auseinander treffen sich, eine zu kurze Wand (bis 30 cm) wird bis zur nächsten Wand verlängert, ein kurzer Überstand wird abgeschnitten, und eine Lücke bis 2 m zwischen zwei Wänden in einer Flucht wird eine Wand mit Durchgang. Eine Wand, die über einer anderen gezeichnet ist, zählt als eine Wand.

Jeder Raum in der Raumliste hat **Entfernen**. Seine Möbel gehen mit; ein Raum mit Geräten bleibt, bis sie verschoben sind. „Rückgängig“ holt ihn zurück.

## Genau hinsehen

Jede Wand zeigt ihre Länge daneben; **Längen** schaltet die Zahlen aus. Vergrößern geht mit dem Mausrad, zwei Fingern oder **−**, **Alles zeigen** und **+**. Vergrößert schiebst du den Plan, indem du eine leere Stelle ziehst (oder mit der mittleren Maustaste).

## Winkel

Jede Ecke, an der zwei Wände zusammentreffen, zeigt ihren Winkel: ein kleines Quadrat für einen rechten Winkel, sonst einen Bogen mit Gradzahl. Eine Ecke, die fast, aber nicht genau 90° hat, ist rot markiert, und ein Kasten über dem Plan bietet **Auf 90° ausrichten** an: Die kürzere Wand jeder solchen Ecke dreht sich um sie und behält ihre Länge. **Winkel** schaltet die Markierungen aus.

## Eigenschaften direkt an der Wand

Klick mit der rechten Maustaste auf eine Wand, Tür oder ein Fenster, oder halte den Finger darauf: Die Eigenschaften öffnen sich genau dort. Bei einer Wand Länge, Dicke und Höhe, bei Türen und Fenstern Art, Breite, Abstand vom Ende, Höhe und Brüstungshöhe. **Übernehmen** setzt alles auf einmal und lässt sich rückgängig machen. Aus dem Kasten heraus kannst du auch eine Tür oder ein Fenster einsetzen, die Wand teilen oder löschen. Mit der Tastatur drückst du auf einer Wand in der Liste die Menütaste (oder Umschalt+F10). Escape schließt den Kasten.

## Sichern und laden

Unter **Datei** sichert **Als DomusVox-Datei sichern** das ganze Haus als JSON-Datei, und **DomusVox-Datei laden** liest sie wieder ein (Rückgängig holt den vorigen Grundriss zurück). **Geschoss als 3D-Modell sichern (GLB)** schreibt das gezeigte Geschoss als Wände, Türen, Fenster und Raumböden, benannt wie bei Raumscans („Wall0“, „Door1“, „Floor_Kitchen“); andere 3D-Programme öffnen es, und die Raumscan-Prüfung liest es wieder ein. Alles passiert im Browser; nichts wird hochgeladen.

## Frühere Stände und andere Zuhause

Jede Änderung hier wird als Version des geöffneten Zuhauses aufgehoben. Unter **Werkbank → Zuhause** zeigt **Ändern** neben einem Zuhause seine Versionen mit Uhrzeit und Herkunft; **Auf diesen Stand zurück** macht diesen Stand wieder zum neuesten, nichts dazwischen geht verloren. In derselben Ansicht bleiben mehrere Zuhause getrennt, zum Beispiel dein eigenes und ein schneller Versuch mit einer anderen Adresse.

## Möbel und 3D in openPlan3D

Im DomusVox-Container ist openPlan3D dabei und öffnet sich direkt hier: **Hier in openPlan3D bearbeiten** zeigt es im Arbeitsbereich, mit deinem Plan und in deiner Sprache; Kopfzeile und Ansichten bleiben stehen. Die Außenwände aus deiner Adresse kommen gesperrt an, damit sie so bleiben, wie sie gemessen wurden; muss eine wirklich verschoben werden, entsperrst du sie in openPlan3D. Ist der Plan nach der Himmelsrichtung gedreht, wird er für openPlan3D gerade gelegt und auf dem Rückweg wieder zurückgedreht. Weitere Gebäude auf deinem Grundstück, etwa eine Garage, kommen mit ihren eigenen Wänden mit, und die gewählten Flurstücke erscheinen als gestrichelter Umriss; beides bleibt in openPlan3D und ändert das Haus hier nicht. Jedes Speichern dort kommt sofort hier an, ganz ohne Datei; Darüber steht laufend, ob alles zusammenpasst, mit einem Hinweis, was zu tun ist. Der Hausumriss erscheint in jedem Geschoss als gestrichelte Linie, an der Wände einrasten, die Flurstücke im Erdgeschoss ebenso; ein Raum, der über das Haus hinausragt, ist rot markiert, und **Zeigen** springt zu ihm. Steht das Haus dort wirklich vor, etwa mit einem Erker, beendet **Passt so** den Hinweis für diesen Raum. Frühere Stände holst du über den Versionsverlauf (Uhr) in openPlan3D zurück. Ein „Fertig“ braucht es nicht, alles ist schon übernommen. Ist ein eingezeichnetes Stück in DomusVox zugeordnet (der Sicherungskasten, ein Netzwerkgerät, der Kessel, ein Heizkreisverteiler, ein Absperrhahn), zeigt openPlan3D bei der Auswahl unter **Ausstattung** einen Knopf, der dessen Seite öffnet; dort führt **Im Grundriss zeigen** wieder hierher, aufs richtige Geschoss und mit dem Stück ausgewählt in der Mitte. Wo openPlan3D nicht dabei ist (Online-Demo), öffnet sich der Plan im einfachen Editor, den diese Seite unten beschreibt. Das openPlan3D-Projekt selbst wird aufbewahrt, damit Möbel und Materialien beim nächsten Mal wieder da sind, solange die Wände hier nicht geändert wurden; Namen von Räumen und Stücken, die du hier änderst, kommen hinein. Nimmt ein Speichern in openPlan3D einen Raum heraus, nennt ihn die Leiste darüber, mit seinen Geräten und dem Raum, in dem sie jetzt sind; Rückgängig in openPlan3D holt ihn zurück. Die Möbel deiner installierten Pakete stehen in der Objektliste von openPlan3D unter **Aus deinen Paketen**; ein platziertes Stück behält Modell, Lizenz und Quelle im openPlan3D-Projekt und kommt hier als dieses Paketelement zurück. In seinen Eigenschaften wählst du die Ausführung (etwa Spiegel- statt geschlossener Fronten), die Farben und Teile zum Ein- und Ausschalten, etwa die Rückenlehne eines Barhockers; alle drei kommen mit hierher zurück. Nichts verlässt deinen DomusVox-Server.

Ohne den Container, zum Beispiel in der Demo auf der Website, öffnet sich openPlan3D stattdessen in einem neuen Tab:

[openPlan3D](https://openplan3d.com) ist ein freier Grundriss-Editor (MIT-Lizenz) mit Möbeln aus einem Katalog, 3D-Ansicht, Materialien, DXF und PDF. **In openPlan3D öffnen** übergibt ihm den Plan des ganzen Hauses: Wände, Türen, Fenster, Durchgänge, Möbel und die Räume mit ihren Namen, jedes Geschoss als eigene Ebene. Der Plan steckt im Link hinter dem `#`, den der Browser nie an einen Server schickt, und openPlan3D behält ihn im Browser; Adresse und Geräte gehen nicht mit.

Zurück kommt er so: in openPlan3D als JSON oder Projekt-ZIP exportieren und die Datei bei **Aus openPlan3D zurückholen** wählen. In den Geschossen in der Datei ersetzen ihre Wände, Türen, Fenster und Möbel die hiesigen, und die Räume werden neu gefunden: Ein Raum, der bleibt, wo er war, behält Namen und Geräte, und Namen aus openPlan3D kommen mit. Rückgängig nimmt alles zurück. Unter **Wo openPlan3D läuft** trägst du die Adresse eines openPlan3D ein, das du zu Hause betreibst.

## Grundriss prüfen

Über dem Editor sagt DomusVox, wie viele Hinweise noch einen Blick wert sind, und im Plan steht jeder davon als kleiner Punkt an seiner Stelle mit einer kurzen Zeile, warum: rot für einen wahrscheinlichen Fehler, orange für etwas Ungewöhnliches. **Grundriss prüfen** öffnet die Liste neben dem Plan: für alle Geschosse oder eines, auf Wunsch auch barrierefrei (DIN 18040-2). Jeder Hinweis sagt, wo er ist, was nicht passt und was zu tun ist; **Zeigen** springt an die Stelle. Was so richtig ist, etwa ein Balkon ohne etwas darunter, bestätigst du einmal mit **So gewollt**. Er wandert nach unten zu **Bestätigt** und meldet sich nicht mehr, bis sich an der Stelle etwas ändert; **Wieder prüfen** holt ihn zurück. Ein wahrscheinlicher Fehler, etwa ein Raum ohne Tür, lässt sich nicht bestätigen. Die Prüfung achtet auch darauf, dass man aus jedem Geschoss ins Freie kommt, über eine Außentür oder eine Treppe zu einem Geschoss mit einer, und dass kein Fenster mit der Unterkante unter dem Gelände liegt; vor einem Kellerfenster mit Lichtschacht wählst du **So gewollt**. Unter der Zusammenfassung steht **Was geprüft wurde**: wie viele Räume, Türen und Fenster, Flure und Schlafräume die Prüfung angesehen hat, mit den eingeschalteten Zusätzen; Räume ohne Raumart werden mit Namen genannt, denn dort lassen sich Rauchwarnmelder und Steckdosen nicht prüfen. Stehen Außenwände nicht mit ihrer Außenseite auf dem Hausumriss, etwa weil sie mittig darauf gezeichnet sind, sagt es ein Hinweis je Geschoss; dort trägst du die Dicke der Außenwände ein (am einfachsten an einer Fensterlaibung gemessen) und richtest sie mit **Ausrichten** aus, Innenwände, die an sie stoßen, wachsen mit. **Bundesland, für die Bauordnung** legt fest, welche Landesbauordnung die Hinweise nennen; beim Einrichten über die Adresse wird es schon gesetzt (nur das Bundesland, nie die Adresse). In Berlin und Brandenburg braucht jeder Aufenthaltsraum außer der Küche einen Rauchwarnmelder, sonst die Räume, in denen jemand schläft; dazu jeweils die Flure von dort nach draußen.

Die Prüfung sieht sich auch die Leitungen und Teile im Plan an. Ein Kabel oder Rohr muss in einer Wand liegen, die so hoch ist wie die Leitung, in der Decke über einem Raum oder im Boden: nicht über der Brüstung eines Balkons oder neben einem Kniestock, und nicht über eine Tür oder ein Fenster hinweg. Ein Teil in einem oberen Geschoss außerhalb aller Räume schwebt in der Luft. Die Tür von Kühlschrank, Spülmaschine, Backofen, Waschmaschine oder Kleiderschrank braucht Platz davor zum Öffnen, beim Kühlschrank die ganze Breite, beim Kleiderschrank die halbe. Vor der Küchenzeile bleiben 1,20 m frei (DIN 18011), an Antritt und Austritt einer Treppe 0,80 m (DIN 18065). Eine Tür mit einem Drehflügel ist selten breiter als 1,10 m innen und 1,25 m außen. Ein Fernseher, Schrank, Regal oder Kühlschrank bis 0,50 m vor einem Fenster und höher als die Brüstung nimmt das Licht; unter der Brüstung ist er in Ordnung. Die Vorwand eines Wand-WCs bleibt mindestens 5 cm unter der Brüstung eines Fensters dahinter. Teile mit üblicher Höhe werden daran gemessen:

| Teil | Unterkante über dem Boden | Quelle |
| --- | --- | --- |
| Steckdose | 0,15 bis 1,25 m, meist 0,30 m; über der Arbeitsplatte 1,05 bis 1,15 m | DIN 18015-3 |
| Lichtschalter | 0,80 bis 1,20 m, meist 1,05 m; barrierefrei 0,85 m | DIN 18015-3, DIN 18040-2 |
| Rauchwarnmelder | an der Decke | DIN 14676-1 |
| Deckenleuchte | an der Decke | üblich |
| Pendelleuchte | 1,20 bis 2,60 m; über dem Tisch 0,60 bis 0,80 m darüber | üblich |
| Heizkörper | 0,05 bis 0,60 m, meist 0,15 m | üblich |
| Fernseher | 0,35 bis 1,30 m, Bildmitte etwa auf Augenhöhe im Sitzen | üblich |
| Wallbox | 0,60 bis 1,40 m, Stecker auf etwa 1,20 m | Hersteller |
| Gartensteckdose | 0,20 bis 1,20 m | üblich |

Ist eine Abwasser-Steigleitung gezeichnet (im Editor: Leitungswerkzeug, **Steigleitung**, mit der Höhe, in der sie auf jedem Geschoss austritt), schaut die Prüfung auch auf jedes Waschbecken, WC, jede Dusche, Badewanne, Waschmaschine und Spülmaschine auf diesem Geschoss: Hat das Abwasser vom Ablauf bis zur Steigleitung genug Gefälle? Der Weg ist die gezeichnete Abwasserleitung vom Gerät zur Steigleitung; ohne sie wird er entlang der Wände geschätzt, und der Hinweis sagt das. Gemeldet werden zu wenig Gefälle (unter 1 %), eine Leitung über 4 m oder mehr als 1 m Höhenunterschied ohne Lüftung, mit den Grenzwerten aus DIN EN 12056-2 zusammen mit DIN 1986-100. Die Ablaufhöhen sind übliche Werte je Gerät und können abweichen; mit Hebeanlage bestätigst du mit **So gewollt**.

**In Zahlen** zeigt das Haus als Zahlen neben dem Plan: die Grundfläche aller Räume, eine geschätzte Wohnfläche und je Geschoss eine Tabelle der Räume mit Boden- und Wandfläche (für Farbe, Fliesen, Tapete), Steckdosen, Netzwerkdosen und Schaltern; **Zeigen** findet den Raum im Plan. Die Längen gezeichneter Leitungen werden je Art zusammengezählt. Mit **Auch Steckdosen prüfen (RAL-RG 678, ein Stern)** nennt die Prüfung Räume mit weniger Steckdosen, als diese Richtlinie vorsieht.

**Rettungswege** über dem Editor schaltet eine Ebene wie auf einem Fluchtplan ein: Von jedem Schlaf- und Kinderzimmer führt eine grüne, gestrichelte Linie mit Pfeil durch Türen und Flure nach draußen; im Obergeschoss führt sie zum oberen Ende der im Plan gezeichneten Treppe, und im Erdgeschoss führt eine Linie von ihrem Fuß durch die Haustür weiter (ohne gezeichnete Treppe endet sie im Flur oben). DomusVox rechnet jeden Weg durchs Haus in Gehzeit, auch über die Treppe; ein Geschoss mit zwei Treppen nach unten hat seinen zweiten Rettungsweg und braucht kein Rettungsfenster. Wo Möbel weniger als 0,80 m lassen, steht die Breite rot daneben. Räume zum Schlafen über dem Erdgeschoss brauchen außerdem ein Fenster, über das die Feuerwehr retten kann (lichte Öffnung mindestens 0,90 × 1,20 m, Brüstung höchstens 1,20 m, MBO § 37); die Prüfung nennt Räume ohne ein solches. Mit **Auch als Arbeitsstätte prüfen (ASR A2.3, bis 5 Personen)** beginnen die Wege in jedem Aufenthaltsraum, und Flure brauchen 0,90 m, Türen 0,80 m.

**Erreichbarkeit** über dem Editor zeigt, wie weit es zu Fuß zum nächsten Feuerlöscher, Druckknopfmelder oder Defibrillator ist, wie die WLAN-Ausleuchtung: grüne Ringe bis 20, 40, 60 und 90 Sekunden, nach außen heller, darüber hinaus zartrot; jeder Raum nennt seine Zeit. Der Weg führt durch Türen und Flure und über die im Plan gezeichneten Treppen. Die Geräte setzt du aus dem Paket Sicherheit. Mit **Rettungswege** wird jedes Stück eines Wegs durch einen Raum ohne Rauchmelder rot, etwa der Flur kurz vor der Haustür.

## Mit dem Laser messen

Längen im Grundriss können direkt von einem Bluetooth-Laser kommen: Der Grundriss übernimmt die Messung in die Länge, die du gerade bearbeitest. Um ein ganzes Geschoss Wand für Wand zu messen, wähl unter **Wie willst du anfangen?** den Weg **Mit dem Laser messen**; laserlog misst und gibt das Geschoss zurück. Den früheren Rundgang durchs Zuhause mit eigenem **Räume nachmessen** gibt es nicht mehr (#591).

## Tastatur und Screenreader

Jede Wand steht mit Länge und Richtung in der Liste neben dem Plan. Wähl eine aus, dann verschieben die Pfeiltasten sie um 10 cm (mit Umschalt 1 cm) und Entf löscht sie. Jede Änderung wird in Worten angesagt.

**Wand mit Zahlen anlegen** zeichnet eine Wand ohne Zeigen: Ecke zum Beginnen, Himmelsrichtung und Länge wählen. Das Ende der neuen Wand wird als nächster Anfang angeboten, so gehst du Wand für Wand um einen Raum herum.
