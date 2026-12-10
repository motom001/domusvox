# Sicherungskasten eintragen

DomusVox zeigt deinen Sicherungskasten so, wie er an der Wand hängt, und sagt, welcher Schalter welche Steckdose oder Lampe abschaltet. Du trägst ihn einmal in der Werkbank ein; unter Zuhause kann ihn dann jeder nachsehen.

> Diese Übersicht ersetzt keine Elektrofachkraft. Arbeiten am Stromnetz nur durch Fachleute.

## 1. Den Kasten beschreiben

Öffne **Werkbank → Sicherungskasten**. DomusVox fragt:

- **Kasten im Grundriss**: Hast du den Kasten im Grundriss eingezeichnet (**Elektro → Sicherungskasten**) und ihm dort einen Namen gegeben, wählst du ihn hier aus. Name und Raum kommen dann aus dem Grundriss, das Formular fragt nicht mehr danach.
- **Name**, **Geschoss** und **Raum**: nur für einen Kasten, der nicht im Grundriss ist. Erst das Geschoss wählen, dann den Raum darauf.
- **Reihen**: wie viele Reihen mit Teilen der Kasten hat.
- **Plätze je Reihe**: wie viele schmale Plätze (Teilungseinheiten, „TE“) in eine Reihe passen. Übliche Kästen haben 12, breite 18 oder 24. Reihen dürfen verschieden sein: Haken bei „Alle Reihen haben gleich viele Plätze“ entfernen.
- **Beschriftung**: wie das Klebeschild zählt, aus einer Liste gewählt. *Durchgezählt* ergibt F1, F2, … über alle Reihen (der Buchstabe lässt sich ändern, z. B. Q). *Reihe und Platz* ergibt 1.1, 1.2, … 2.1. *Nur, was ich eintippe* überlässt die Bezeichnungen dir.

Einen zweiten Kasten (Zählerschrank, Unterverteilung im Keller) legst du mit **Weiteren Kasten anlegen** an.

**Im Grundriss zeigen** öffnet den Grundriss auf dem Geschoss des Kastens, wählt ihn aus und rückt ihn in die Mitte. Umgekehrt steht bei einem ausgewählten Kasten im Grundriss unter **Ausstattung** ein Knopf, der diesen Sicherungskasten öffnet. Dasselbe gilt für Netzwerkgeräte, Wärmeerzeuger, Heizkreisverteiler und Absperrhähne, die im Grundriss eingezeichnet sind.

## 2. Die Teile einsetzen

Zieh ein Teil aus der Liste in eine Reihe, mit dem Finger oder der Maus. Oder tipp das Teil an und dann einen freien Platz. Ein Teil im Kasten lässt sich woandershin ziehen; mit der Tastatur wählst du es aus und nimmst die Pfeiltasten.

Noch schneller: Das gelbe **+** hinter dem letzten Teil einer Reihe fragt **Was kommt hierhin?** und zeigt die Teile in vier Gruppen (Schutz; Schalten, Messen, Steuern; Versorgung und Verdrahtung; Smart-Home-Bus) mit dem, was sie tun, und wie viele Plätze (TE) sie brauchen. **Reihe anlegen** unter der letzten Schiene legt eine Reihe so lang wie die darüber an. Neben einem gewählten Teil verschieben die Pfeile es um einen Platz oder eine Reihe, **Duplizieren** setzt eine Kopie mit allen Werten direkt daneben (für viele gleiche LS-Schalter; Bezeichnung, Zählernummer, Notizen und Busadressen bleiben beim Original), **Blindabdeckung rechts** schließt den nächsten Platz, **Rechts hinzufügen** fragt, was dorthin kommt. **Ansehen** und **Bearbeiten** über dem Kasten wechseln zwischen nur Anschauen (wie auf einem Flur-Tablet) und Ändern; die Wahl bleibt auf diesem Gerät.

