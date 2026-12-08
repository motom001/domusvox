# Leitlinien

Diese Regeln gelten ab dem ersten Commit. Sie sind aus den Personas abgeleitet und werden, wo möglich, automatisch in der CI geprüft. Werte mit *(Annahme)* sind Startwerte, die wir mit echten Tests nachschärfen.

## Usability

Ziel: Niemand braucht ein Handbuch. Das Handbuch gibt es trotzdem, als Nebenprodukt, immer aktuell.

| Regel | Abgeleitet aus | Prüfung |
| --- | --- | --- |
| Der Zustand des Hauses ist in 3 Sekunden erfassbar: eine Statuszeile, eine Botschaft | Mara | Test mit Personen ohne Vorwissen *(Annahme)* |
| Keine Fachbegriffe in der Oberfläche („Verbinden“ statt „Integration“) | Mara, Renate | Glossar und Review beim Blickwinkel Qualität |
| Tippflächen mindestens 44 px auf Touchbildschirmen (36 px mit Maus, wie Ablago), Kontrast nach WCAG 2.2 AA *(Annahme)* | Renate | automatischer Accessibility-Check in der CI |
| Ein Schritt pro Bildschirm, Fortschritt sichtbar, jeder Schritt umkehrbar und unterbrechbar | Renate | Review bei jedem Onboarding-Feature |
| Jede automatische Annahme wird gezeigt und lässt sich korrigieren | Renate, Ben | Review |
| Rollen begrenzen, was sichtbar und bedienbar ist | Lio, Greta | Tests je Rolle |
| Jedes neue Feature nennt Persona und Anwendungsfall | alle | Pflichtfeld in der Issue- und PR-Vorlage |
| Handbuch-Screenshots entstehen automatisch aus dem Demo-Haus, auf Englisch und Deutsch | Pia, Projektvorgabe | Playwright-Lauf bei jedem Release |

### Seiten, Formulare und Tabellen

Regeln für jede Seite der Werkbank und von Zuhause, aus einem Usability-Durchgang durch die Werkbank-Formulare (Thomas, Dezember 2026). Die gemeinsamen Bausteine tragen sie: die Formular-Klassen in `packages/wall/src/styles.css` (`form-grid`, `form-field`, `form-hint`, `form-choice`, `form-short`) und `packages/wall/src/components/SortableTable.tsx`.

| Regel | Abgeleitet aus | Prüfung |
| --- | --- | --- |
| **Platz nutzen.** Eine Seite füllt die Breite neben der Navigation. Wo eine Liste und das daraus Gewählte zusammengehören, gibt es drei Spalten: Navigation, die Liste (z. B. die Sicherungskästen und ihre Teile), rechts das Gewählte mit seiner Bearbeitung. Schmaler kommt das Gewählte direkt unter die Liste. Solange Platz ist, scrollt nichts seitwärts | Ben, Mara | Browser-Test `e2e/layout.spec.ts` (seitliches Scrollen), Screenshots im PR |
| **Die Reaktion steht bei der Aktion.** Was ein Tipp ändert oder öffnet, erscheint dort, wo der Finger ist: neben dem angetippten Teil, unter dem Knopf, nie weit unten auf der Seite. Auf einem schmalen Bildschirm scrollt die Seite die Antwort ins Bild | Mara, Renate | Review; E2E-Test für die Seitenspalte des Sicherungskastens |
| **Kästchen und Punkt stehen direkt vor ihrem Text.** Checkboxen und Radio-Buttons werden nie gestreckt oder von ihrer Beschriftung weggerückt; jede Option ist eine Zeile `[ ] Text` | Renate | Browser-Test `e2e/layout.spec.ts` (schlägt fehl, wenn der Text mehr als 20 px entfernt oder ein Kästchen breiter als 32 px ist) |
| **Umschalter sagen, was an ist.** Ein Umschalter oder eine Auswahl zeigt den Zustand in Worten oder mit Markierung, nicht nur über Farbe; der gewählte Eintrag einer Liste sieht aus wie die aktuelle Seite (Rahmen und Seitenstrich) | Renate | Review, Accessibility-Check |
| **Das passende Element, platzsparend angeordnet.** Kurze Werte (Zahlen, Kürzel) bekommen kurze Felder nebeneinander in einem `form-grid`; lange Texte die volle Breite; bis zu fünf Möglichkeiten als Radio-Buttons, mehr als Auswahlliste; jede Beschriftung einmal, nie doppelt für dasselbe Feld | Ben | Review, Layout-Test |
| **Hinweise gehören zu ihrem Feld.** Ein Hinweis steht direkt unter seinem Feld in kleiner grauer Schrift (`form-hint`) und ist mit `aria-describedby` verbunden, nicht als Kasten irgendwo daneben | Mara | Review |
| **Nur Sinnvolles anbieten.** Felder, die für die gewählte Art nichts bedeuten, sind ausgeblendet; Listen bieten nur gültige Möglichkeiten an, und ein kurzer Hinweis sagt warum (z. B. N-Klemmen nur hinter einem FI) | Ben, Mara | Review, Unit-Tests der Regeln |
| **Beziehungen gehen in beide Richtungen.** Wo A an B hängt, lässt sich das bei A („hängt an“) und bei B („was hängt daran?“) eintragen | Ben | Review |
| **Jede Tabelle ist sortierbar.** Ein Klick auf einen Spaltenkopf sortiert, ein zweiter dreht die Richtung; der Pfeil zeigt die Richtung, `aria-sort` sagt sie dem Screenreader. Tabellen ab 10 Zeilen bekommen ein Filterfeld darüber | Ben, Renate | gemeinsame Komponente `SortableTable.tsx`, Review |
| **Ruhige Optik wie in Ablago.** Wenige Farben, feine Linien, ein Akzent für die Hauptaktion und den aktuellen Ort | alle | Review gegen motom001/dms |

