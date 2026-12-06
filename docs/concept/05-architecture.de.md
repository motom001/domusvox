# Architektur

Das System gliedert sich in drei Schichten: Datengrundlage, Integrationen und Präsentation. Jede hat einen kleinen Kern, der ohne Zusatz funktioniert, und Pakete, die nachgeladen werden. Maßstab für den Kern sind Mara und Renate, Maßstab für die Pakete ist Ben.

## Kern und Pakete

![Drei Schichten Datengrundlage, Integrationen und Präsentation, je mit Kern oben und nachladbaren Paketen darunter](../assets/diagrams/architecture-layers-de.svg)

**Regeln für Kern und Pakete** *(Vorschlag)*

1. **Der Kern ist für Mara und Renate gebaut.** Alles, was sie brauchen, um das Haus zu verstehen und zu bedienen, liegt im Kern. Pakete erweitern, sie reparieren nichts.
2. **Renate liest nie das Wort „Paket“.** Der Assistent erkennt Systeme im Heimnetz und schlägt passende Pakete mit einem Tipp vor. Ben kann sie gezielt auswählen.
3. **Systemneutral:** Keine Smart-Home-Plattform steckt im Kern. Home Assistant, Homey und andere sind gleichberechtigte Pakete; die Standard-Installation liefert die häufigsten vorinstalliert mit *(Annahme)*.
4. **Jedes Paket spricht Englisch und Deutsch** und sagt vor der Installation, welche Daten es nach außen sendet.
5. **Jedes Paket durchläuft dieselbe CI** mit Tests, Secret- und PII-Scan und Sicherheits-Review. Zum Start leben Kern und offizielle Pakete in einem Repo; Inhaltspakete wie Möbel und Bauelemente kommen aus dem Katalog der `domusvox-registry` (siehe [Pakete und die Registry](12-packages.md), D50).

## Anwendungsfälle und Clients je Schicht

| Schicht | Wer dort arbeitet | Anwendungsfälle | Clients |
| --- | --- | --- | --- |
| Datengrundlage | Ben, Renate (einmalig, beim Einrichten) | Onboarding-Schritte 1–4, B2, B7, B8, R1, R2 | Setup im Browser (Laptop oder Tablet), iPhone-Begleit-App für den Scan *(Annahme)*, Import aus Polycam, Sweet Home 3D & Co. |
| Integrationen | Ben (einmalig), Pia (entwickelt Pakete) | B1, B3, A4, A5, Onboarding-Schritt 5 | keine eigene Oberfläche; Einrichtung im Setup, Entwickler-SDK und Doku für Pia |
| Präsentation | Mara, Lio, Greta (täglich), Renate | A1–A3, R3, L1, G1, B4, B6 | Wand-Tablet im Kiosk-Modus, Smartphone-Browser im Haus, Sprachassistenten über Matter oder Kurzbefehle, später TV oder E-Ink *(Annahme)* |

## Datenquellen für die Datengrundlage

Das Äußere eines Hauses in Deutschland lässt sich weitgehend automatisch vorbefüllen, das Innere nicht. Jede Quelle wird ein eigenes Paket, OSM ist der Fallback.