Tipp ein Teil an, um seine Werte einzutragen: wofür es ist („Küche Steckdosen“), Nennstrom, Charakteristik (B16), Pole, Fehlerstrom (30 mA) und der FI-Schalter, hinter dem es sitzt. Die eigene Bezeichnung gewinnt immer vor der gezählten.

Unter **Mehr zum Teil** nimmt jedes Teil außerdem seine Phase (in einem Haus mit drei Phasen), Hersteller und Modell, den Ort, wenn es nicht in diesem Kasten sitzt (die Hauptsicherung im Zählerschrank im Keller), Schlagworte und Notizen mit Datum auf; ein Zähler auch die Zählernummer. Busteile (Aktor, Busnetzteil, Busgateway, Eingangsmodul) nehmen ihr Bussystem (KNX, DALI, Modbus, Zigbee, Z-Wave, Matter), ihre physikalische Adresse und ihre Kanäle auf, jeweils mit Funktion, Gruppenadresse und dem, was sie schalten oder lesen. Der Filter über dem Kasten bietet die Schlagworte dann neben den Räumen an. Neben den üblichen Teilen gibt es Spannungswächter, Zeitschaltuhren, Dimmer, Hutschienen-Steckdosen, Netzteile 12/24 V, Netzumschalter und USV.

Die **Hauptleitungsabzweigklemme** (HLAK) verteilt die dicke Hauptleitung hinter dem Hauptschalter auf die FI-Schalter: graue Klemmblöcke mit dicken Schrauben, je Phase einer. Sie nimmt Pole, Querschnitt (z. B. 25 mm²) und die Abgänge je Pol auf. Häng sie an den Hauptschalter und die FI-Schalter an sie; dann zeigt der Stromlaufplan sie zwischen Hauptschalter und FI, und schaltest du in der Simulation den Hauptschalter aus, wird alles dahinter stromlos. Bei **Reihenklemmen** (X1, X2 …) gibst du unter **Klemmen** von links nach rechts an, welche Klemme was trägt: grau L1, L2, L3, blau N, grün-gelb PE. Im Kasten erscheinen sie dann in ihren Farben. Beim Stromkreis gibst du unter **Landet auf Klemmen** an, auf welcher Klemmleiste und welchen Klemmen der Draht von der Sicherung ankommt, z. B. X5 und 1-3; der LS-Schalter und die Klemmleiste zeigen das dann als „X5:1-3“.

In einem Haus mit drei Phasen steht die **Phase** gleich neben den Polen. Ein Teil mit drei oder vier Polen (der 4-polige FI, ein 3-poliger LS) hängt an L1, L2 und L3, da gibt es nichts zu wählen. Ein 1-poliger LS oder ein 2-poliger FI (1+N) bekommt eine Phase, ein 2-poliger LS zwei. Sitzen die LS-Schalter einer Reihe auf einer **Phasenschiene**, stell bei einem von ihnen „Phasenschiene in Reihe …“ auf „Ab L1 reihum“: Dann bekommen sie von links L1, L2, L3 reihum, je Pol eine, solange du keine eigene Phase einträgst. Im Kasten trägt jeder LS seine Phase als kleine Marke (L1 braun, L2 schwarz, L3 grau), der Stromlaufplan nennt sie, und unter Zuhause lässt die Abschaltsimulation mit **Ausfall einer Phase** eine Phase fehlen.

Über dem Kasten stehen ein paar Zahlen (Stromkreise, FI-Schutz, belegte Plätze, zu prüfende Teile) und die Farben der Teile: rot der Hauptschalter, blau der FI, violett der FI/LS, grau die LS-Schalter und so weiter. Zeig mit der Maus auf ein Teil oder wähl es aus, dann leuchtet alles auf, was dazugehört: ein FI mit seinen LS-Schaltern, ein LS-Schalter mit seinem FI; die Zeile unter dem Kasten nennt die Räume, die es versorgt. Tipp eine Farbe an, um alle Teile dieser Familie aufleuchten zu lassen. Das gewählte Teil steht neben dem Kasten mit seinen Kennwerten, der dahinter eingetragenen Last, einem kleinen Plan der versorgten Räume, woran es hängt und was daran hängt.