## Barrierefreiheit

Wenn das Haus Menschensprache spricht, muss es jeden Menschen erreichen, auch wer nicht sehen, nicht hören oder nicht fein greifen kann. Barrierefreiheit ist deshalb ein eigener Blickwinkel neben Qualität, Sicherheit, Entwicklung und Architekt. Die Fokus-Personas dafür sind Jonas (blind) und Selin (gehörlos).

- **Maßstab:** WCAG 2.2 Stufe AA als Mindestmaß, orientiert an EN 301 549 und BITV 2.0 *(Annahme)*.
- **Zwei-Kanal-Prinzip:** Jede Meldung ist sichtbar und hörbar, wichtige Meldungen zusätzlich spürbar (Vibration) oder als Lichtsignal im Haus. Nie nur Farbe, nie nur Ton.
- **Screenreader:** Alle Bedienelemente sind beschriftet. Grundriss und 3D-Ansicht haben immer eine gleichwertige Listenansicht. Getestet wird mit VoiceOver, TalkBack und NVDA.
- **Sprachausgabe:** Der Status wird lokal auf dem Tablet vorgelesen, ohne Cloud; Lautstärke und Tempo sind einstellbar.
- **Motorik:** keine Pflicht-Gesten, keine Zeitlimits, vollständige Bedienung per Tastatur und Schaltersteuerung.
- **Kognition und Sprache:** Einfache Sprache als umschaltbare Variante, Symbole immer mit Text. Blinkende Warnungen höchstens dreimal pro Sekunde (Schutz bei Epilepsie), reduzierte Bewegung des Systems wird respektiert.
- **Prüfung:** automatischer Accessibility-Check (z. B. axe-core) bei jedem Pull Request, Screenreader-Durchlauf vor jedem Release, Handbuch-Screenshots mit Alternativtext, Tests mit betroffenen Menschen aus der Community *(Annahme)*.

## Baustandards (Blickwinkel Architekt)

Wer Häuser plant und baut, hat für all das schon eine Sprache, Programme und Standards. DomusVox baut nicht nach, was es gibt, sondern übernimmt es und übersetzt. Der Blickwinkel Architekt schaut auf DomusVox wie ein externer Architekt, der von einer Privatperson oder einem kleinen Unternehmen einen Auftrag bekommt, mit den Anforderungen an einen Neubau oder Umbau beginnt und einen fertigen Plan aus seinem Standardprogramm liefert. Die Fokus-Persona ist Arne, der Architekt (D56).

