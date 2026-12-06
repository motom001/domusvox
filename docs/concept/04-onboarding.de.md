# Onboarding und Benutzerführung

Der Einstieg entscheidet, ob Renate und Ben das Produkt annehmen. Ein Assistent führt vom Außen nach Innen, füllt alles vor, was öffentlich verfügbar ist, und bringt den Nutzer so früh wie möglich zu einem laufenden Tablet. Alles Weitere ist Verfeinerung, keine Pflicht.

## Ablauf

![Onboarding: sechs Schritte Schnellstart bis zum laufenden Flur-Tablet, danach freiwillige Vertiefung](../assets/diagrams/onboarding-flow-de.svg)

Jeder Schritt hat einen Vorschlag, den man mit einem Tipp bestätigt („Ist das dein Haus?“), und lässt sich überspringen, unterbrechen und zurücknehmen. Schritt 5 erkennt Smart-Home-Systeme im Heimnetz und schlägt die passenden Pakete vor.

| Schritt | Für wen | Was der Assistent vorschlägt | Was der Nutzer tut |
| --- | --- | --- | --- |
| 1 Adresse | Ben, Renate | Adressvervollständigung | Adresse bestätigen |
| 2 Haus finden | Ben, Renate | Gebäude auf Luftbild/Karte, Umriss, Dach, Ausrichtung | „Ja, das ist mein Haus“ tippen |
| 3 Eigener Bereich | Ben, Renate | Geschosse aus Höhe geschätzt | Wohnung/Geschoss wählen, Flächen als privat oder gemeinsam genutzt markieren |
| 4 Räume | Ben, Renate | Raumliste aus Smart-Home-Bereichen | scannen, Scan aus Polycam & Co. importieren, nachzeichnen oder Rechtecke ziehen |
| 5 Smart Home | Ben | Erkannte Systeme, Geräte mit Raumzuordnung | Zuordnung prüfen, Rollen für Kind und Gast festlegen |
| 6 Tablet | Ben, dann Mara | QR-Code zum Koppeln des Tablets | Tablet aufhängen, fertig |

Gemeinsam genutzte Flächen werden ohne Namen von Nachbarn gespeichert, nur als „geteilt“.

## Benutzerführung für Renate

- Ein Schritt pro Bildschirm, Fortschritt sichtbar („Schritt 3 von 6“).
- Jederzeit „Zurück“ und „Später weitermachen“; der Stand bleibt gespeichert.
- Keine Fachbegriffe: „Dein Haus“ statt „Gebäudemodell“, „Verbinden“ statt „Integration“.
- Jede automatische Annahme wird gezeigt und lässt sich korrigieren.
- Erfolgserlebnis nach jedem Schritt, etwa das eigene Haus auf der Karte.

## Onboarding und Drei-Sekunden-Check

**Das Onboarding ist der Weg, der Flur-Check bleibt das Produkt.** Die [Marktanalyse](06-market-analysis.md) rät davon ab, einen weiteren 3D-Editor zu bauen; der Wunsch nach Adresse, Grundstück, Scan und Ausstattung zielt aber auf ein reiches Modell. Beides passt, wenn das Modell den Check speist, statt ihn zu verzögern.

1. **Erst Nutzen, dann Schönheit.** Nach Schritt 6 hängt ein funktionierendes Tablet im Flur, auch wenn der Grundriss nur aus Rechtecken besteht.
2. **Automatisch statt zeichnen.** Öffentliche Daten und der iPhone-Scan machen die Arbeit. Ein freier 3D-Editor ist kein Ziel; manuelles Zeichnen ist nur der Notausgang.
3. **Jede Verfeinerung zahlt auf den Check ein.** Die Ausrichtung erklärt, welche Fenster Sonne bekommen; der Scan zeigt, wo genau das offene Fenster ist. Texturen und Möbel sind die letzte, optionale Stufe.

Datenquellen und Scan-Optionen stehen in der [Architektur](05-architecture.md), Datenschutzregeln fürs Onboarding in den [Leitlinien](07-guidelines.md).