Unsicher, welches Teil was ist? Öffne unter dem Kasten **Woran erkenne ich die Teile?**. Dort siehst du jedes Teil von vorn, mit dem, worauf du achten kannst: Der FI hat eine Prüftaste „T“ und die Aufschrift 30 mA, ein LS-Schalter ist einen Platz breit und trägt B16 oder C16. Zu vielen Teilen gibt es dazu ein Foto eines echten Geräts; ein Rahmen zeigt, wo die Werte aufgedruckt sind. Die Fotos stammen von Wikimedia Commons unter CC0 oder CC BY, die Quelle steht jeweils darunter.

## 3. Sagen, was jeder Stromkreis versorgt

Wähle einen LS-Schalter und **Stromkreis hinzufügen**. Unter **Versorgt** wählst du einen ganzen Raum oder die Steckdosen, Lampen und Geräte aus dem Grundriss, auch smarte Lampen aus Homey oder Home Assistant. Gib das **Kabel** an: Adern × Querschnitt (z. B. 3 × 1,5 mm² oder 5 × 2,5 mm²), Typ und Länge, wenn bekannt.

Mit der Länge und der **Last am Ende** (z. B. 11000 W für eine Wallbox) rechnet DomusVox grob aus, wie viel Spannung und Leistung das Kabel unterwegs verliert. Liegt der Spannungsfall über den üblichen 3 %, nennt es das nächstdickere Kabel, das reichen würde, z. B. 5 × 10 mm² statt 5 × 6 mm² über 90 m für eine 22-kW-Wallbox. Das ist ein Richtwert für die Planung: Das Kabel bemisst eine Elektrofachkraft.

Unter **Schalter und Lampen** bekommt jeder im Grundriss gezeichnete Schalter die Lampen, die er schaltet, und das Kabel dorthin.

Was du nicht weißt, bleibt leer. Nichts wird geraten.

## 4. Nachsehen und drucken

Unter **Zuhause → Sicherungskasten** wird der Kasten nur gezeigt: Tipp ein Teil an, um zu sehen, was es abschaltet. **Beschriftung drucken** druckt den Kasten und die Liste der Bezeichnungen für die Kastentür, dazu einen QR-Aufkleber: Ein Handy im Heimnetz, das ihn scannt, öffnet diesen Kasten unter Zuhause. Der Code enthält nur die Adresse von DomusVox in deinem Heimnetz; druck ihn deshalb von dieser Adresse aus (zum Beispiel vom NAS), nicht von `localhost`. **Kein Strom in einem Raum?** führt dich in Ruhe Schritt für Schritt durchs Wiedereinschalten eines ausgelösten Automaten oder FI und sagt, wann du lieber eine Elektrofachkraft rufst.

Bevor du eine Lampe tauschst, tipp den Raum im Plan an: **Sicher abschalten** nennt die Sicherung für den Raum und für jede Steckdose, Lampe und jedes Gerät darin, und wo sie sitzt („Reihe 2, 4. von links“; bei mehreren Feldern auch das Feld). Ein Lichtschalter oder ein Smart-Home-Schalter gilt nie als aus.

Das **Schaltbild mit Stromfluss** wird aus dem Eingetragenen gezeichnet: vom Netz über Zähler und Hauptschalter auf die Sammelschiene, dahinter die FI mit ihren Sicherungsautomaten und Stromkreisen. Die Striche laufen in die Richtung, in die der Strom fließt, dicker und schneller bei mehr Leistung. Ist Bewegung ausgeschaltet, zeigen Pfeile die Richtung.

