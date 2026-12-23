# DomusVox: Konzept

Ein quelloffener digitaler Zwilling des Zuhauses, angezeigt auf einem Tablet im Flur: Wer vorbeigeht, weiß in drei Sekunden, ob alles in Ordnung ist. Name des Projekts: **DomusVox**, lateinisch für „Haus“ und „Stimme“. Unterzeile: „Your home speaks with you“, auf Deutsch „Dein Zuhause spricht mit dir“. Diese Seite ist der Einstieg; die Details stehen in den Teilen 2 bis 9. *(Annahme)* markiert Gesetztes, das noch bestätigt werden soll.

## Zielbild

Im Flur hängt ein Tablet, das das Haus als lebendiges Modell zeigt. Im Vorbeigehen sieht man den Grundriss mit Licht, Fenstern, Türen und Temperatur, oben eine Statuszeile („Alles gut“ oder die eine Sache, die Aufmerksamkeit braucht) und Kontext fürs Rausgehen wie Wetter und Müllabfuhr. Mit einem Tipp schaltet man Licht oder Rollladen oder löst eine Szene wie „Haus verlassen“ aus.

Der Zwilling sitzt auf vorhandenen Smart-Home-Plattformen, läuft lokal im Heimnetz und richtet sich mit einem geführten Assistenten fast von selbst ein: aus der Adresse, öffentlichen Gebäudedaten und einem Handy-Scan.

### Zuhause zuerst, genauer bei Bedarf

Der Grundriss ist der Weg zum Flur-Tablet, nicht das Produkt. Er darf ungefähr beginnen und wird nur dort genauer, wo es jemandem hilft (D76). Ein Haus wächst durch drei Stufen; jede Stufe ist für sich fertig, und niemand muss zur nächsten weitergehen.

| Stufe | Für wen | Was stimmen muss | Was man davon hat |
| --- | --- | --- | --- |
| 1 Wiedererkennen | alle, vor allem Mara | die Räume, ihre Lage zueinander, Türen und Fenster | das Flur-Tablet mit Licht, Luft und Wärme |
| 2 Nachmessen | Renate, Ben | einzelne Räume auf wenige Zentimeter, mit Scan oder laserlog | Möbel stellen, Boden und Farbe berechnen |
| 3 Technik verstehen | Ben, Viktor | wo Leitungen, Stromkreise und Heizung liegen | Fehler finden, einen Umbau vorbereiten |

- **Dasselbe Haus bleibt.** Genauere Maße ersetzen ungefähre; Namen, Möbel und Geräte bleiben in ihren Räumen.
- **Nur messen, was eine Frage braucht.** Ob ein Schrank passt, klärt eine Wand, nicht das ganze Haus.
- **Mit dem besten Bekannten anfangen:** Adresse, vorhandener Plan oder Scan.
- **Sagen, wie genau etwas ist** (D59).
- **Stufe 3 bleibt aus dem Einstieg heraus.** Strom, Wasser und Heizung erscheinen, sobald jemand sie einschaltet (D65).

## Vision

> *Homes speak human. Everyone, everywhere, can read, understand and shape the place they live in.*
>
> Häuser sprechen Menschensprache. Jeder Mensch, überall, kann den Ort lesen, verstehen und gestalten, an dem er lebt.

Die Vision ist bewusst groß; die Mission darunter ist ihr greifbares Gegenstück.

## Mission

> *We build an open-source digital twin of the home that anyone can set up on their own and anyone can read in three seconds. We turn public data and phone scans into a living model, connect it to whatever smart-home platform is already there, and show it on a hallway tablet: local, private and accessible by design.*
>
> Wir bauen einen quelloffenen digitalen Zwilling des Zuhauses, den jeder selbst einrichten und jeder in drei Sekunden lesen kann. Wir machen aus öffentlichen Daten und Handy-Scans ein lebendiges Modell, verbinden es mit der Smart-Home-Plattform, die schon da ist, und zeigen es auf einem Tablet im Flur: lokal, privat und barrierearm von Grund auf.

**Missionen je Persona** (prüfbar, Grundlage für Release-Kriterien; Personas siehe [Personas und Anwendungsfälle](02-personas-use-cases.md))