| Quelle | Was sie liefert | Zugang | Einschränkung |
| --- | --- | --- | --- |
| OpenStreetMap | Gebäudeumriss, oft Geschosse, Adresse, Umgebung | frei (ODbL), weltweit | Qualität schwankt, Höhen fehlen oft |
| [LoD2-DE](https://sg.geodatenzentrum.de/web_public/gdz/dokumentation/deu/lod2-de_info.pdf) (BKG, aus den Ländern) | 3D-Gebäude mit Dachform, ca. 58,6 Mio. Gebäude (Stand 06/2026) | je Bundesland, viele als Open Data | Lizenz und Bezugsweg je Land unterschiedlich |
| [LoD1-DE](https://sg.geodatenzentrum.de/web_public/gdz/dokumentation/deu/lod1-de.pdf) | Blockmodell mit Gebäudehöhe, ohne Dachform | CityGML, bundesweit | nur Klötzchen |
| [Flurstücke (ALKIS / FS-DE)](https://sg.geodatenzentrum.de/public/gdz/dokumentation/deu/fs-de.pdf) | Grundstücksgrenzen, Lagebezeichnung | Landesportale; bundesweiter Satz nur auf Datenträger | FS-DE enthält **kein Bayern** |
| [Bayern WMTS](https://geodaten.bayern.de/odd/m/3/pdf/newsletter_archiv/2023_04.pdf) | Luftbild, Webkarte, Flurkarte als Kartenkacheln | kostenfrei, ohne Registrierung (seit 10/2023) | nur Kacheln, keine Vektordaten |
| [Apple RoomPlan](https://developer.apple.com/augmented-reality/roomplan) | Raumscan mit Maßen, Wänden, Türen, Fenstern, Möbeltypen; Export USDZ | iPhone/iPad mit LiDAR | nur Apple-Geräte mit LiDAR |
| Scan- und Planungs-Apps (Polycam, Sweet Home 3D u. a.) | Scans und Einrichtung als Export | je nach App | Formate je App zu prüfen *(Annahme)* |

**Rückenwind durch die EU:** Die [HVD-Durchführungsverordnung (EU) 2023/138](https://open.rlp.de/fileadmin/open.rlp/Downloads/OpenData/Handreichung-HVD.pdf) verpflichtet Behörden, Adressen, Gebäude und Katasterparzellen kostenfrei, maschinenlesbar, per API und unter offener Lizenz bereitzustellen. Ob das LoD2 umfasst, ist dort nicht ausdrücklich geregelt.

**iPhone-Scan:** Seit iOS 17 fügt RoomPlan mehrere Raumscans zu einem Geschoss zusammen, erkennt schräge und runde Wände und unterscheidet Möbelarten und Raumtypen ([WWDC23](https://developer.apple.com/wwdc23/10192)). Apple empfiehlt das für einstöckige Bereiche bis etwa 186 m² bei mindestens 50 Lux. Dachschrägen erwähnt Apple nicht. Für Android und Geräte ohne LiDAR gibt es den manuellen Weg (Bauplan-Foto oder Rechtecke).

## Modell aktuell halten

**Empfehlung:** Das Modell pflegt sich so weit wie möglich selbst, und der Nutzer bestätigt nur. Ein Modell, das veraltet, zeigt falsche Zustände, und das ist laut [Marktanalyse](06-market-analysis.md) eine der häufigsten Schwachstellen bestehender Lösungen.

| Auslöser | Was der Zwilling tut | Was der Nutzer tut |
| --- | --- | --- |
| Neues Gerät im Smart-Home-System | fragt „Wo steht es?“ und schlägt den Raum aus dem Bereich der Plattform vor | einmal tippen (U1) |
| Gerät verschwindet oder antwortet nicht | zeigt „entfernt oder defekt?“ statt eines falschen Zustands | entfernen oder ignorieren (U2) |
| Neue Möbel, umgestellt | – | einen Raum neu scannen oder Möbel ziehen; der Rest bleibt (U3) |
| Umbau | legt eine neue Modellversion an, die alte bleibt in der Hauschronik | betroffene Räume neu erfassen, Unterlagen in Ablago (U4, B11) |
| Neue Ablago-Mappe zu einem Gerät | schlägt die Verknüpfung vor | bestätigen (B10) |

Dazu gehört eine **Versionierung des Modells**: Jede Änderung ist nachvollziehbar und umkehrbar, wie bei Renates Onboarding.

## Ebenen, Übergabe und Vermieter

**Empfehlung:** Das Modell besteht aus drei Ebenen mit eigener Eigentümerschaft. Das macht den Auszug, den Nachmieter und den Vermieter-Service möglich, ohne dass jemand fremde Daten sieht.

![Ebenenmodell: Gebäude bleibt, Wohnung geht an Nachmieter, Haushalt wird gelöscht oder mitgenommen](../assets/diagrams/level-model-de.svg)

- **Übergabe beim Auszug:** Ein Übergabe-Assistent löscht die Haushaltsebene oder exportiert sie für den Umzug und gibt Gebäude- und Wohnungsebene als Datei weiter. Der Nachmieter importiert sie und startet das Onboarding bei Schritt 4, statt bei null (V2).
- **Vermieter als Dienstleister:** Viktor pflegt Gebäude- und Wohnungsebene einmal und gibt je Wohnung ein Paket an seine Mieter (V1). Jeder Haushalt betreibt seine eigene Installation, lokal wie bisher; es gibt keine gemeinsame Datenbank mit Mieterdaten.
- **Was der Vermieter sieht:** Gebäudewerte wie Gemeinschaftszähler und Heizanlage. Verbräuche einzelner Wohnungen nur, wenn die Mieter zustimmen (V3). Gesetzliche Pflichten wie monatliche Verbrauchsinformationen nach der Heizkostenverordnung laufen weiter über die Abrechnungsdienste *(Annahme, rechtlich zu prüfen)*.
- **Mehrfamilienhaus:** Damit ist die offene Frage aus der Abgrenzung beantwortet: Eine Installation gehört zu einem Haushalt; mehrere Wohnungen teilen sich nur die Gebäudeebene als Datei, nicht die Installation.

|  | Vorteile | Nachteile |
| --- | --- | --- |
| Ebenen mit Datei-Übergabe (Empfehlung) | lokal und privat; Nachmieter startet sofort; Vermieter-Service ohne Cloud | zwei Installationen müssen ein gemeinsames Dateiformat sprechen |
| Eine gemeinsame Installation für das ganze Haus | eine Wartung für den Vermieter | Mieterdaten beim Vermieter; Konflikt mit Datenschutz und „niemand sieht fremde Daten“ |
| Keine Übergabe | am einfachsten | jeder Nachmieter fängt bei null an; Geschäftsmodell für Vermieter entfällt |

## Bauphysik, Energie und Raumklima

**Empfehlung:** Anzeigen, verorten und einfache Empfehlungen ja; normgerechte Berechnungen und Simulationen nein. Die Einordnung folgt den drei Schichten.

| Thema | Einordnung | Was wir bauen | Was wir nicht bauen |
| --- | --- | --- | --- |
| Wärme-, Strom-, Wasserverbrauch | Paket (Integrationen), Anzeige im Kern | Verbrauch je Tag, Raum oder Wohnung aus vorhandenen Zählern; Vergleich zum Vormonat (E1) | eigene Zählerauslesung, Abrechnung |
| Taupunkt und Lüftungsempfehlung | Paket „Raumklima“, P2 | Taupunkt aus Temperatur und Feuchte, Schimmelrisiko je Raum, Hinweis „jetzt lüften“ in der Statuszeile (E2) | Steuerung von Lüftungsanlagen (bleibt bei der Plattform) |
| Wandaufbau, Dämmung, Fenstertypen | Kern (Datengrundlage), optionale Eigenschaften je Bauteil | Bauteile beschreiben, z. B. aus Energieausweis; Grundlage für Hinweise (E3) | Energieausweis, U-Wert-Berechnung nach Norm |
| Wärmebrücken | Paket, Import | Thermografie-Bilder und Gutachten am Bauteil verorten; kalte Ecken aus Sensordaten markieren (E4) | eigene Wärmebrückenberechnung |
| Luftstromsimulation | Abgrenzung | höchstens später ein Export der Geometrie für Fachsoftware *(Annahme)* | Strömungssimulation (CFD) |

Damit bleibt der Zwilling verständlich für Mara und Renate („Bad jetzt lüften“) und nützlich für Viktor und Ben (Schwachstellen am Bauteil), ohne Haftung für bauphysikalische Gutachten zu übernehmen.

## Hausgedächtnis mit Ablago

**Empfehlung:** Das Hausgedächtnis entsteht aus zwei Projekten, die sich ergänzen. [Ablago](https://ablago.app/) ist die Ablage: Dokumente, Mappen, Fristen und Erinnerungen, selbst gehostet, ohne Abo und ohne Telemetrie, mit offener Schnittstelle, Vollexport und eigenem Paketsystem, Apache-2.0. Der Zwilling ist der Ort: Er weiß, wo etwas im Haus ist und in welchem Zustand. Zusammen beantworten sie Fragen wie „Wo ist das Handbuch der Heizung, und wann ist die nächste Wartung?“ direkt am Gerät im Grundriss.

| Aufgabe | Ablago | DomusVox |
| --- | --- | --- |
| Dokumente, Rechnungen, Garantien, Handbücher, Verträge | speichert und ordnet sie in Mappen (z. B. Haus, Anlage, Vertrag) | speichert keine Dokumente, nur Verknüpfungen zu Mappen |
| Wartungsplan (was, wie oft, zuletzt erledigt) | – | führt ihn am Teil des Hauses, zeigt fällige Wartung in Ruhe (D60, [Hausgedächtnis](15-house-memory.md)) |
| Fristen und Erinnerungen (Garantieende, Kündigungsfristen) | erkennt und verwaltet sie | zeigt sie später am Gerät (#412), nie doppelt |
| Geräte und Anlagen | Mappe mit Unterlagen | Ort im Haus und Live-Zustand aus dem Smart-Home-System |
| Umbauten | Mappe mit Angeboten, Rechnungen, Abnahmeprotokollen, Fotos | betroffene Räume, Grundriss vorher und nachher, Hauschronik |
| Räume, Grundriss, Zustand | – | Kernaufgabe |

**Anbindung:** Ein Integrationspaket „Ablago“ liest über die offene Schnittstelle von Ablago mit einem eng begrenzten, nur lesenden Schlüssel. Geräte und Räume im Zwilling werden mit Ablago-Mappen verknüpft; der Assistent schlägt Paare anhand der Namen vor. Beide Projekte laufen lokal, Dokumente verlassen das Heimnetz nicht.

|  | Vorteile | Nachteile |
| --- | --- | --- |
| Ablago als Paket (Empfehlung) | keine doppelte Dokumentenablage; beide Projekte bleiben eigenständig; gleiche Werte (lokal, offen, kein Abo) | zwei Installationen; Abhängigkeit von der Ablago-Schnittstelle |
| Dokumente im Zwilling selbst ablegen | eine Installation | baut Ablago nach; widerspricht der Abgrenzung |
| Zwilling als Paket in Ablago | eine Oberfläche für Dokumente | Flur-Check und Onboarding passen nicht in eine Dokumentenablage |

Ablagos Schnittstelle wurde am 06.12.2026 geprüft: `/api/v1` mit nur lesenden API-Schlüsseln, Mappen, Dokumenten, Erinnerungen und Aufgaben; wie DomusVox sie nutzt, steht in [Das Hausgedächtnis](15-house-memory.md). Weitere Ideen: ein Ablago-Paket „Haus und Geräte“ mit passenden Mappen und Fristen und ein Rückweg, der in Ablago zeigt, wo ein Gerät im Haus ist.

## Benutzer, Rollen und Zugänge

**Empfehlung:** Ja zu einer Benutzerverwaltung, aber bewusst schlank und lokal: Rollen statt Konten, Geräte statt Logins, und kein Konto bei uns. Sie gehört in den Kern der Präsentations- und Integrationsschicht, weil Gastmodus (G1), Kinderrechte (L1) und Pakete ohne sie nicht sicher umsetzbar sind.

| Zugang | Für wen | Wie man hineinkommt | Darf |
| --- | --- | --- | --- |
| Verwalter | Ben | lokales Konto mit Passwort, optional Passkey | alles einrichten, Pakete, Zugänge, Schlüssel |
| Bewohner | Mara, Renate | ohne Login am gekoppelten Flur-Tablet; am Handy per Einmal-Kopplung | sehen und schalten; Einstellungen nur mit Verwalter-PIN |
| Kind | Lio | wie Bewohner, Profil am Tablet wählbar *(Annahme)* | nur freigegebene Räume und Geräte |
| Gast | Greta | QR-Code oder Link, zeitlich begrenzt, jederzeit widerrufbar | Licht und Heizung in freigegebenen Räumen; keine Verläufe, Anwesenheit, Kameras |
| Gerät | Flur-Tablet, Handy, TV | einmaliges Koppeln per QR-Code, danach Geräteschlüssel | Rolle des Geräts, z. B. Bewohner |
| Dienst | Pakete, Sprachassistenten, Skripte | API-Schlüssel, vom Verwalter erzeugt | nur der freigegebene Umfang (z. B. „nur Status lesen“) |

**API-Schlüssel:** Zwei Arten, beide nur lokal gespeichert und verschlüsselt. *Eingehende* Schlüssel (Tokens von Home Assistant, Homey, Wetterdienst) liegen im Geheimnisspeicher der Installation, nie in der Hauskonfiguration und nie im Repo. *Ausgehende* Schlüssel, mit denen andere auf unseren Zwilling zugreifen, haben einen Namen, einen engen Umfang, ein optionales Ablaufdatum und sind einzeln widerrufbar.

|  | Vorteile | Nachteile |
| --- | --- | --- |
| Eigene schlanke Rollen im Kern (Empfehlung) | systemneutral; Gastzugang und Kinderrechte unabhängig von der Plattform; Mara und Renate müssen sich nie anmelden | eigener Code mit Sicherheitsverantwortung; braucht frühes Sicherheits-Review |
| Benutzer der Plattform übernehmen (z. B. Home-Assistant-Benutzer) | nichts Neues zu bauen | nicht systemneutral; Homey und andere funktionieren anders; Gastzugänge dort oft zu weitreichend |
| Gar keine Benutzer, nur Geräte | am einfachsten | kein sicherer Gastmodus, keine Rechte für Kinder, keine widerrufbaren Schlüssel |

Anmeldung über einen eigenen Identitätsdienst (OIDC, z. B. Authentik) kann später ein Paket für Ben sein *(Annahme)*.

## Sprachassistenten: Apple Home und Siri, Alexa, Google

**Empfehlung:** Geräte bleiben dort, wo sie schon sind. Home Assistant und Homey bringen ihre Geräte heute schon zu Apple Home, Alexa und Google, etwa über Matter-Brücken ([Homey](https://homey.app/en-us/news/introducing-the-matter-bridge-app-for-homey-pro/), [Home Assistant Matter Hub](https://github.com/RiDDiX/home-assistant-matter-hub)). Das bauen wir nicht nach (siehe [Abgrenzung](01-overview.md#abgrenzung-was-wir-bewusst-nicht-bauen)). Unser Beitrag ist das, was nur der Zwilling weiß: der Hauszustand als Ganzes, etwa „Ist alles zu?“.

| Weg | Was er bringt | Vorteile | Nachteile | Vorschlag |
| --- | --- | --- | --- | --- |
| **Matter-Paket** mit virtuellen Sensoren wie „Haus bereit zum Verlassen“ | Status in Apple Home, Alexa und Google Home; Siri und Alexa können ihn abfragen und in Routinen nutzen | ein Weg für alle drei; lokal, ohne Cloud | nur einfache Zustände (an/aus, offen/zu), keine Erklärung „welches Fenster“ | Paket, P2 |
| **Apple Kurzbefehle** über unsere lokale API | „Hey Siri, ist das Haus bereit?“ mit gesprochener Antwort, welches Fenster offen ist | lokal, reichhaltige Antwort, nur API-Schlüssel nötig | nur Apple; Einrichtung durch Ben | Vorlage im Handbuch, P2 |
| **Alexa-Skill** | eigene Sprachbefehle bei Alexa | große Verbreitung | braucht einen öffentlich erreichbaren Cloud-Dienst, widerspricht „lokal, ohne Konto“ | nicht im Projekt; Matter-Weg nutzen |
| **Google Assistant Actions** | eigene Sprachbefehle bei Google | – | Google hat Conversational Actions 2023 [eingestellt](https://developers.google.com/assistant/ca-sunset) | nicht möglich; Matter-Weg nutzen |

Sprachassistenten sind damit ein weiterer **Client** der Präsentationsschicht und greifen über einen eigenen, eng begrenzten API-Schlüssel oder das Matter-Paket zu.

## Release-Reihenfolge *(Annahme)*

| Release | Inhalt |
| --- | --- |
| 0.1 | Kern aller drei Schichten minimal (Rechteck-Räume, Flur-Ansicht 2D), Pakete Home Assistant und Demo-Haus |
| 0.2 | Adresse und Gebäude aus OSM, Paket Homey |
| 0.3 | LoD2 und Flurstück für die ersten Bundesländer, RoomPlan- und Scan-Import |
| später | 3D-Ansicht, Ausstattung, weitere Systeme und Sprachen |

## Technik, Auslieferung und Datenhaltung

*(D35 Vorschlag, D36 festgelegt; nach dem ersten Export des Konzepts ergänzt)*

**Sprache: TypeScript auf Node.js**, in der jeweils aktiven LTS-Version (Ende 2026: Node.js 24 und 26). Eine Sprache für DomusVox Core, SDK, Pakete und die Oberflächen Wall und Setup, die im Browser laufen. Einzige Ausnahme ist DomusVox Scan: Apples RoomPlan gibt es nur in Swift für iPhone und iPad.

| Blickwinkel | Bewertung |
| --- | --- |
| Entwicklung | eine Sprache vom Server bis zum Tablet; Typen und Schemas werden geteilt; Homey-Apps laufen ebenfalls auf Node.js; Playwright für Tests und Screenshots passt direkt |
| Sicherheit | die npm-Lieferkette ist das Hauptrisiko: wenige Abhängigkeiten, Lockfile, Dependabot, Veröffentlichung mit npm-Provenance, Prüfung in der CI |
| Qualität | Typprüfung findet Fehler früh; dieselben Tests für Server und Oberfläche |
| Barrierefreiheit | die Oberfläche ist eine Web-App: Screenreader, Vergrößerung und Sprachausgabe des Tablets funktionieren ohne eigene App |

**Auslieferung:** vier Wege, alle aus demselben Code gebaut.

| Weg | Für wen | Was beim Nutzer nötig ist | Kommandozeile nötig? |
| --- | --- | --- | --- |
| Home-Assistant-Add-on | Mara und Renate mit Home Assistant, Ben | ein laufendes Home Assistant (z. B. HA Green); Installation per Klick im Add-on-Store | nein |
| Docker-Container `ghcr.io/motom001/domusvox` (amd64, arm64) | Ben, Haushalte mit Homey oder anderen Systemen | Docker auf Raspberry Pi, NAS oder PC; fertige Vorlage für Docker Compose und NAS-Oberflächen | einmalig, oder gar nicht über die NAS-Oberfläche |
| npm-Paket `domusvox` (`npx domusvox`) | Entwickler, Ben | Node.js LTS | ja |
| Demo im Browser | alle Neugierigen | nur einen Browser; zeigt das Demo-Haus | nein |

Bibliotheken für Paket-Entwickler erscheinen unter dem npm-Scope `@domusvox` (z. B. `@domusvox/core`, `@domusvox/sdk`); die Ordner im Repo behalten die Namen `domusvox-<name>` aus D32.

**Mindestausstattung beim Nutzer:** ein dauerhaft laufendes Gerät im Heimnetz (oft schon vorhanden, wenn Home Assistant läuft), etwa 1 GB freier Arbeitsspeicher *(Annahme)*, ein Tablet mit aktuellem Browser. Keine Cloud, kein Konto. Homey Pro kann selbst keine Container ausführen; wer nur Homey hat, braucht zusätzlich ein kleines Gerät wie einen Raspberry Pi *(eine Homey-App als spätere Option prüfen)*.

**Datenhaltung: Dateien für das Modell, SQLite für den Betrieb, kein Datenbankserver.**

| Was | Wo und wie | Warum |
| --- | --- | --- |
| Hausmodell: Gebäude, Wohnung, Haushalt, Räume, Zuordnungen, Einstellungen | Dateien, je Ebene ein Ordner; JSON mit Schema-Version, Geometrie als glTF | lesbar, versionierbar, leicht zu sichern; Übergabe = Ordner exportieren; jeder Import wird gegen das Schema geprüft |
| Betriebsdaten: Ereignisse, eigene Verläufe, Hauschronik-Index, Rollen, Gerätekopplungen | eine SQLite-Datei | schnell, Transaktionen, kein zusätzlicher Dienst |
| Geheimnisse: API-Schlüssel, Tokens der Plattformen | eigene verschlüsselte Datei | gehören nie ins Modell, in den Export oder ins Repo |

```text
data/
  building/        Gebäude: Hülle, Bauteile (JSON, glTF)
  apartment/       Wohnung: Räume, Einbauten, Zähler
  household/       Haushalt: Möbel, eigene Geräte, Einstellungen
  domusvox.db      Ereignisse, Verläufe, Rollen, Kopplungen (SQLite)
  secrets.enc      Schlüssel und Tokens, verschlüsselt
  backups/         tägliche Sicherungen, sieben Fassungen
```

- **Sicherung:** Modellordner plus Schnappschuss der SQLite-Datei werden zu einem verschlüsselten Archiv. Geheimnisse gehören nur auf ausdrücklichen Wunsch dazu.
- **Übergabe an Nachmieter:** Export nur von `building/` und `apartment/`; Haushalt, Datenbank und Geheimnisse bleiben beim Haushalt oder werden gelöscht.
- **Datensparsamkeit:** Verläufe speichert vor allem die Smart-Home-Plattform. DomusVox hält nur, was es selbst braucht, mit einer Aufbewahrungsfrist von etwa 30 Tagen *(Annahme)*.
- **Kein Datenbankserver** wie PostgreSQL: Er wäre für Mara und Renate nicht wartbar und ist für einen Haushalt nicht nötig.
- **Storage-Schnittstelle:** Kern und Pakete greifen nie direkt auf Dateien oder SQLite zu. Sie nutzen eine kleine Storage-Schnittstelle in `@domusvox/core` (lesen, schreiben, auflisten, nach Ebene abfragen, Transaktionen, Export). Dateien plus SQLite sind die erste Umsetzung; eine Datenbank wie PostgreSQL lässt sich später als weitere Umsetzung ergänzen, ohne Kern oder Pakete zu ändern. Eine gemeinsame Testsuite prüft jede Umsetzung gleich.
- **Sicherheit:** Der Datenordner ist nur für den DomusVox-Prozess lesbar, SQL läuft nur mit Parametern, Importe werden vor dem Laden geprüft.