Unter **Netz, Solar und Speicher eintragen** kommen der Netzanschluss, eine PV-Anlage (kWp; leer zählen die Solarmodule im Grundriss) und ein Speicher (kWh, kW) dazu, jeweils mit dem Automaten, an dem sie hängen. Wählst du für jedes einen Leistungsmesser aus dem Smart Home, zeigt das Schaltbild die echten Werte: wohin der Solarstrom geht, ob der Speicher lädt oder entlädt und ob das Haus Strom bezieht oder einspeist. Als Leistungsmesser zählen in Home Assistant Leistungssensoren, deren Name Netz, Solar, PV, Wechselrichter oder Speicher nennt, in Homey Solaranlagen, Speicher und Zähler-Leseköpfe. Vorzeichen: Netz positiv bei Bezug, Solar positiv bei Erzeugung, Speicher positiv beim Entladen; zählt ein Gerät andersherum, setze den Haken „Das Messgerät zählt andersherum“. Ohne Messgeräte simuliert das Schaltbild einen klaren Tag am Standort des Hauses und einen üblichen Haushalt und sagt das auch; die Uhrzeit lässt sich verschieben oder der Tag abspielen.

**Unterlagen für die Elektrofachkraft** ergeben sich aus dem Eingetragenen, ohne etwas doppelt einzugeben: die Kabelliste und die Stückliste. Sie werden mit der Beschriftung und dem Schaltbild gedruckt.

Antworten mehrere Geräte hinter einer Sicherung auf einmal nicht, obwohl Homey oder Home Assistant selbst erreichbar ist, sagt es die Statuszeile in einer Zeile: „LS-Schalter F6 im Verteiler Flur hat vielleicht ausgelöst: 4 Geräte antworten nicht in …“. Ist alles hinter einem FI still, nennt sie den FI. Ein einzelnes stilles Gerät wird nie einer Sicherung zugeschrieben.

**Wen anrufen** nennt die Ansprechpartner dieses Hauses in einer Rolle: den Störungsdienst des Netzbetreibers, den Elektriker, die Hausverwaltung, den Hausmeister und andere. Ein Kontakt wird einmal auf diesem Gerät gespeichert und von jedem Haus genutzt, eine geänderte Nummer erreicht also jedes Haus, das ihn nennt; jedes Haus behält eine Kopie von Name und Nummer, damit der Aufkleber sie auf jedem Handy zeigt, das das Haus hat. Nach dem Scan am Kasten steht **Wen anrufen** ganz oben, jede Nummer ist mit einem Tipp gewählt.

Fotos vom Kasten und Prüfprotokolle (E-Check) gehören ins Hausgedächtnis am Kasten.

## 5. Den Kasten prüfen lassen

**Werkbank → Prüfungen** sieht die Kästen nach den Grundregeln der DIN VDE 0100 durch: Leitung zur Absicherung je Verlegeart, Leitungslänge für die rechtzeitige Abschaltung, Spannungsfall, Last je Stromkreis, Selektivität, FI-Pflicht für Steckdosen, Licht, Außenbereich und Bad, FI-Typ (kein Typ AC; Wallbox mit Typ B oder Typ A mit 6-mA-Gleichfehlerstromerkennung und eigenem FI), Schieflast, die Last des Hauses gegen den Netzanschluss und Empfehlungen für Brandschutzschalter und Überspannungsschutz. Sie zählt Fehler, Warnungen und Hinweise; das Kennzeichen an jedem Befund öffnet das Teil im Kasten. **Was wird wie geprüft** erklärt jede Regel.

Dafür braucht es ein paar Angaben mehr: beim ersten Verteiler den **Netzanschluss** (Hauptsicherung, z. B. 3 × 35 A), bei jedem Stromkreis den **Verbraucher** (Steckdosen, Licht, Herd, Wallbox …), ob er **nach draußen führt**, und beim Kabel die **Verlegeart** (in gedämmter Wand, im Rohr, in der Wand, frei in Luft). Fehlt die Verlegeart, wird „in der Wand“ angenommen und gesagt.

Die Prüfungen sind vereinfacht und ersetzen nie Planung, Messung und Prüfung durch eine Elektrofachkraft.
