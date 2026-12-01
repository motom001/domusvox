# Flur-Tablet einrichten

Der Flurblick ist eine Web-App. Jedes aktuelle Tablet mit Browser kann ihn zeigen; wir testen auf einem 10- bis 11-Zoll-Android-Tablet im Querformat (zum Beispiel einem Samsung Galaxy Tab A11+). Du brauchst kein Konto und keinen App-Store.

## 1. Flurblick öffnen

- **Ausprobieren:** Öffne die [Online-Demo](https://motom001.github.io/domusvox/demo/) in Chrome auf dem Tablet. Sie zeigt das erfundene Musterhaus.
- **Dein eigenes Zuhause:** folgt mit dem Meilenstein „My home“. Dann öffnest du stattdessen die Adresse deines DomusVox zu Hause.

## 2. Als App installieren

1. Tippe in Chrome auf das Menü (drei Punkte) und wähle **Zum Startbildschirm hinzufügen**, dann **Installieren**.
2. Öffne DomusVox über den Startbildschirm. Es startet im Vollbild und im Querformat, ohne Adressleiste, im Wandmodus: Das Haus füllt den Bildschirm, die Ansichten sind an den Rand geklappt (ein Tipp auf den Anfasser holt sie zurück).
3. Solange die App offen ist, bleibt der Bildschirm an. Ausschalten wie gewohnt mit der Taste am Tablet.

## 3. Zur Wandanzeige machen

Die Menünamen unten sind die von Samsung-Tablets; andere Hersteller nennen sie etwas anders.

| Was | Wo am Tablet (Android) |
| --- | --- |
| App im Vordergrund halten, damit niemand sie aus Versehen verlässt | Einstellungen → Sicherheit und Datenschutz → Weitere Sicherheitseinstellungen → **Fenster anheften**; dann die App-Übersicht öffnen und „Diese App anheften“ wählen |
| Helligkeit passend zum Raum | Einstellungen → Anzeige → **Adaptive Helligkeit** |
| Schonend laden, solange es an der Wand hängt | Einstellungen → Akku → **Akkuschutz** (lädt bis 80 bis 85 %) |
| Größere Schrift oder hoher Kontrast | im Menü „Darstellung“ oben rechts, ohne Systemeinstellungen |

!!! tip "Eigene Kiosk-Apps"
    Ein Kiosk-Browser wie *Fully Kiosk Browser* kann den Bildschirm außerdem einschalten, wenn jemand vorbeigeht (Bewegungserkennung mit der Kamera), und die Seite nach einem Stromausfall neu starten. DomusVox läuft darin ohne Änderungen. Öffne es dort einmal mit `?wall` am Ende der Adresse: Dann zeigt es den Wandmodus wie als installierte App (das Haus füllt den Bildschirm, das Kleingedruckte steht im Menü „Darstellung“) und merkt sich das; `?wall=0` schaltet ihn wieder aus.

## Datenschutz

Das Tablet speichert nur seine Anzeige-Einstellungen (Sprache, Schriftgröße, Kontrast). Die Demo nutzt keine echten Daten. Mit deinem eigenen Zuhause läuft DomusVox in deinem Heimnetz; nichts geht ins Internet.
