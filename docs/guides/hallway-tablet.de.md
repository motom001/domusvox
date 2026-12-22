# Flur-Tablet einrichten

Der Flurblick ist eine Web-App. Jedes aktuelle Tablet mit Browser kann ihn zeigen; wir testen auf einem 10- bis 11-Zoll-Android-Tablet im Querformat (zum Beispiel einem Samsung Galaxy Tab A11+). Du brauchst kein Konto und keinen App-Store.

## 1. Flurblick öffnen

- **Ausprobieren:** Öffne die [Online-Demo](https://app.domusvox.de/) in Chrome auf dem Tablet. Sie zeigt das erfundene Musterhaus.
- **Dein eigenes Zuhause:** folgt mit dem Meilenstein „My home“. Dann öffnest du stattdessen die Adresse deines DomusVox zu Hause.

## 2. Als App installieren

1. Tippe in Chrome auf das Menü (drei Punkte) und wähle **Zum Startbildschirm hinzufügen**, dann **Installieren**.
2. Öffne DomusVox über den Startbildschirm. Es startet im Vollbild und im Querformat, ohne Adressleiste, im Wandmodus und zeigt das Zuhause **Auf einen Blick** (siehe unten). Unter **Mehr** sind der Grundriss mit allen Geräten und die Liste einen Tipp entfernt; dort sind die Ansichten an den Rand geklappt (ein Tipp auf den Anfasser holt sie zurück).
3. Solange die App offen ist, bleibt der Bildschirm an. Nach einer Minute ohne Berührung wird er ruhig: Uhrzeit, Datum, das Wetter draußen (wenn in der 3D-Ansicht eingeschaltet) und der Zustand des Zuhauses auf dunklem Grund, nachts gedimmt. Was Aufmerksamkeit braucht, bleibt sichtbar. Ein Tipp holt das Zuhause zurück und löst sonst nichts aus. Ausschalten wie gewohnt mit der Taste am Tablet.
4. **Meine Favoriten:** Der Stern (☆) neben einem Gerät, im Raum oder in der Liste, legt es als großen Knopf direkt unter die Statuszeile. Ein weiterer Tipp auf den Stern nimmt es wieder weg. Die Favoriten bleiben auf diesem Tablet, für jedes Zuhause eigene.
5. **Wäsche drinnen trocknen:** Tippe im Plan auf den Raum und auf **Hier trocknet Wäsche**. Einen Tag lang achtet DomusVox dann auf diesen Raum: Es bittet ums Lüften, wenn die Luftfeuchte 65 % erreicht, und ums Schließen des Fensters, wenn es bei offenem Fenster kälter als 16 °C wird. Ein weiterer Tipp beendet es früher.
6. **Türen in der Statuszeile:** Die Statuszeile und **Bevor du gehst** zählen nur Türen nach draußen: in einer Außenwand oder zu Garage, Wintergarten oder einem anderen unbeheizten Raum. Eine offene Schlafzimmer- oder Badtür zeigt der Plan weiter, sie hält dich aber nicht auf. Soll eine Tür im Haus trotzdem zählen (etwa die Tür zur Kellertreppe), hake bei ihrem Kontakt in der Werkbank unter **Smart Home** **Zählt bei „Bevor du gehst“** an.

## Auf einen Blick

Ein großer Plan des Geschosses in Leuchtlinien, daneben in ganzen Sätzen, was gerade wichtig ist.

- **Licht, Luft, Wärme** ändert, was der Plan zeigt. Gelb ist Licht und Grau ist aus, Blau ist kalte Luft, Orange ist Wärme. Ein offenes Fenster oder eine offene Außentür ist in allen dreien rot, mit dem Wort „offen“.
- **Licht:** Tippe einen Raum an, um sein Licht zu schalten. Ein Raum mit mehreren Lampen hat eine Taste, die ihn groß öffnet; dort lässt sich jede Lampe antippen.
- **Wärme:** Tippe die Temperatur eines Raums an und gib die neue ein, von 5 bis 28 °C.
- **Ich gehe** und **Gute Nacht** zeigen, was noch offen oder an ist, und schalten das Licht aus. Sie fragen, ob die Heizung auf 17 °C heruntergehen soll; ohne Antwort bleibt sie, wie sie ist. Danach holt **Wieder wie vorher** die Heizung zurück.
- Hinweise kommen von selbst: ein Fenster, das schon länger offen ist, ein feuchter Raum, eine Heizung, die bei offenem Fenster läuft.
- **2D / 3D** wechselt zwischen dem Plan und dem 3D-Bild des Zuhauses.

Soll ein Tablet mit einer anderen Ansicht öffnen, wähle sie in der Werkbank unter **Tablets**. DomusVox braucht dafür Kontakte an Fenstern und Türen, Feuchtesensoren und Thermostate; was es nicht sehen kann, nennt es nie geschlossen.

## 3. Zur Wandanzeige machen

Die Menünamen unten sind die von Samsung-Tablets; andere Hersteller nennen sie etwas anders.

| Was | Wo am Tablet (Android) |
| --- | --- |
| App im Vordergrund halten, damit niemand sie aus Versehen verlässt | Einstellungen → Sicherheit und Datenschutz → Weitere Sicherheitseinstellungen → **Fenster anheften**; dann die App-Übersicht öffnen und „Diese App anheften“ wählen |
| Helligkeit passend zum Raum | Einstellungen → Anzeige → **Adaptive Helligkeit** |
| Schonend laden, solange es an der Wand hängt | Einstellungen → Akku → **Akkuschutz** (lädt bis 80 bis 85 %) |
| Größere Schrift, dunkel oder hoher Kontrast | im Menü „Darstellung“ oben rechts, ohne Systemeinstellungen |
| Anderer Stil für den Grundriss (Comic, Blaupause, Pastell) | im Menü „Darstellung“ oben rechts; die 3D-Ansicht nutzt denselben |
| Dach, Sonne oder Luft im 3D-Bild zeigen | im Menü „Ebenen“ oben rechts; startet das Tablet in 3D, füllt das Bild den Bildschirm, die Beschreibung in Worten steht eingeklappt darunter |

!!! tip "Eigene Kiosk-Apps"
    Ein Kiosk-Browser wie *Fully Kiosk Browser* kann den Bildschirm außerdem einschalten, wenn jemand vorbeigeht (Bewegungserkennung mit der Kamera), und die Seite nach einem Stromausfall neu starten. DomusVox läuft darin ohne Änderungen. Öffne es dort einmal mit `?wall` am Ende der Adresse: Dann zeigt es den Wandmodus wie als installierte App (das Haus füllt den Bildschirm, das Kleingedruckte steht im Menü „Darstellung“) und merkt sich das; `?wall=0` schaltet ihn wieder aus.

## Datenschutz

Das Tablet speichert nur seine Anzeige-Einstellungen (Sprache, Schriftgröße, Kontrast, Stil). Die Demo nutzt keine echten Daten. Mit deinem eigenen Zuhause läuft DomusVox in deinem Heimnetz; nichts geht ins Internet.
