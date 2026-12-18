# Marktanalyse

Die Marktanalyse vergleicht bestehende Lösungen, darunter Diorama und NextFloor für Home Assistant, und leitet Alleinstellungsmerkmale ab, die im [Überblick](01-overview.md#alleinstellungsmerkmale) zusammengefasst sind.

Was aus der Analyse in dieses Konzept eingeflossen ist:

- Fokus auf den Flur-Check statt auf einen weiteren 3D-Editor (siehe [Onboarding und Benutzerführung](04-onboarding.md)).
- Scan- und Planungs-Apps werden angebunden, nicht nachgebaut (siehe [Abgrenzung im Überblick](01-overview.md#abgrenzung-was-wir-bewusst-nicht-bauen)).

## Vollständige Analyse

Stand der Recherche: 30.11.2026.

### Kurzfassung

Ein 3D-Haus in Home Assistant gibt es inzwischen mindestens vierzehnmal, fünf davon mit eingebautem Editor und alle erst seit Herbst 2026. Damit zu konkurrieren lohnt nicht. Frei ist dagegen ein Zwilling, der im Flur in drei Sekunden sagt, ob man gehen kann, das Wissen über das Haus speichert und für alle Mitbewohner ohne Einweisung funktioniert. Datenschutz und nachprüfbare Qualität bietet bisher niemand. Scannen und Planen übernehmen Apps wie Polycam, RoomPlan-Apps oder Sweet Home 3D; wir importieren deren Ergebnis und bauen beides nicht nach. Name des Projekts: **DomusVox** (D32); die früheren Namensideen stehen am Ende dieser Seite.

### Nachtrag vom 12.12.2026

Zwölf Tage nach der Analyse bewegt sich das Feld weiter schnell. An der Positionierung ändert sich nichts; einige Details lohnen sich zu übernehmen.

**Bekannte Projekte**

| Projekt | Seit der Analyse | Für uns interessant |
| --- | --- | --- |
| [NeonPlan 3D](https://github.com/Mastershort/neonplan3d/releases) | 3.x auf 4.2 | 3D-Ansicht in einem eigenen Fenster für einen zweiten Bildschirm; der Verlassen-Check zählt nur Türen und Fenster nach draußen; Sollwert-Sensoren zählen nicht mehr als Raumtemperatur; Saugroboter reinigen pro Raum; eigenes Forum mit Abstimmung über Ideen; bezahlte Erweiterungen lassen sich vorher ausprobieren |
| [NextFloor](https://github.com/therealMRBK/NextFloor/releases) | 0.16 auf 0.39 | Luftströme von Lüftern und Klimageräten in 3D, Schimmelrisiko als Heatmap, Doppeltippen und Halten pro Möbel, eigene glTF-Modelle, genaue Wandwinkel und Hilfslinien im Editor |
| [Diorama](https://github.com/CarlesRojas/ha-diorama/releases) | 1.8 auf 1.12 | Performance-Release mit gemessenen Zahlen auf gedrosselter CPU (Tippen neben eine Lampe von etwa 1 s auf 39 ms); „zweimal tippen“ pro Gerät; alle Etagen übereinander; Kacheln reagieren sofort und springen zurück, wenn das Gerät nicht antwortet |

**Neu im Blick**

| Projekt | Art | Was auffällt |
| --- | --- | --- |
| [Sweet Home](https://community.home-assistant.io/t/sweet-home-your-home-as-an-interactive-3d-dashboard-builds-itself-from-your-areas/1035402) | HACS-Karte, seit Nov. 2026 | Baut ohne Konfiguration ein Haus aus den Bereichen; Liste „braucht Aufmerksamkeit“ (nicht erreichbare Geräte, schwache Batterien, Updates); Online/Offline-Zeitleiste je Gerät; Zigbee-Netz über dem Haus; nur ansehen, mit PIN zum Freischalten |
| [Hauser](https://community.home-assistant.io/t/a-room-first-home-assistant-frontend-for-the-rest-of-the-household/1020977) | Selbst gehostete Oberfläche, seit Aug. 2026 | „Home Assistant für den, der es betreibt, Hauser für die, die darin wohnen“: Räume zuerst, Layouts für Wandtablet und Handy, Einrichtungsassistent aus den Bereichen. Am nächsten an unserem Persona-Ansatz, aber ohne Grundriss |
| [Glow Floorplan Card](https://community.home-assistant.io/t/glow-floorplan-card-a-2d-3d-floor-plan-lit-by-your-real-lamps-turn-zoom-real-sunlight/1037232) | HACS-Karte | 2D/3D-Plan, beleuchtet von den echten Lampen und dem Sonnenlicht; nicht im Detail geprüft |
| [Device Floorplan](https://community.home-assistant.io/t/device-floorplan-a-visual-floorplan-editor-and-live-dashboard-card-without-yaml-public-beta/1031497) | HACS-Karte, öffentliche Beta | Grundriss-Editor ohne YAML; nicht im Detail geprüft |
| [RoomSketcher](https://www.roomsketcher.com/news-category/product-updates/) | Planungswerkzeug (Web, Apps), kommerziell | KI-Umwandlung gescannter oder fotografierter Pläne in bearbeitbare Grundrisse, über 170 Elektrosymbole, Render-Stile per Texteingabe, Zeichnen im Browser. Ein Planungswerkzeug, keine Konkurrenz; siehe Planungs-Clients unten |

Was daraus folgt: Geräte, die ausfallen oder deren Batterie schwach wird, gehören in den Status, eine offene Innentür soll niemanden aufhalten, wichtige Geräte können vor dem Schalten nachfragen, und das Erkennen von Räumen auf einem Planfoto würde das Onboarding verkürzen. Diese Ideen stehen jetzt als Issues im Backlog.

### Nachtrag vom 18.12.2026: Homescape 0.6

[Homescape](https://github.com/muratozturkdev/homescape) ist in sechs Wochen von 0.1 auf [0.6.0](https://github.com/muratozturkdev/homescape/releases/tag/v0.6.0) (14.12.2026) gewachsen: acht Releases, rund 280 statt 24 Sterne ([simon42-Artikel](https://www.simon42.com/homescape-grundriss-import-home-assistant/), 17.12.2026). Es ist weiter eine Home-Assistant-App (Add-on) oder ein Ordner unter `/config/www`, GPL-3.0-or-later, kostenlos, und spricht nur mit Home Assistant. Der Plan liegt in Home Assistant, ist Teil der Sicherungen und hat einen Planverlauf.

**Grundriss-Import (Beta)** macht aus einem Bild (PNG, JPEG, WebP, AVIF, HEIC wo der Browser es kann), einer PDF-Seite oder einem SVG Räume, Wände, Türen und Fenster. Laut [Import-Anleitung](https://github.com/muratozturkdev/homescape/blob/main/docs/floor-plan-import.md) passiert alles im Browser; ein Server oder KI-Dienst wird nicht genannt. Die Schritte:

1. Auf ein Geschoss zuschneiden, gerade ausrichten, spiegeln; ein schräg aufgenommenes Foto wird über vier Eckpunkte entzerrt.
2. Maßstab über eine bekannte Länge setzen; eine zweite Länge in der anderen Richtung prüft ihn und gleicht Verzerrung aus.
3. Erkennen: „Plantypen vergleichen“ probiert mehrere Lesarten und lässt wählen; Optionen für Wände, Lücken, Möbel ignorieren und Wandfarbe. Handwerkzeuge für fehlende Wände, Türen, Fenster, Öffnungen und gedachte Grenzen. Korrekturen und Namen überstehen eine neue Erkennung.
4. Prüfen: eine Liste „Zu prüfen“, Räume benennen, typisieren, zusammenlegen oder ausschließen, Türen und Fenster automatisch setzen, Türen in einer 3D-Vorschau anpassen.
5. Erzeugen: alles wird zu normalen Räumen und Elementen; ein Rückgängig nimmt den ganzen Import zurück.

Mit Verbindung wird ein Raum seinem Home-Assistant-Bereich zugeordnet, wenn es eindeutig ist; in Home Assistant wird nichts geändert. Grenzen: Räume nur rechtwinklig, ein Geschoss pro Durchgang und nur auf ein leeres Geschoss, Treppen nur als gerader Lauf 1 × 3,2 m vorgeschlagen, Raumnamen und aufgedruckte Maße werden nicht gelesen, Sanitärobjekte nicht erkannt. Entwürfe bleiben im Browser, werden nicht abgeglichen und sind nicht in der Sicherung; der Autor des Artikels hat den Import selbst nicht getestet.

**Außerdem neu in 0.6:** Ein Klick auf eine nicht verbundene Lampe, Steckdose, Lüfter, Fernseher oder Rollladen schaltet sie nur auf dem Bildschirm, so kann man das Haus ausprobieren, bevor etwas verbunden ist; Meter oder Fuß; Türbreiten 0,6 bis 1,2 m; ein Wiederherstellungsbildschirm mit Neu laden, Planverlauf und Download aller Häuser; beschädigte Plandateien werden vor dem Import abgelehnt.

Was daraus folgt: An der Positionierung ändert sich nichts. Homescape bleibt ein lebendes Puppenhaus nur für Home Assistant, ohne Haus-Gedächtnis, Flur-Check oder andere Smart-Home-Systeme. Es kann jetzt aber, was unser Issue [#738](https://github.com/motom001/domusvox/issues/738) (Räume auf einem Grundriss-Foto erkennen) beschreibt, und zeigt einen brauchbaren Ablauf: alles auf dem Gerät, Maßstab mit zwei Längen, mehrere Lesarten zur Wahl, eine Prüfliste vor der Übernahme, ein Rückgängig für den ganzen Import, Korrekturen, die eine neue Erkennung überstehen. Seine Lücken liegen genau dort, wo #738 mehr verlangt: Raumnamen und Flächen vom Plan, schräge Winkel, mehrere Geschosse auf einmal und Entwürfe auf dem Server statt nur im Browser. Geräte ausprobieren, bevor man verbindet, ist eine gute Idee für das Onboarding mit dem Musterhaus.

### Die zwei Ausgangsbeispiele

Beide sind kostenlose MIT-Projekte für Home Assistant, erst seit Herbst 2026 öffentlich und zeigen, dass „3D-Haus im eigenen Editor zeichnen“ gerade zum Standard wird.

**[Diorama](https://github.com/CarlesRojas/ha-diorama)** ist eine HACS-Karte von Carles Rojas ([simon42-Artikel](https://www.simon42.com/diorama-home-assistant-3d-karte/), 29.10.2026). Räume werden im eingebauten Vollbild-Editor auf einem Raster gezeichnet, Möbel und Lampen platziert und mit Entitäten verknüpft. Lampen leuchten im Modell, die Sonne wandert mit der Uhrzeit, eine Seitenleiste zeigt Widgets pro Gerät. Das Repo existiert seit Mitte September 2026 (Version 1.8.29), hat wenige Sterne und laut Autor noch „Ecken und Kanten“.

**[NextFloor](https://github.com/therealMRBK/NextFloor)** ist eine HACS-Integration mit Karte, ein Fork von [NeonPlan 3D](https://github.com/Mastershort/neonplan3d) ([simon42-Artikel](https://www.simon42.com/nextfloor-home-assistant-3d-plan/), 02.11.2026). Der Funktionsumfang ist sehr breit: Geschosse, Dach, Garten, Sweet-Home-3D-Import, Heatmaps (Temperatur, Feuchte, CO2), Zeitreise durch die letzten Stunden, Alarme, Durchsagen, Kiosk-Modus mit Nachtdimmung und Sparstufe für Fire-Tablets. Version 0.16.1 nach knapp vier Wochen, rund 60 Sterne, laut Entwickler komplett mit KI-Unterstützung gebaut, Ein-Personen-Projekt.

### Vergleich der Alternativen

Vierzehn Projekte, sortiert nach Funktionsumfang und Verbreitung. Stand Ende November 2026, Angaben aus Repos, Foren und Artikeln (siehe Quellen).

| Projekt | Art | Modell entsteht durch | Technik | Lizenz / Preis | Reife | Tablet / Kiosk | Stärke | Schwäche |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [NeonPlan 3D](https://github.com/Mastershort/neonplan3d) | HA-Integration + Karte | Eingebauter Editor, Import aus Sweet Home 3D, RoomPlan, DXF, glTF | Three.js, TypeScript | MIT, Pro-Funktionen und Möbel kostenpflichtig | 1,3k Sterne, Version 3.x | Ja, Kiosk, Fire-Tablet-Stufe | Größter Umfang, viele Importe | Komfort hinter Bezahlschranke, Einarbeitung |
| [NextFloor](https://github.com/therealMRBK/NextFloor) | HA-Integration + Karte | Eingebauter Editor, Sweet-Home-3D-Import | k. A. | MIT, kostenlos | Fork, 0.16, ca. 60 Sterne | Ja, Kiosk mit Nachtdimmung | Zeitreise, Heatmaps, Alarme | Ein-Personen-Fork, unklare Pflege |
| [Diorama](https://github.com/CarlesRojas/ha-diorama) | HACS-Karte | Eingebauter Raster-Editor | k. A. | MIT, kostenlos | Seit Sept. 2026, wenige Sterne | Für Wandtablet empfohlen | Einfacher Editor, Geräte-Widgets | Jung, Einrichtung dauert Abende |
| [ha-floorplan](https://github.com/ExperienceLovelace/ha-floorplan) | HACS-Karte (2D) | SVG extern zeichnen | SVG | Apache-2.0, kostenlos | 1,6k Sterne, seit Jahren aktiv | Nicht beschrieben | Leicht, flexibel, bewährt | Kein 3D, SVG-Handarbeit |
| [floor3d-card](https://github.com/adizanni/floor3d-card) | HACS-Karte | Extern (Sweet Home 3D + Export-Plugin) | Three.js, OBJ | MIT, kostenlos | 621 Sterne, seit 2024 ruhend | Touch eingeschränkt | Flexible Bindung, Vorbild vieler Forks | YAML-lastig, nicht gepflegt |
| [floor3d-card mod](https://community.home-assistant.io/t/floor3d-card-mod-updated-fork-of-the-3d-floor-plan-card-three-js-0-186-lit-3-sunlight-new-editor/1026920) | HACS-Karte (Fork) | Extern, Editor nur für Bindungen | Three.js 0.186, Lit 3 | MIT, kostenlos | Sept. 2026, v2.13 | Nicht beschrieben | Sonnenlicht, Personen-Tracking | Modell weiter extern |
| [Floor3DX](https://community.home-assistant.io/t/floor3dx-card-the-3d-floor-plan-card-plus-two-optional-companions-a-2d-snapshot-card-and-a-learning-enabled-scheduler/1029922) | HACS-Karte + 2D-Karte + Scheduler | Extern (GLB aus Sweet Home 3D, Blender) | Three.js r186, Draco/KTX2 | MIT, kostenlos | Okt. 2026, v2.18 | 2D-Snapshot-Karte fürs Wandtablet | Videos auf Flächen, lernender Zeitplan | Rechenlast, YAML |
| [floor3dpro-card](https://community.home-assistant.io/t/floor3d-pro-card-game-engine-backbone-edition/975682) | HACS-Karte | Extern (diverse CAD-Tools) | Three.js | MIT, kostenlos | 2026, v1.5 | Mobil-Profil | Viele Optionen | Ruckelt ab ca. 6 Lichtern, iPad-Editor |
| [Ready-Made 3D Floorplan](https://community.home-assistant.io/t/ready-made-3d-floorplan-for-home-assistant-physics-based-lighting-fully-offline-no-extra-tools/1012715) | HACS-Karte (Custom-Repo) | Extern (GLB aus Sweet Home 3D, Blender), Marker im HA-Bearbeitungsmodus | Three.js r165 | Lizenz nicht genannt, kostenlos | Juni 2026, Kommentare bis Sept. | Läuft flüssig auf altem Surface-Wandtablet | Lichtsimulation je Leuchte, Lux-Sensoren, offline | Konfiguration nur im Browser gespeichert |
| [Blender-Haus (skycryer)](https://community.home-assistant.io/t/my-house-as-a-live-3d-dashboard-blender-model-three-js-driven-by-home-assistant/1026746) | Eigenständige Web-Seite über HA-WebSocket | Blender-Skript aus Bauplänen, Draco-glTF | Three.js 0.170, kein Build | Nicht genannt, Einzelprojekt | Sept./Okt. 2026, kein Release | Auf iPad Pro getestet, Performance dokumentiert | Saubere Tablet-Optimierung, Energie, Saugroboter | Auf ein Haus zugeschnitten, Blender nötig |
| [Homescape](https://www.simon42.com/homescape-home-assistant-3d-puppenhaus/) | HA-App (Add-on) | Automatisch aus HA-Bereichen, prozedural; seit 0.6 auch aus einem Grundrissbild (Beta) | Three.js, React | GPL-3.0, kostenlos | Seit Nov. 2026, v0.6 (Dez.) | Wandtablet genannt | Startet ohne Zeichnen | Sehr jung, nur HAOS |
| [HA-Floorplanner](https://community.simon42.com/t/3d-floorplan-haus-zeichnen-in-3d-sehen-alles-per-klick-steuern/93733) | HA-Add-on / Docker | Eingebauter 2D-Editor | k. A. | Open Source, Lizenz unklar | Seit Okt. 2026, v4.47 | Ja, Kiosk-Modus | Szenen und Heizregeln im Plan | Laut Entwickler unfertig |
| [Zircon3D](https://community.home-assistant.io/t/zircon3d-creating-interactive-3d-smart-home-visualizations/839679) | Add-on / Docker | Eingebauter Designer | k. A. | Kommerziell, Gratis-Stufe | Zuletzt aktiv Aug. 2025 | Touch fehlerhaft | Heatmaps, läuft auf alter Hardware | Maus-orientiert, Internetzugriffe |
| [Habitat](https://apps.apple.com/gb/app/id6790552615) | iOS/iPadOS-App | LiDAR-Scan oder Grundriss-Import | Eigener Raytracer, HomeKit | Proprietär, £30/Jahr oder £80 einmalig | v1.1, Aug. 2026 | iPad, Apple TV | Scan statt Zeichnen, AR | Nur Apple, Abo, HA nur optional |

Nicht in der Tabelle: [Digital Twin für Homey](https://homey.app/de-at/app/eu.paulkok.digitaltwin/) (nur Anzeige, Homey Pro, Abo geplant). Das Blender-Haus ist als Vorbild für die Tablet-Performance und die Architektur als eigenständige Web-App interessant.

### Weitere Produkte am Markt

Eine zweite Suche ausgehend von den bisherigen Produkten ergab 18 weitere. Wichtigster Fund: [Controller for HomeKit](https://9to5mac.com/2024/05/30/controller-for-homekit-3d-floor-plan/) geht als einzige Lösung ohne Zusatzwerkzeug vom LiDAR-Scan zum bedienbaren 3D-Haus, allerdings nur für Apple Home. SmartThings ist der einzige große Hersteller mit einer 3D-Hausansicht.

| Produkt | Kategorie | System / Plattform | Kernfunktion | Lizenz | Kosten |
| --- | --- | --- | --- | --- | --- |
| [Controller for HomeKit](https://apps.apple.com/de/app/controller-for-homekit/id1198176727?l=en) | Smart-Home-Visualisierung | iOS, Apple Home | LiDAR-Scan zum 3D-Modell, Geräte direkt darauf bedienen, lokal | Proprietär | Abo ab 4,99 €, Lifetime bis 179,99 € |
| [Samsung SmartThings Map View](https://www.samsung.com/uk/support/apps-services/what-is-the-smartthings-map-view/) | Smart-Home-Visualisierung | SmartThings | 3D-Ansicht aus Grundriss-Foto oder Skizze, Energie, Luftqualität | Proprietär | Vermutlich in der kostenlosen App (ungeprüft) |
| [Homerise](https://apps.apple.com/de/app/homerise/id1439944386) | Smart-Home-Visualisierung | iOS, Apple Home | Grundriss mit Widgets je Zoomstufe, AR-Fernbedienung | Proprietär | 5,99 €/Jahr oder 29,99 € einmalig |
| [Floor Plan for HomeKit](https://apps.apple.com/us/app/floor-plan-for-homekit/id1640956347) | Smart-Home-Visualisierung | iOS, Apple Home | Grundriss zeichnen, Geräte zuordnen | Proprietär | Kostenlos |
| [ioBroker VIS 3D Model Widget](https://excodibur.github.io/ioBroker.vis-3dmodel/latest/index.html) | Smart-Home-Visualisierung | ioBroker | glTF-Modell mit three.js, Lichter und Animationen an States | Quellcode offen, Lizenz nicht genannt | Widget kostenlos, VIS braucht Lizenzschlüssel |
| [openHAB Plan Page](https://www.openhab.org/docs/ui/components/oh-plan-page) | Smart-Home-Visualisierung | openHAB | 2D-Grundriss mit Markern und SVG-Zuständen | EPL, Open Source | Kostenlos |
| [openHAB 3D Smart Home (Tutorial)](https://community.openhab.org/t/mainui-widgets-and-a-3d-smart-home/160477) | Smart-Home-Visualisierung | openHAB | Blender-Modell im model-viewer mit Hotspots | Nicht genannt | Kostenlos |
| [FHEM FLOORPLAN](https://commandref.fhem.de/commandref_DE.html) | Smart-Home-Visualisierung | FHEM | 2D-Grundriss mit Geräte-Icons (Funktion ungeprüft) | Open Source | Kostenlos |
| [Loxone Miniserver](https://shop.loxone.com/dede/miniserver.html) | Profi-Smart-Home | Loxone | Zentrale mit App; Grundrissansicht nicht belegt | Proprietär | 655,61 € netto, Einbau durch Fachpartner |
| [Gira X1](https://partner.gira.com/en/systeme/knx-system/knx-produkte/server/x1.html) | Profi-Smart-Home | KNX | Server mit App, kein Grundriss erwähnt | Proprietär | Nicht gefunden |
| [Canvas](https://canvas.io/support/what-does-it-cost) | Scan-App | iOS | LiDAR-Scan, Umwandlung in CAD als Dienstleistung | Proprietär | App kostenlos, CAD ab 0,14 $/sq ft (2D) |
| [RoomScan Pro LiDAR](https://apps.apple.com/de/app/roomscan-lidar/id1504050801?l=en) | Scan-App | iOS | RoomPlan-Scan, Laser-Anbindung, auch Grundstück; Export DXF, IFC, OBJ | Proprietär | 9,99 bis 11,99 €/Monat |
| [CamToPlan](https://apps.apple.com/nz/app/id1547594886?l=en-au) | Scan-App | iOS | AR- und LiDAR-Vermessung, Export PDF, OBJ | Proprietär | Premium 79,99 $ (Laufzeit unklar) |
| [IKEA Kreativ](https://www.ikea.com/gb/en/customer-service/knowledge/articles/0fc5ee6d-20g9-4c54-8b17-deb68gccc467.html) | Planungstool | iOS, Web | Raum scannen, IKEA-Möbel platzieren | Proprietär | Kostenlos |
| [Floorplanner](https://floorplanner.com/pricing) | Planungstool | Web | 2D/3D-Grundrisse im Browser | Proprietär | Free mit 5 Projekten; Exporte per Credits ab 8,15 $ |
| [Bentley iTwin](https://developer.bentley.com/pricing/) | Profi-Digital-Twin | Web, API | Plattform für Gebäude- und Infrastruktur-Zwillinge | Proprietär, Teile Open Source | Community gratis; 199 bis 499 $/Monat |
| [NavVis](https://www.navvis.com/pricing) | Profi-Digital-Twin | Hardware + Web | Mobile Laserscanner und Web-Zwilling | Proprietär | Auf Anfrage |
| [Cupix](https://cupix.com/pricing) | Profi-Digital-Twin | Web | 360°-Zwilling für Baustellen | Proprietär | Auf Anfrage |

Folgerung: Auch außerhalb von Home Assistant setzt fast jede Lösung ein selbst gebautes Modell voraus. Der Weg ohne Zusatzwerkzeug existiert nur im geschlossenen Apple-Ökosystem. Das stärkt den geführten Einstieg mit Adaptern für mehrere Systeme als Alleinstellungsmerkmal. openHAB, ioBroker und SmartThings sind Kandidaten für weitere Adapter.

### Kosten je Lösung

Die Software ist bei allen Home-Assistant-Projekten kostenlos; die Kosten stecken in Hardware, Zusatzpaketen und Scan-Apps. Profi-Plattformen kosten hunderte Dollar im Monat und scheiden für Privathaushalte aus. Preise wie auf den Anbieterseiten am 30.11.2026, Steuern je nach Angabe.

| Lösung | Software | Abo / Zusatzkäufe | Nötige Hardware oder Dienstleistung |
| --- | --- | --- | --- |
| [NeonPlan 3D](https://github.com/Mastershort/neonplan3d) | Kern kostenlos (MIT) | 9 Pro-Add-ons und Möbelpakete als Einmalkauf, Preise nicht veröffentlicht | Home-Assistant-Server |
| NextFloor, Diorama, Homescape, HA-Floorplanner, floor3d-Familie, ha-floorplan, Ready-Made, Blender-Haus | Kostenlos | Keine | Home-Assistant-Server |
| [Zircon3D](https://community.home-assistant.io/t/zircon3d-creating-interactive-3d-smart-home-visualizations/839679) | Gratis-Stufe | Bezahlstufe, Preis nicht abrufbar | Home Assistant oder Docker-Host |
| [Habitat](https://apps.apple.com/gb/app/id6790552615) | Freemium | £3,99/Monat, £29,99/Jahr oder £79,99 einmalig | Apple-Gerät, für Scan mit LiDAR |
| [Digital Twin für Homey](https://homey.app/de-at/app/eu.paulkok.digitaltwin/) | Derzeit kostenlos | Geplant 9,95 €/Jahr | [Homey Pro](https://homey.app/de-ch/store/product/homey) 399 € |
| [Polycam](https://poly.cam/pricing) | Free (nur glTF) | Basic 150 $/Jahr, Business 300 $/Jahr je Nutzer | LiDAR-Gerät für Raumscan |
| [magicplan](https://magicplan.app/pricing) | 2 Projekte gratis | Sketch 12,99 $/Monat oder 129,99 $/Jahr; Profi-Pläne auf Anfrage | LiDAR-iPhone/iPad Pro empfohlen |
| [Planner 5D](https://planner5d.com/de/pricing) | Free eingeschränkt | Premium 59,99 $/Jahr, Professional 399,99 $/Jahr | Keine |
| [Sweet Home 3D](https://www.sweethome3d.com/) | Kostenlos (GPL) | Keine | Keine |
| [Matterport](https://matterport.com/de/store/product/pro3-plus-package) | – | Professional-Plan 245 $/Monat bei 24 Monaten (Paket mit Pro3-Kamera) | Pro3-Kamera im Paket |
| HEXBEE, FINDIG, REALITIQ, Alfred Smart | – | Nur auf Anfrage | Dienstleistung bzw. Gebäudetechnik |

**Grundkosten für einen Haushalt**, unabhängig von der Visualisierung:

| Posten | Preis | Quelle |
| --- | --- | --- |
| Home Assistant Green (Zentrale) | 179 € | [Nabu Casa](https://www.nabucasa.com/news/2026-01-08-green-pricing-change/) |
| Homey Pro (Zentrale) | 399 € | [Homey Store](https://homey.app/de-ch/store/product/homey) |
| Nabu Casa Fernzugriff (optional) | 65 $/Jahr | [Nabu Casa](https://nabucasa.com/pricing) |
| LiDAR-iPad (optional, für Scan) | ab ca. 799 $ | [Canvas-Support](https://canvas.io/support/what-does-it-cost) |
| LiDAR-iPhone Pro (optional, für Scan) | ab 1.299 € (iPhone 17 Pro zum Start) | [Apple Newsroom](https://www.apple.com/de/newsroom/2025/09/apple-unveils-iphone-17-pro-and-iphone-17-pro-max-the-most-powerful-and-advanced-pro-models-ever/) |

Ziel für DomusVox: 0 € Software, kein Abo, keine Pro-Stufe. Pflicht ist nur eine vorhandene Smart-Home-Zentrale und ein Tablet; ein LiDAR-Gerät bleibt optional, weil der geführte Editor auch ohne Scan auskommt.

### Top-3-Features je Lösung

Die drei Funktionen, die jede Lösung laut eigener Beschreibung und Community am stärksten prägen. Auffällig: Fast alle setzen auf Licht und Schatten, keine auf einen schnellen Überblick im Vorbeigehen.

| Lösung | Feature 1 | Feature 2 | Feature 3 |
| --- | --- | --- | --- |
| NeonPlan 3D | Editor in HA mit vielen Importen (Sweet Home 3D, RoomPlan, DXF, glTF) | Live-3D für Licht, Rollos, Klima, Kameras, Energie | Kiosk-Modus mit Qualitätsstufe für alte Tablets |
| NextFloor | Zeitreise durch die letzten Stunden | Heatmaps für Temperatur, Feuchte, CO2 | Alarme und Durchsagen auf Lautsprechern |
| Diorama | Raster-Editor mit einrastenden Möbeln | Geräte-Widgets je Raum in der Seitenleiste | Lampen beleuchten den Raum, Sonne folgt der Uhrzeit |
| ha-floorplan | Beliebige SVG-Elemente an Entitäten binden | Regeln für Farbe, Text, Bild je Zustand | Leicht und schnell, auch als Vollbild-Panel |
| floor3d-card | Objekte aus Sweet Home 3D an Entitäten binden | Licht, Türen, Rollos, Farben als Zustand | Ebenen-Umschalter für mehrere Geschosse |
| floor3d-card mod | Sonnenlicht mit Schatten nach Sonnenstand | Personen-Tracking per Radarsensor | Neuer Editor mit Antippen in der Vorschau |
| Floor3DX | Video und Bilder auf beliebigen Flächen | 2D-Snapshot-Karte fürs Wandtablet | Lernender Zeitplan mit Simulation im Modell |
| floor3dpro-card | Kamera-Anzeige per Klick | Raumtemperaturen im Modell | Mobil-Profil und Mehrgeschoss-Filter |
| Ready-Made 3D Floorplan | Lichtsimulation je Leuchtentyp | Lux-Sensoren steuern die Helligkeit | Komplett offline |
| Blender-Haus | Modell per Skript aus Bauplänen | Saugroboter mit Live-Karte, Energie, Netzwerk | Dokumentierte Tablet-Optimierung |
| Homescape | Plan entsteht automatisch aus HA-Bereichen | Rundgang in Ich-Perspektive | Personen nach Bewegungsmeldern |
| HA-Floorplanner | 2D zeichnen, live in 3D sehen | Szenen und Heizregeln direkt im Plan | Kiosk-Modus fürs Wandtablet |
| Zircon3D | Designer im Browser | Temperatur-Heatmaps | Läuft auf älterer Hardware |
| Habitat | LiDAR-Scan oder KI-Grundrisserkennung | Raytracing mit Sonnenlicht | AR-Modus und Apple-TV-Ansicht |

### Schwachstellen aus dem Nutzer-Feedback

Grundlage sind die meistdiskutierten GitHub-Issues (Stand 30.11.2026: floor3d-card 178 Issues, ha-floorplan 63, NeonPlan 3D 539, NextFloor 125, HA-Floorplanner 339, Diorama 31, Homescape 8) sowie die Forenthreads. Acht Muster wiederholen sich.

| Schwachstelle | Belege aus dem Feedback | Was wir daraus lernen |
| --- | --- | --- |
| Fehlerhafte Geometrie | NextFloor: „Räume werden falsch geschnitten“ (23 Kommentare), doppelte Wände, Fenster um 180° verdreht. NeonPlan: Rollos auf der Innenseite, Giebelfenster fehlen | Visuelle Regressionstests mit mehreren Referenzhäusern in der CI |
| Langsam auf Tablets | NextFloor: „Slow as hell“, „3D-Ansicht nicht flüssig“, Editor träge seit 0.26.2. floor3dpro ruckelt ab ca. 6 Lichtern. Floor3DX: lange Shader-Kompilierung | 2D als Standard im Flur, Performance-Budget auf einem Referenz-Tablet als Release-Kriterium |
| Updates zerstören Konfiguration | ha-floorplan 1.0.37: Texte verrutscht (54 Kommentare), Regeln brechen. floor3d 1.5.2: Geräteverwaltung weg | Versionierte Konfiguration mit automatischer Migration und Tests (Anwendungsfall B5) |
| Entitäten zuordnen ist mühsam | floor3d: „Entities list incomplete“ (47 Kommentare), Sensor-Attribute. ha-floorplan: „You need to define an entity“ | Geführte Zuordnung mit Vorschlägen und sofortiger Prüfung (B3) |
| Echte Häuser sind vielfältig | Balkone, Hanglage, gewendelte Treppen, Giebelfenster, offene Grundrisse, übereinanderliegende Fenster (HA-Floorplanner, Homescape, NeonPlan) | Nicht jedes Detail modellieren; vereinfachte Darstellung erlauben und Details aus Fach-Apps importieren |
| Bindung an eine Plattform | Homescape: Wunsch nach OpenHAB und Docker. HA-Floorplanner: Container ohne Supervisor | Adapter je Smart-Home-System, Betrieb auch als eigenständiger Container |
| Funktionen hinter Bezahlschranke | NeonPlan: Multimedia nur in Pro (15 Kommentare) | Alles Open Source, keine Pro-Stufe |
| Zustand stimmt nicht | NeonPlan: Garagentor auf dem Handy offen, obwohl geschlossen | Eine Zustandsquelle, Ende-zu-Ende-Tests mit simuliertem Smart Home |

Dazu kommt die Pflege: floor3d-card ruht seit 2024, mehrere Neuheiten sind Ein-Personen-Projekte. Für uns heißt das: von Anfang an mindestens zwei Maintainer und eine Struktur, in die andere leicht einsteigen.

### Externe Tools und wie wir sie vermeiden

Wer mit den heutigen Lösungen das ganze Zielbild erreichen will, von der Adresse bis zum eingerichteten, verbundenen Haus, braucht je nach Lösung 3 bis 7 zusätzliche Werkzeuge. Selbst die Lösungen mit eingebautem Editor decken die Schritte Adresse, Lage und Grundstück gar nicht ab.

| Lösung | Externe Tools für das Modell | Zusätzlich fürs Zielbild | Summe |
| --- | --- | --- | --- |
| ha-floorplan | SVG-Editor (Inkscape), Bildbearbeitung (GIMP) für Hintergründe, Texteditor für YAML | Kartendienst, Geoportal für Flurstück | 5 |
| floor3d-card, floor3d mod, floor3dpro | Sweet Home 3D mit Export-Plugin, oft Blender, obj2gltf, YAML-Editor | Kartendienst, Geoportal, Bildbearbeitung für Texturen | 6 bis 7 |
| Floor3DX, Ready-Made 3D Floorplan | Sweet Home 3D oder Blender, Kompressions-Tool (Draco/KTX2), YAML-Editor | Kartendienst, Geoportal | 4 bis 5 |
| Blender-Haus | Blender, Python-Skript, Webserver | Kartendienst, Geoportal | 5 |
| NeonPlan 3D, NextFloor | Keine; Sweet Home 3D oder Scan-App optional | Kartendienst, Geoportal, Scan-App | 2 bis 3 |
| Diorama, HA-Floorplanner, Homescape | Keine | Kartendienst, Geoportal, Scan-App | 3 |
| Habitat | Keine (LiDAR-Gerät nötig) | Kartendienst, Geoportal, Home Assistant optional | 2 bis 3 |

So vermeiden wir die Abhängigkeiten:

| Schritt im Zielbild | Heute nötig | Unser Weg |
| --- | --- | --- |
| Adresse, Lage, Ausrichtung, Flurstück | Kartendienst und Geoportal von Hand | Im Onboarding automatisch aus offenen Daten (z. B. OpenStreetMap, amtliche Geodaten der Länder, wo frei verfügbar) |
| Eigenen Bereich markieren | Bildbearbeitung oder Zeichnen | Direkt auf der Karte antippen und benennen |
| Innenleben erfassen | CAD (Sweet Home 3D), Blender oder Scan-App | Einfacher Raum-Editor im Onboarding; Scans und Pläne werden direkt importiert und im Browser umgewandelt |
| Formate umwandeln, komprimieren | obj2gltf, Draco- oder KTX2-Tools | Umwandlung im Import eingebaut, keine Kommandozeile |
| Ausstattung, Farben, Texturen | Bildbearbeitung (GIMP), Möbelkataloge | Schlanke Bibliothek und Farbwähler eingebaut |
| Geräte zuordnen | YAML im Texteditor | Grafische Zuordnung mit Vorschlägen aus dem Smart-Home-System |

Ziel: Null Pflicht-Tools außer dem Browser und dem vorhandenen Smart-Home-System. Scan-Apps bleiben optional, für alle, die genauer messen wollen.

### Eignung je Anwendungsfall

Zuordnung zu den Anwendungsfällen aus [Personas und Anwendungsfälle](02-personas-use-cases.md). **Muss** heißt: Wir sind darauf angewiesen. **Kann** heißt: als Importquelle, Baustein oder Vorbild nutzbar. **Sollte nicht** heißt: ungeeignet oder widerspricht Personas und Abgrenzung.

| ID | Anwendungsfall | Muss | Kann | Sollte nicht |
| --- | --- | --- | --- | --- |
| A1 | Beim Verlassen: Fenster, Türen, Licht | Smart-Home-System als Datenquelle | 2D-Ansatz von ha-floorplan, Snapshot-Karte von Floor3DX als Vorbild | Schwere 3D-Karten (floor3dpro, NextFloor): zu langsam für 3 Sekunden |
| A2 | Licht, Rollladen im Grundriss schalten | Smart-Home-System | Gesten von NextFloor (tippen, wischen dimmt), Widgets von Diorama | Homey Digital Twin: nur Anzeige |
| A3 | Szene „Haus verlassen“ | Szenen im Smart-Home-System | Szenen im Plan bei HA-Floorplanner als Vorbild | Eigene Szenen-Engine |
| A4 | Hinweise mit Handlungsbedarf | Automationen des Smart-Home-Systems | Alarme von NextFloor als Darstellungsvorbild | Eigene Alarmlogik |
| A5 | Energie und PV des Tages | Energiedaten des Smart-Home-Systems | Energie-Ansicht des Blender-Hauses, Verbrauch je Zone bei Alfred Smart | Profi-Plattformen (FINDIG, Alfred Smart) als Baustein |
| R1 | Onboarding im eigenen Tempo | – | Start aus Bereichen (Homescape), 2D-Editor (HA-Floorplanner) als Vorbild | Sweet Home 3D oder Blender als Pflichtschritt |
| R2 | Raum mit iPhone scannen | Apple RoomPlan bzw. eine Scan-App (eigene Scan-Technik ist ausgeschlossen) | Polycam (glTF gratis) | magicplan (Cloud, Sanierungsfokus), Dienstleister wie HEXBEE |
| R3 | Große Schrift, hoher Kontrast | – | Keine Alternative bietet ein Vorbild | 3D als einzige Ansicht |
| B1 | Mit Smart-Home-System verbinden | Home-Assistant-WebSocket-API, Homey-API | Architektur des Blender-Hauses (eigene Web-App) | Nur als HACS-Karte an HA gebunden |
| B2 | Grundriss hochladen oder zeichnen | – | Editoren von Diorama und HA-Floorplanner als Vorbild, Sweet Home 3D als Import | SVG von Hand in Inkscape (ha-floorplan-Weg) |
| B3 | Geräte Räumen zuordnen | Bereiche-Schnittstelle des Smart-Home-Systems | Homescape (aus Bereichen), Antippen in der Vorschau (floor3d mod) | YAML-Zuordnung wie floor3d-card |
| B4 | Tablet als Kiosk | – | Kiosk-Modi von NeonPlan und NextFloor als Vorbild | Apple-only-Lösungen wie Habitat |
| B5 | Update ohne Konfigurationsverlust | – | Lehren aus ha-floorplan 1.0.37 | Konfiguration nur im Browser speichern (Ready-Made 3D Floorplan) |
| B6 | Von 2D auf 3D wechseln | – | Three.js, Kompression wie Floor3DX, Optimierung des Blender-Hauses | Raytracing wie Habitat: zu schwer fürs Tablet |
| B7 | Scan importieren | Offene Formate USDZ und glTF | Polycam, RoomPlan-Apps, Matterport- oder IFC-Daten | – |
| B8 | Einrichtung aus Planungs-App übernehmen | – | Sweet Home 3D (OBJ, offline) | Planner 5D: Export nur in Professional, Formate unklar |
| L1 | Kind bedient nur Freigegebenes | Benutzer und Rechte des Smart-Home-Systems | Sichtbarkeit und Nur-Lesen je Entität (NextFloor-Issue) als Vorbild | – |
| G1 | Gastmodus | – | Keine Alternative bietet ein Vorbild | Kamerabilder wie bei floor3dpro oder Zircon3D |
| C1 | Demo-Haus mit einem Befehl starten | – | Online-Demos von NeonPlan und HA-Floorplanner als Vorbild | Echte Hausdaten im Repo |
| C2 | PR mit automatischen Prüfungen | GitHub Actions | Test-Setup von ha-floorplan (Jest, Playwright) | – |
| C3 | Screenshots automatisch erzeugen | Playwright o. ä. | – | Manuelle Screenshots |

Zwei Folgerungen fürs Konzept: R3 und G1 haben bei keiner Alternative ein Vorbild und stützen damit die Alleinstellung. B8 sollte auf Sweet Home 3D umgestellt werden, da Planner 5D derzeit keinen verlässlichen Export bietet.

### Scan- und Planungs-Clients

Diese Apps erfassen oder planen das Haus, zeigen aber keine Live-Zustände. Sie sind Zulieferer, keine Konkurrenz: Wir sollten ihre Exporte importieren statt Scan oder Planung nachzubauen.

| App | Erfasst das Haus durch | Export | Preis | Konto / Cloud | Rolle für uns |
| --- | --- | --- | --- | --- | --- |
| [Polycam](https://apps.apple.com/de/app/polycam-3d-scans-grundrisse/id1532482376) | LiDAR-Raumscan, Fotogrammetrie, Gaussian Splats | Gratis nur glTF; ab Basic OBJ, FBX, USDZ, DXF, SVG, PDF u. a. ([Preise](https://poly.cam/pricing)) | Gratis mit Limits; Basic 150 $/Jahr | Scans auf Polycam-Servern | Import von glTF: schneller Weg zum 3D-Modell |
| Apple [RoomPlan](https://developer.apple.com/documentation/roomplan) | LiDAR-Scan, erkennt Wände, Türen, Fenster, Möbel als Bauteile | USD/USDZ mit parametrischen Daten | Framework, in vielen Apps enthalten | Lokal auf dem Gerät | Bevorzugter Import: strukturierte Räume statt nur Mesh |
| [magicplan](https://magicplan.app/) | LiDAR-Skizze oder manuell mit Laser | PDF-Berichte, Share-Link; 3D-Formate nicht genannt | 2 Projekte gratis, dann pro Projekt | Cloud-Login nötig | Ungeeignet: auf Schadenssanierung ausgerichtet |
| [Planner 5D](https://planner5d.com/de/mobile/ios) | Zeichnen, KI-Erkennung hochgeladener Pläne | Renderings; CAD-Export nur Professional, Formate unklar ([Preise](https://planner5d.com/de/pricing)) | Gratis eingeschränkt; Premium ab 60 $/Jahr | Konto und Cloud Pflicht | Nur Inspiration: Export zu unklar |
| [Sweet Home 3D](https://www.sweethome3d.com/features/) | Zeichnen, Grundriss-Bild als Vorlage | OBJ, PDF, SVG, Bilder | Kostenlos, GPL v2 | Offline, kein Konto | Bevorzugter Import für gezeichnete Pläne, viele HA-Karten nutzen ihn schon |
| [RoomSketcher](https://www.roomsketcher.com/features/) | Zeichnen im Browser oder in der App, KI-Umwandlung gescannter oder fotografierter Pläne | Bilder, PDF; 3D-Formate nicht genannt | Gratis eingeschränkt, Pro und Team im Abo | Konto und Cloud Pflicht | Nur Inspiration: Planerkennung als Vorbild für unser Onboarding, kein Import |

Empfehlung: zwei Importwege unterstützen, RoomPlan/USDZ für gescannte Räume und Sweet Home 3D bzw. glTF für gezeichnete Pläne. Beide funktionieren ohne Cloud-Konto und passen zum Datenschutz-Ziel. Polycam-Scans lassen sich gratis als glTF übernehmen, liegen aber auf fremden Servern; das sollte das Handbuch klar sagen.

### Professionelle Digital-Twin-Plattformen

Keine dieser fünf Lösungen richtet sich an Privathaushalte, keine nennt Preise, Open Source oder lokale Datenhaltung. Sie zeigen aber, was ein „echter“ Zwilling umfasst, und bestätigen damit das Haus-Gedächtnis als Alleinstellungsmerkmal im Privatbereich.

| Anbieter | Zielgruppe | Zwilling umfasst | Modell entsteht durch | Übertragbar auf Privathaushalt |
| --- | --- | --- | --- | --- |
| [HEXBEE](https://hexbee.de/3d-mapping/) | Bau, Energie, Infrastruktur, Facility Management | Punktwolken, Meshes, CAD, IFC, Thermografie | Drohne, LiDAR, SLAM (Dienstleistung) | Thermografie der Hülle als Ebene; Profi-Scans als Importquelle (glTF, IFC) |
| [Matterport](https://matterport.com/de/learn/digital-twin) | Immobilien, Bau, Industrie | Begehbares 3D zum Teilen | Nicht genannt (eigene Kameras) | Teilbare Ansicht für Gäste oder Handwerker, ohne Live-Daten |
| [FINDIG](https://findig-projekt.de/digitaler-zwilling-gebaeude/) | Nichtwohngebäude, Sanierung | Haustechnik, Energiewerte, Kosten, Datenblätter, Wartungsintervalle | Leica-Laserscan, Revit | Wartung und Datenblätter am Gerät; Grundlage für Sanierungsplanung |
| [Alfred Smart](https://alfredsmart.com/de/plattform/digitaler-zwilling/) | Wohnungswirtschaft, Büro, Hotel | Verbrauch, Belegung, Zutritte, Raumklima je Zone, Warnungen | Kein Scan; Messdaten aus KNX, Modbus, M-Bus | Verbrauch je Raum und Anwesenheit, Warnung bei ungewöhnlichem Verbrauch |
| [REALITIQ](https://www.realitiq.com/funktionen/digitale-zwillinge/) | Bauträger, Makler, Interior Design | Grundriss, Möbel, Texturen, Steckdosen, Heizkörper, AR, 360°-Touren | Scan oder Import, Editor | Kompass und Sonnenlicht im Raum, Möbel per AR probieren |

Auswirkung auf das Konzept:

- **USPs:** Das Haus-Gedächtnis (Punkt 2) wird gestärkt. Profis verknüpfen Wartung, Datenblätter und Verbrauch mit dem Raum; das gibt es privat nur in unserer Lösung. Neu als Idee: Energie je Raum mit Anwesenheit verknüpfen und Ausreißer melden.
- **Onboarding:** Ausrichtung und Sonnenstand ergeben sich aus der Adresse, wie bei REALITIQ. Vorhandene Profi-Scans (Matterport, IFC aus Planungsbüros) sollten als weitere Importquelle gelten.
- **Abgrenzung:** bleibt. Bauplanung, BIM-Bearbeitung, Thermografie-Auswertung und Dienstleistungen bleiben draußen; deren Ergebnisse können wir anzeigen.

### Lücken im Markt

Der 3D-Editor ist kein Unterscheidungsmerkmal mehr: Allein zwischen September und November 2026 sind fünf neue Projekte mit eingebautem Editor erschienen. Offen sind andere Dinge.

- **Fernbedienung statt Zwilling.** Alle Projekte zeigen den aktuellen Zustand und schalten Geräte. Wissen über das Haus (Leitungen, Sicherungen, Wartung, Geräte-Handbücher, Verlauf) bildet keines ab. Nur NextFloor hat eine kurze Zeitreise.
- **Gebaut von Bastlern für Bastler.** Kein Projekt nennt Personas oder Usability-Tests. Mitbewohner, Kinder und Gäste kommen in keiner Doku vor. Die Einrichtung kostet laut simon42 „den einen oder anderen Abend“.
- **Kein Flur-Szenario.** Kiosk-Modi gibt es (NeonPlan, NextFloor, HA-Floorplanner), aber keine Ansicht für den Blick im Vorbeigehen: Kann ich das Haus verlassen? Was ist beim Heimkommen passiert?
- **Nachhaltigkeit unklar.** Die meisten Neuheiten sind Ein-Personen-Projekte in Version 0.x, teils komplett KI-generiert. Das Original floor3d-card ruht seit 2024. Automatisierte Tests oder Performance-Budgets sind nirgends dokumentiert.
- **Datenschutz ist kein Thema.** Ein Grundriss mit Kameras, Schlössern und Anwesenheit ist sensibel. Kein Projekt beschreibt, wie diese Daten geschützt werden; Zircon3D macht sogar Internetzugriffe.
- **Dokumentation veraltet.** Handbücher bestehen aus README und Forenthreads, ohne aktuelle Screenshots.

### Mögliche Alleinstellungsmerkmale

Vorschlag: nicht beim 3D-Editor konkurrieren, sondern bei Nutzen im Alltag, Haus-Wissen und nachweisbarer Qualität. Die ersten drei Punkte tragen das Profil, die übrigen stützen es.

1. **Der Flur-Blick in drei Sekunden.** Eine Startansicht für den Moment an der Haustür: offene Fenster, brennendes Licht, laufende Geräte, Müllabfuhr, Wetter. Das Tablet erkennt Annäherung und zeigt beim Gehen und Kommen jeweils das Passende. 3D nur dort, wo es Orientierung gibt.
2. **Ein echtes Gedächtnis des Hauses.** Neben Live-Zuständen auch Wissen: welche Sicherung zu welchem Raum gehört, wo Leitungen laufen, wann Rauchmelder oder Heizung gewartet werden, Handbücher und Rechnungen am Gerät, Verlauf über Monate, Energie je Raum mit Hinweis auf Ausreißer. Profi-Plattformen wie FINDIG oder Alfred Smart machen das für Gewerbe, privat bietet es niemand.
3. **Für alle im Haushalt gebaut.** Entwickelt entlang von Personas (Bewohner, Kinder, Gäste, Handwerker), bedienbar ohne Einweisung. Ziel ist, dass kein Handbuch nötig ist.
4. **Datenschutz als Designprinzip.** Hausdaten bleiben lokal und gehören nie ins Repo; Entwicklung und Demo laufen mit einem fiktiven Beispielhaus. Secret- und PII-Scanning in der CI, sensible Elemente (Kameras, Schlösser) im Flur ausblendbar.
5. **Qualität, die man nachprüfen kann.** Automatisierte UI-Tests, ein Performance-Budget auf einem Referenz-Tablet in GitHub Actions und ein Handbuch, dessen Screenshots bei jedem Release neu entstehen.
6. **Geführter Einstieg von der Adresse zum Zwilling.** Kein Wettbewerber startet bei der Adresse. Wir holen öffentliche Daten (Karte, Gebäudeumriss, Ausrichtung, Flurstück), lassen den eigenen Bereich markieren (Haus, Wohnung, gemeinsamer Garten) und führen dann durch Innenleben, Ausstattung und die Anbindung an Home Assistant, Homey oder andere Systeme. Vorhandene Pläne und iPhone-Scans werden importiert statt neu gezeichnet.

Offene Frage für das Betriebsmodell: eigenständige Web-App mit Adaptern je Smart-Home-System (naheliegend, da Home Assistant und Homey angebunden werden sollen) oder Karte innerhalb eines einzelnen Systems.

### Abgrenzung: was wir bewusst nicht bauen

Der Zwilling zeigt, erinnert und führt; Erfassen, Planen, Steuern und Automatisieren übernehmen bestehende Werkzeuge. Jeder Punkt unten ist ein Vorschlag zur Diskussion.

| Nicht im Umfang | Warum | Stattdessen |
| --- | --- | --- |
| Eigener CAD-Editor für Bauzeichnungen | Markt ist voll, hoher Aufwand | Geführter, einfacher Aufbau im Onboarding plus Import aus Scan- und Planungs-Apps |
| Eigene Scan-Technik | Spezialisierte Apps lösen das besser | Anleitung und Import für iPhone-Scans (RoomPlan, Polycam) |
| Fotorealistisches Rendern, großer Möbelkatalog | Kein Nutzen im Vorbeigehen, kostet Tablet-Leistung | Einfache Ausstattung (Möbel, Farben, Texturen) mit schlanker Bibliothek; Detailplanung in Planner 5D oder Sweet Home 3D |
| Geräteanbindung und Automationen | Doppelte Logik, schwer zu warten | Das vorhandene Smart-Home-System (Home Assistant, Homey u. a.) bleibt die Zentrale; Anbindung über Adapter je System |
| Alarmanlage oder Sicherheitssystem | Haftung, Zertifizierung, Verfügbarkeit | Nur Anzeige; Alarmierung bleibt im Smart-Home-System bzw. der Anlage |
| Videoanzeige von Kameras im Flur | Datenschutz für Gäste und Mitbewohner | Nur Status („Kamera aktiv“), Bild in der App des Smart-Home-Systems |
| Cloud-Dienst, Konten, Fernzugriff | Hausdaten verlassen nie das Heimnetz | Öffentliche Daten (Karten, Flurstücke) werden nur abgerufen, nichts wird hochgeladen; Fernzugriff über das Smart-Home-System |
| Handy-App als Hauptbedienung | Handy-Bedienung ist in den Smart-Home-Apps schneller | Fokus auf das Wand-Tablet |
| Bauplanung, BIM, Energieberatung | Fachsoftware, anderes Publikum | Daten nur anzeigen, nicht bearbeiten |
| Mehrere Gebäude verwalten, Mandanten, Bezahlfunktionen | Ein Haushalt, Open Source | Gemeinsam genutzte Flächen (Garten, Treppenhaus) werden markiert, nicht verwaltet |

### Namensideen fürs Repo

Die Namen folgen den Alleinstellungsmerkmalen, nicht dem 3D-Aspekt. Belegung auf GitHub am 30.11.2026 per Namenssuche geprüft; Marken nicht geprüft.

| Name | Idee dahinter | Auf GitHub belegt? |
| --- | --- | --- |
| housetwin | Englisch, international verständlich, sagt was es ist | Exakt frei; einige kleine „house-twin“-Repos ohne Sterne |
| hauszwilling | Direkt, deutsch | Frei (0 Treffer) |
| flurfunk | Das Tablet im Flur erzählt, was im Haus los ist | 16 Repos, andere Themen (Chat, Audio) |
| hauskompass | Orientierung beim Gehen und Kommen | 1 Repo, Bausanierung |
| hausbuch | Gedächtnis des Hauses, wie ein Grundbuch | 7 kleine Repos, meist Haushaltsbuch |
| hausgeist | Unsichtbarer Helfer im Haus | Belegt, u. a. ein HA-Wandtablet-Projekt |

Diese Liste ist der Stand der Analyse. Festgelegt ist inzwischen **DomusVox** (D32, siehe [Entscheidungslog](09-decision-log.md)).

### Quellen

- [simon42: Diorama](https://www.simon42.com/diorama-home-assistant-3d-karte/)
- [simon42: NextFloor](https://www.simon42.com/nextfloor-home-assistant-3d-plan/)
- [simon42: Homescape](https://www.simon42.com/homescape-home-assistant-3d-puppenhaus/)
- [simon42: Homescape Grundriss-Import](https://www.simon42.com/homescape-grundriss-import-home-assistant/)
- [simon42-Forum: HA-Floorplanner](https://community.simon42.com/t/3d-floorplan-haus-zeichnen-in-3d-sehen-alles-per-klick-steuern/93733)
- [GitHub: NeonPlan 3D](https://github.com/Mastershort/neonplan3d/wiki)
- [GitHub: floor3d-card](https://github.com/adizanni/floor3d-card)
- [GitHub: ha-floorplan](https://www.github.com/ExperienceLovelace/ha-floorplan)
- [HA-Forum: floor3d-card mod](https://community.home-assistant.io/t/floor3d-card-mod-updated-fork-of-the-3d-floor-plan-card-three-js-0-186-lit-3-sunlight-new-editor/1026920)
- [HA-Forum: Floor3DX](https://community.home-assistant.io/t/floor3dx-card-the-3d-floor-plan-card-plus-two-optional-companions-a-2d-snapshot-card-and-a-learning-enabled-scheduler/1029922)
- [HA-Forum: floor3dpro-card](https://community.home-assistant.io/t/floor3d-pro-card-game-engine-backbone-edition/975682)
- [HA-Forum: Zircon3D](https://community.home-assistant.io/t/zircon3d-creating-interactive-3d-smart-home-visualizations/839679)
- [HA-Forum: Blender-Haus mit three.js](https://community.home-assistant.io/t/my-house-as-a-live-3d-dashboard-blender-model-three-js-driven-by-home-assistant/1026746)
- [HA-Forum: Ready-Made 3D Floorplan](https://community.home-assistant.io/t/ready-made-3d-floorplan-for-home-assistant-physics-based-lighting-fully-offline-no-extra-tools/1012715)
- [App Store: Habitat](https://apps.apple.com/gb/app/id6790552615)
- [Homey: Digital Twin](https://homey.app/de-at/app/eu.paulkok.digitaltwin/)

Scan- und Planungs-Clients: [Polycam App Store](https://apps.apple.com/de/app/polycam-3d-scans-grundrisse/id1532482376), [Polycam Preise](https://poly.cam/pricing), [Apple RoomPlan](https://developer.apple.com/documentation/roomplan), [magicplan](https://magicplan.app/), [Planner 5D iOS](https://planner5d.com/de/mobile/ios), [Planner 5D Preise](https://planner5d.com/de/pricing), [Sweet Home 3D Funktionen](https://www.sweethome3d.com/features/).

Professionelle Plattformen: [HEXBEE](https://hexbee.de/3d-mapping/), [Matterport](https://matterport.com/de/learn/digital-twin), [FINDIG](https://findig-projekt.de/digitaler-zwilling-gebaeude/), [Alfred Smart](https://alfredsmart.com/de/plattform/digitaler-zwilling/), [REALITIQ](https://www.realitiq.com/funktionen/digitale-zwillinge/).
