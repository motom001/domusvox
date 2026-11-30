# Funktionen

Welche Funktionen braucht es, damit die Anwendungsfälle aus [Personas und Anwendungsfälle](02-personas-use-cases.md) erfüllt sind? Jede Funktion nennt die Anwendungsfälle, die sie trägt, ob sie in den Kern oder in ein Paket gehört (siehe [Architektur](05-architecture.md)) und in welchem Release sie kommt.

**Regel:** Jeder Anwendungsfall hat mindestens eine Funktion, und wir bauen keine Funktion ohne Anwendungsfall. Ein neues Feature beginnt deshalb mit einer Zeile in dieser Tabelle.

**Release:** 0.1 bringt alle Anwendungsfälle mit Priorität P1, 0.2 die mit P2, „später“ die mit P3. Die Spalte ist eine Reihenfolge, keine Versions-Roadmap: Versionen zählen automatisch hoch, geplant wird in zielbasierten Meilensteinen (siehe [Betriebsmodell und Roadmap](08-operations-roadmap.md#meilensteine), D39).

## Datengrundlage

| ID | Funktion | Anwendungsfälle | Kern oder Paket | Release |
| --- | --- | --- | --- | --- |
| F1 | Hausmodell mit den Ebenen Gebäude, Wohnung und Haushalt; Räume, Fenster, Türen, Geräteplätze | B2, R1, V1, V2, E3 | Kern | 0.1 (Ebenen später) |
| F2 | Einrichtungsassistent: Schritt für Schritt, unterbrechbar, jeder Schritt umkehrbar, mit Screenreader bedienbar | R1, Z6, B2 | Kern | 0.1 |
| F3 | Gebäude aus öffentlichen Daten: Adresse, Umriss, Ausrichtung, Flurstück | R1, B2 | Paket je Datenquelle oder Land | 0.2 |
| F4 | Einfacher Grundriss: Bild hochladen, Räume als Rechtecke oder per Name und Größe anlegen | B2, Z6 | Kern | 0.1 |
| F5 | Import aus Scan- und Planungs-Apps: RoomPlan, USDZ, glTF, OBJ, DXF, Sweet Home 3D | R2, B7, B8, U3 | Paket je Format | 0.2 (B8, U3 später) |
| F6 | Bauteile und Gutachten: Wandaufbau, Dämmung, Fenster; Thermografie und Gutachten im Modell verorten | E3, E4 | Felder im Kern, Import als Paket | später |
| F7 | Modellversionen und Hauschronik: Umbau als neue Fassung, vorher und nachher vergleichbar | U3, U4, B11 | Kern | später |
| F8 | Übergabe: Gebäude und Wohnung als Datei exportieren, Haushaltsebene löschen | V1, V2 | Kern | später |

## Integrationen

| ID | Funktion | Anwendungsfälle | Kern oder Paket | Release |
| --- | --- | --- | --- | --- |
| F9 | Anbindung an Smart-Home-Systeme: Zustände lesen, schalten, Szenen auslösen | B1, A1, A2, A3 | Schnittstelle im Kern, je System ein Paket | My home: Homey, dann Home Assistant; MQTT nach Prüfung, Matter später (D43) |
| F10 | Geräte im Raum: Zuordnung mit Vorschlägen, neue Geräte erkennen, verschwundene melden | B3, U1, U2 | Kern | 0.1 (U2 in 0.2) |
| F11 | Hinweise, die zum Handeln auffordern: Regen und Fenster offen, Wäsche fertig, Lüften, fällige Frist | A4, A7, E2 | Kern; Wetter und Raumklima als Pakete | 0.2 |
| F12 | Signale auf mehreren Kanälen: Bildschirm, Ton, Lichtsignal im Haus, Vibration am Handy | Z4, A4 | Kern; Licht und Handy über das Plattform-Paket | 0.2 |
| F13 | Verbrauch und Energie: Strom, Wärme, Wasser und PV je Tag, Raum oder Wohnung | A5, E1, V3 | Paket | 0.2 (V3 später) |
| F14 | Ablago-Anbindung: Mappen, Fristen und Dokumente, nur lesend | A7, R4, B10, B11, G3 | Paket | 0.2 |
| F15 | Sprachassistenten: Matter-Paket mit virtuellen Sensoren, Siri-Kurzbefehle | A6, Z3 | Paket | 0.2 |
| F16 | Zugänge und Rollen: Geräte per QR-Code koppeln, Rollen, Gastzugang, API-Schlüssel | B9, L1, G1, G2, G3, V3 | Kern | 0.1 (Rollen, Kopplung), 0.2 (Gast) |

## Präsentation

| ID | Funktion | Anwendungsfälle | Kern oder Paket | Release |
| --- | --- | --- | --- | --- |
| F17 | Flurblick: Statuszeile und 2D-Grundriss mit Live-Zuständen, Schalten per Tipp, Szenen | A1, A2, A3 | Kern | 0.1 |
| F18 | Barrierefreie Ansicht: gleichwertige Liste, Screenreader, große Schrift und hoher Kontrast, Tastatur und Schalter | Z1, Z2, R3 | Kern | 0.1 |
| F19 | Einfache Sprache als umschaltbare Textvariante | Z5 | Kern | 0.2 |
| F20 | Sprachausgabe des Status, lokal auf dem Tablet | Z3 | Kern | 0.2 |
| F21 | Gerätesteckbrief: Gerät antippen, Zustand, Verlauf und Dokumente sehen | R4, G3 | Kern; Dokumente über F14 | 0.2 |
| F22 | Kiosk-Modus: Vollbild, Bildschirm aus bei Abwesenheit | B4 | Kern | 0.2 |
| F23 | 3D-Ansicht | B6 | Paket | frühe Vorschauseite 0.4, volle Ansicht später |
| F24 | Mehrsprachigkeit: Englisch und Deutsch vollständig, weitere Sprachen aus der Community | alle | Kern | 0.1 |

## Betrieb

| ID | Funktion | Anwendungsfälle | Kern oder Paket | Release |
| --- | --- | --- | --- | --- |
| F25 | Demo-Haus und Start mit einem Befehl | C1 | Repo | 0.1 |
| F26 | Prüfungen in der CI: Tests, Lint, Secret- und PII-Scan, Accessibility- und Übersetzungs-Check | C2, Z1 | Repo (GitHub Actions) | 0.1 |
| F27 | Doku-Website mit automatischen Screenshots auf Englisch und Deutsch | C3 | Repo (GitHub Actions, GitHub Pages) | 0.2 |
| F28 | Updates ohne Konfigurationsverlust: Sicherung und Migration | B5 | Kern | 0.2 |

## Abdeckung

Alle 46 Anwendungsfälle sind mindestens einer Funktion zugeordnet. **Release 0.1** umfasst elf Funktionen: F1, F2, F4, F9, F10, F16, F17, F18, F24, F25 und F26. Damit sind alle P1-Anwendungsfälle erfüllt: A1, A2, R1, R3, B1, B2, B3, B9, C1, C2, U1, Z1 und Z2.

Jede Funktion hat ein GitHub-Label (`feature:F17` usw.), damit Issues und Pull Requests auf sie verweisen (D38).