| Persona | Mission (EN) | Mission (DE) | Woran wir es messen *(Annahme)* |
| --- | --- | --- | --- |
| Mara | *Know in three seconds whether you can leave the house.* | In drei Sekunden wissen, ob man das Haus verlassen kann. | Statuszeile in 3 s erfasst; kein englisches Wort in der deutschen Oberfläche |
| Renate | *Build your own twin, at your own pace, without help.* | Den eigenen Zwilling selbst bauen, im eigenen Tempo, ohne Hilfe. | Onboarding ohne Hilfe abschließbar; jeder Schritt umkehrbar und unterbrechbar |
| Ben | *From address to a running twin in under 30 minutes, on any platform.* | Von der Adresse zum laufenden Zwilling in unter 30 Minuten, auf jeder Plattform. | Einrichtungszeit im Test; mindestens zwei Plattformen als Paket |
| Lio und Greta | *See and control exactly what you are meant to, nothing more.* | Genau das sehen und bedienen, was für einen gedacht ist, nicht mehr. | Rollen für Kind und Gast; keine privaten Daten im Gastmodus |
| Jonas und Selin | *Hear it, see it or feel it: every message reaches you.* | Hören, sehen oder spüren: Jede Meldung erreicht dich. | WCAG 2.2 AA in der CI; Statuszeile per Screenreader in 3 s; jede Meldung auf mindestens zwei Kanälen |
| Pia | *Contribute safely within fifteen minutes.* | In fünfzehn Minuten sicher beitragen. | Demo-Haus mit einem Befehl; CI prüft Tests, Secrets und personenbezogene Daten |

## Alleinstellungsmerkmale