- **Standards vor Eigenem:** Bevor wir etwas modellieren, speichern oder austauschen, prüfen wir, ob ein Standard es abdeckt: IFC und IFCX (buildingSMART) für das Gebäudemodell, bSDD für Begriffe und Eigenschaften, IDS für das, was eine Übergabe enthalten muss, BCF für Hinweise an einem Bauteil, DIN 277 und Wohnflächenverordnung (WoFlV) für Flächen, CityGML/LoD2 und ALKIS für das Gebäude aus amtlichen Daten. Wo wir abweichen, steht im Entscheidungslog, warum.
- **„Gibt es schon“:** Der Blickwinkel sagt es offen, auch spät: „Ihr baut etwas nach, was es schon lange gibt“, mit Link darauf. Dann entscheiden wir, ob wir es übernehmen, einbinden oder wirklich Eigenes brauchen.
- **Amtliche Quellen vor Handeingabe:** Adresse, Flurstück, Umriss, Höhe, Baujahr und Ähnliches kommen aus amtlichen oder offenen Daten, wo es sie gibt (Kataster, LoD2, OpenStreetMap, Energieausweis), und behalten Quelle und Lizenz.
- **Import und Export ohne Verlust:** Ein Plan aus einem Architektenprogramm kommt herein und geht wieder hinaus. Was DomusVox nicht übernimmt, wird aufgelistet, nie stillschweigend verworfen; Bauteil-IDs bleiben auf dem Rückweg gleich.
- **Fachsprache rein, Menschensprache raus:** Fachbegriffe erreichen die App nie. Jeder Begriff hat ein einfaches Wort im [Glossar](../guides/glossary.md); ein Handbuch für Architekten erklärt beide Richtungen, damit sich Architekten in ihren Begriffen wiederfinden und sehen, wie sie zu „Häuser sprechen Menschensprache“ passen.
- **Prüfung:** ein Review durch den Blickwinkel Architekt bei jeder Änderung an Hausmodell, Import oder Export; Rundreise-Tests mit Beispieldateien aus gängigen CAD-Programmen *(Annahme)*; später Rückmeldung von praktizierenden Architekten aus der Community.

## Datenschutz und Sicherheit

Niemals personenbezogene Daten im Projekt. Das gilt für Code, Issues, Screenshots und Beispiele.

- **Hausdaten bleiben lokal:** Adresse, Grundriss, Scans, Geräte-IDs und Tokens liegen in einer Hauskonfiguration, die per `.gitignore` nie ins Repo gelangt. Beispiele nutzen nur das fiktive Demo-Haus.
- **Automatische Schutzmaßnahmen:** GitHub Secret-Scanning mit Push-Protection, zusätzlich ein Secret- und PII-Scan (z. B. gitleaks) als Pflicht-Check vor jedem Merge; geschützter `main`-Branch mit Review-Pflicht.
- **Kein Cloud-Zwang, kein Tracking:** Alles läuft im Heimnetz. Es gibt keine Konten bei uns und keine Telemetrie.
- **Transparenz nach außen:** Jedes Paket erklärt vor der Installation, welche Daten es an wen sendet (der Wetterdienst etwa den Ort). Im Onboarding sagt der Assistent offen, dass eine Adressabfrage dem Kartendienst die Adresse verrät; Offline-Import ist immer möglich.
- **Gastmodus ohne Privates:** Verläufe, Anwesenheit und Kameras sind für Gäste nicht sichtbar; Gastzugänge laufen automatisch ab.
- **Zugänge und Schlüssel:** Jeder Zugang hat die kleinste nötige Rolle. API-Schlüssel sind benannt, eng begrenzt, widerrufbar und liegen verschlüsselt im lokalen Geheimnisspeicher, nie in der Hauskonfiguration oder im Repo. Verwalter-Aktionen am Flur-Tablet nur mit PIN.
- **Gemeinsam genutzte Flächen** werden ohne Namen von Nachbarn gespeichert.
- **Auszug und Vermietung:** Bei der Übergabe wird die Haushaltsebene (Verläufe, Rollen, Geräte, Notizen) gelöscht; weiter gehen nur Gebäude- und Wohnungsmodell als Datei. Vermieter sehen keine Daten der Mieter, außer diese geben sie ausdrücklich und widerrufbar frei. Es gibt keine gemeinsame Datenbank zwischen Haushalten.
- **Sicherheits-Review:** Der Blickwinkel Sicherheit prüft Features primär rückblickend, damit die Entwicklung schnell bleibt, und steht als Sparringspartner zur Verfügung.

## Sprache

- Projektname, Code, Commits, Issues, Handbuch und Diskussionen sind auf **Englisch**.
- **Deutsch** ist die erste weitere Sprache der Oberfläche und muss bei jedem Release vollständig sein; ein CI-Check meldet fehlende Übersetzungen.
- Kein Oberflächentext ist hart codiert; alle Texte liegen in Übersetzungsdateien, damit die Community weitere Sprachen beitragen kann.
- Die interne Abstimmung läuft auf Deutsch; diese Konzeptdokumente liegen auf Englisch unter `docs/concept/`, mit der deutschen Fassung als `*.de.md` daneben.