1. **Flur-Zwilling mit Drei-Sekunden-Check** statt eines weiteren 3D-Editors (Herleitung in der [Marktanalyse](06-market-analysis.md)).
2. **Hausgedächtnis:** Der Zwilling hält fest, was im Haus passiert und was man über das Haus wissen muss; Dokumente, Fristen und Umbauunterlagen kommen über das Schwesterprojekt [Ablago](https://ablago.app/) dazu, verknüpft mit dem Ort im Haus.
3. **Einrichten ohne Zeichnen:** Öffentliche Gebäudedaten und der Handy-Scan liefern das Modell ([Onboarding und Benutzerführung](04-onboarding.md)).
4. **Systemneutral:** Home Assistant, Homey und andere Plattformen sind gleichberechtigte Pakete ([Architektur](05-architecture.md)).
5. **Für alle bedienbar:** barrierefrei nach WCAG 2.2 AA, jede Meldung sichtbar und hörbar, mit Screenreader und Sprachausgabe nutzbar und vollständig auf Deutsch; geprüft an einer 68-Jährigen, einer IT-Laiin, einem blinden und einem gehörlosen Menschen ([Leitlinien](07-guidelines.md)).
6. **Privat per Design:** lokal, ohne Konto, ohne Tracking.

## Abgrenzung: was wir bewusst nicht bauen

Wir bauen die Darstellung und Bedienung des Hauses und den Weg dorthin. Was spezialisierte Werkzeuge besser können, binden wir an oder importieren es.

| Was wir nicht bauen | Wer das besser kann | Was wir stattdessen tun |
| --- | --- | --- |
| Eigene Geräteintegration (Zigbee, WLAN-Geräte, Herstellertreiber) und eigene Sprachsteuerung von Geräten | Home Assistant, Homey und andere Plattformen | Pakete für diese Plattformen |
| Eigene Automationen und Regel-Logik | die Smart-Home-Plattform | bestehende Szenen auslösen und anzeigen |
| 3D-Scanner mit Photogrammetrie | Polycam und ähnliche Scan-Apps, Apple RoomPlan | Scans importieren; RoomPlan über eine schlanke Begleit-App, falls nötig *(Annahme)* |
| Einrichtungsplaner mit Möbelkatalog | Sweet Home 3D und ähnliche Planungs-Apps | Einrichtung importieren, nur so detailliert wie sie der Orientierung hilft |
| CAD, Bauplanung, rechtsverbindliche Maße oder Wohnflächen | Architekturprogramme, Vermesser | Maße sind Näherungen und werden so gekennzeichnet |
| Dokumentenablage, Verträge, Fristen und Erinnerungen | Ablago (Schwesterprojekt) | Ablago-Mappen mit Geräten und Räumen verknüpfen, fällige Fristen anzeigen |
| Alarmanlage, Videoaufzeichnung, Zutrittskontrolle | zertifizierte Sicherheitssysteme | deren Zustand höchstens anzeigen |
| Cloud-Dienst, Benutzerkonten bei uns, Tracking (lokale Rollen und Gastzugänge gibt es, siehe [Architektur](05-architecture.md)) | niemand: das wollen wir nicht | alles läuft lokal beim Nutzer |
| Fernzugriff von unterwegs | VPN oder der Fernzugang der Plattform | darauf verweisen *(Annahme)* |
| Energie-Optimierung und Steuerung (Wallbox, Speicher) | Energiemanagement-Systeme | Verbrauch und Ertrag anzeigen |
| Normgerechte Bauphysik (Energieausweis, Wärmebrücken- und Tauwasserberechnung) und Luftströmungssimulation | Energieberater, Fachsoftware für Bauphysik und Strömung | Bauteile, Messwerte und Raumklima anzeigen, Auffälligkeiten im Raum verorten, Gutachten und Thermografie importieren |
| Facility-Management für viele Objekte (Hausverwaltung, Nebenkostenabrechnung) | Facility-Management-Software | ein Haushalt pro Installation; Vermieter geben das Gebäudemodell als Datei an den nächsten Haushalt weiter *(Annahme)* |

## Die Teile des Konzepts

Die Gliederung entspricht eins zu eins der Ordnerstruktur im Repo. Jeder Teil ist eine Markdown-Datei unter `docs/concept/` (Englisch, Deutsch als Datei `*.de.md` daneben). GitHub Actions baut daraus bei jedem Merge eine Website auf GitHub Pages, die Handbuch und Konzept zusammen zeigt (siehe [Betriebsmodell](08-operations-roadmap.md)).

| Teil | Inhalt | Datei im Repo |
| --- | --- | --- |
| [1 Überblick](01-overview.md) | diese Seite: Zielbild, Vision, Mission, Alleinstellung, Abgrenzung | `docs/concept/01-overview.md` |
| [2 Personas und Anwendungsfälle](02-personas-use-cases.md) | neun Personas mit Bildern, priorisierte Anwendungsfälle, Szenen | `docs/concept/02-personas-use-cases.md` |
| [3 Funktionen](03-features.md) | Funktionen je Anwendungsfall, Kern oder Paket, Release | `docs/concept/03-features.md` |
| [4 Onboarding und Benutzerführung](04-onboarding.md) | geführter Einstieg, Ablaufbild, Benutzerführung | `docs/concept/04-onboarding.md` |
| [5 Architektur](05-architecture.md) | drei Schichten, Kern und Pakete, Ebenen, Rollen, Datenquellen | `docs/concept/05-architecture.md` |
| [6 Marktanalyse](06-market-analysis.md) | Alternativen und Alleinstellungsmerkmale | `docs/concept/06-market-analysis.md` |
| [7 Leitlinien](07-guidelines.md) | Usability, Barrierefreiheit, Datenschutz und Sicherheit, Sprache | `docs/concept/07-guidelines.md` |
| [8 Betriebsmodell und Roadmap](08-operations-roadmap.md) | Rollen, GitHub-Abläufe, Dokumentation, Roadmap | `docs/concept/08-operations-roadmap.md` |
| [9 Entscheidungslog](09-decision-log.md) | alle Festlegungen mit Begründung | `docs/concept/09-decision-log.md` |

**Geplante Struktur des Repos** *(Vorschlag, D30 und D32)*

```text
domusvox/                        Repo motom001/domusvox
  apps/
    wall/                        DomusVox Wall: Flurblick auf dem Tablet
    setup/                       DomusVox Setup: Einrichtungsassistent
    scan/                        DomusVox Scan: Begleit-App für den Raumscan
  core/                          DomusVox Core: Hausmodell, Rollen, Schnittstelle
  sdk/                           DomusVox SDK: Grundlage für Pakete
  packages/
    domusvox-homeassistant/
    domusvox-homey/
    domusvox-ablago/
    domusvox-matter/
    domusvox-demo-house/
  docs/
    index.md                     Startseite der Website
    index.de.md                  deutsche Startseite
    concept/                     dieses Konzept, Teile 01 bis 09
      01-overview.md
      01-overview.de.md          deutsche Fassung daneben
      ...
    manual/                      Handbuch, Screenshots automatisch
    assets/
      personas/                  Illustrationen der Personas (SVG)
      scenes/                    Szenen zu Anwendungsfällen (SVG)
      diagrams/                  Ablauf- und Architekturbilder (SVG)
      screenshots/               aus dem Demo-Haus erzeugt
  mkdocs.yml                     Website-Konfiguration
```

## Offene Fragen

- [x] Projektname: DomusVox ist festgelegt (D32). TMview ohne Treffer, Domain folgt später, vorerst keine Markenanmeldung.
- [ ] Welche Smart-Home-Systeme laufen bei euch? Vorschlag: Home Assistant als erstes Paket, Homey als zweites.
- [ ] 2D-Grundriss zuerst, 3D später: passt das?
- [ ] Passt die Reihenfolge „erst laufendes Tablet, dann Verfeinerung“?
- [ ] Welches Tablet bzw. welche Bildschirmgröße ist geplant (hoch oder quer)?
- [x] Lizenz: Apache-2.0 (D18).
- [ ] In welchem Bundesland soll der erste LoD2-/Flurstücks-Adapter funktionieren? (Die Antwort bleibt intern, weil sie den Wohnort verrät.)
- [ ] Ist Android für den Raumscan wichtig, oder reicht zunächst iPhone plus manueller Weg?
- [ ] Abgrenzung: Fernzugriff richtig eingeordnet? (Mehrfamilienhaus, Auszug und Vermieter sind über das Ebenenmodell beantwortet, siehe [Architektur](05-architecture.md).)
- [ ] Barrierefreiheit: Reichen Jonas (blind) und Selin (gehörlos), oder soll noch eine Persona mit Motorik- oder kognitiver Einschränkung dazu? (Bisher über Renate und Einfache Sprache abgedeckt.)
