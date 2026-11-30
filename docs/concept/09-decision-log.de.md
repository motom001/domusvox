# Entscheidungslog

Jede Festlegung bekommt hier einen kurzen Eintrag, damit später nachvollziehbar ist, warum etwas so ist. Neue Einträge kommen oben dazu; ein Vorschlag wird zu „Festgelegt“, sobald der Maintainer zustimmt.

| ID | Datum | Entscheidung | Begründung | Status |
| --- | --- | --- | --- | --- |
| D33 | 30.11.2026 | Anwendungsfälle und Issues im Persona-Format: „Als <Persona> wünsche ich mir ..., damit ich ...“ oder „Als <Persona> habe ich ..., damit ich ..., und dabei ist mir ... wichtig“; Issue-Vorlagen mit Persona-Auswahl, Schicht und Blickwinkeln | jede Änderung bleibt an einen Menschen und ein Ziel gebunden; „dabei ist mir wichtig“ wird zu den Abnahmekriterien | Festgelegt |
| D32 | 30.11.2026 | Projektname DomusVox (Schreibweise immer so, nie in Großbuchstaben), Unterzeile „Your home speaks with you“ / „Dein Zuhause spricht mit dir“; Teile heißen DomusVox Core, Setup, Scan, Wall und SDK, Pakete domusvox-\<name> (z. B. domusvox-homeassistant); Repo motom001/domusvox; Domain später, vorerst keine Markenanmeldung | lateinisch „Haus“ und „Stimme“, trägt die Vision; international gleich aussprechbar; TMview ohne Treffer; Markenanmeldung für ein so frühes Projekt zu teuer | Festgelegt |
| D31 | 30.11.2026 | Funktionsübersicht als eigener Teil ([3 Funktionen](03-features.md)): jede Funktion nennt Anwendungsfälle, Kern oder Paket und Release; kein Anwendungsfall ohne Funktion, keine Funktion ohne Anwendungsfall; Personas und Szenen als einheitliche SVG-Illustrationen ohne Fotos | macht nachvollziehbar, warum etwas gebaut wird; Grundlage für Issues, Labels und Release-Umfang; Bilder machen Personas greifbar, ohne personenbezogene Daten | Vorschlag |
| D30 | 30.11.2026 | Dokumentation als Markdown im Repo (docs/concept, docs/manual, docs/assets), veröffentlicht per GitHub Actions auf GitHub Pages mit MkDocs Material, Englisch führend, Deutsch daneben; kein GitHub Wiki; Konzept in neun Teilen 01 bis 09 | Review und CI-Prüfung auch für Doku (inkl. PII-Scan), Doku versioniert mit dem Code, lesbare Website für Nicht-Entwickler | Vorschlag |
| D29 | 30.11.2026 | Barrierefreiheit als vierter Blickwinkel: Personas Jonas (blind) und Selin (gehörlos), Anwendungsfälle Z1–Z6 (Z1, Z2 in Release 0.1), WCAG 2.2 AA als Mindestmaß, Zwei-Kanal-Prinzip für jede Meldung, Screenreader-gleichwertige Listenansicht, lokale Sprachausgabe, Einfache Sprache umschaltbar | „Homes speak human“ gilt nur, wenn das Haus auch Menschen erreicht, die nicht sehen oder hören können; nachträglich eingebaut wird Barrierefreiheit teuer | Vorschlag |
| D28 | 30.11.2026 | Bauphysik einordnen: Bauteileigenschaften (Wandaufbau, Dämmung, Fenstertyp) im Kern; Raumklima-Paket mit Taupunkt und Lüftungshinweis (Priorität 2); Verbrauch von Wärme, Strom und Wasser über Pakete; Wärmebrücken nur per Import (Thermografie, Gutachten); keine normgerechte Berechnung, keine Strömungssimulation | Anzeigen und Verorten hilft allen Personas; normgerechte Rechnung und CFD sind Sache von Energieberatern und Fachsoftware | Vorschlag |
| D27 | 30.11.2026 | Modell hält sich selbst aktuell: neue Geräte werden aus der Plattform vorgeschlagen, Möbel und Umbauten als Änderung mit Datum erfasst, jede Fassung versioniert und wiederherstellbar | ein veraltetes Modell verliert Vertrauen; Versionen machen Umbauten nachvollziehbar | Vorschlag |
| D26 | 30.11.2026 | Übergabe und Vermieter: Auszug = Export von Gebäude- und Wohnungsmodell als Datei, Haushaltsebene wird gelöscht; Vermieter bieten den Zwilling als Service an, indem sie die Datei weitergeben, ohne gemeinsame Installation oder Datenbank | Nachmieter starten nicht bei null; Mieterdaten bleiben beim Haushalt; keine Cloud nötig | Vorschlag |
| D25 | 30.11.2026 | Modell in drei Ebenen: Gebäude, Wohnung, Haushalt; eine Installation je Haushalt | beantwortet Mehrfamilienhaus, Auszug und Vermieter mit einem Modell; trennt Haus von Bewohnerdaten | Vorschlag |
| D24 | 30.11.2026 | Hausgedächtnis zusammen mit Ablago: Ablago verwaltet Dokumente, Fristen und Umbauunterlagen, DomusVox verknüpft sie mit Ort und Zustand im Haus; Anbindung als Integrationspaket über die Ablago-Schnittstelle, nur lesend | keine doppelte Dokumentenablage; beide Projekte lokal, offen, ohne Abo; Ablago-Schnittstelle noch zu prüfen | Vorschlag |
| D23 | 30.11.2026 | Einrichtungs-Import über Sweet Home 3D statt Planner 5D (B8) | Planner 5D hat laut Marktanalyse keinen verlässlichen Export | Vorschlag |
| D22 | 30.11.2026 | Kein eigener Alexa-Skill und keine Google-Assistant-Action | Alexa-Skills brauchen einen öffentlichen Cloud-Dienst; Google hat Conversational Actions 2023 eingestellt | Vorschlag |
| D21 | 30.11.2026 | Sprachassistenten nur für den Hauszustand: Matter-Paket mit virtuellen Sensoren für Apple Home, Alexa und Google; Siri-Kurzbefehle über lokale API. Gerätesteuerung per Sprache bleibt bei der Plattform | ein lokaler Weg für alle drei; Plattformen bringen Geräte schon über Matter-Brücken dorthin | Vorschlag |
| D20 | 30.11.2026 | Schlanke lokale Benutzerverwaltung im Kern: Rollen (Verwalter, Bewohner, Kind, Gast), gekoppelte Geräte, zeitlich begrenzte Gastzugänge, eng begrenzte und widerrufbare API-Schlüssel; keine Konten bei uns | Gastmodus und Kinderrechte systemneutral und sicher; Mara und Renate müssen sich nie anmelden | Vorschlag |
| D19 | 30.11.2026 | Vision: „Homes speak human. Everyone, everywhere, can read, understand and shape the place they live in.“ | bewusst großer Anspruch; die Mission bleibt das greifbare Gegenstück | Festgelegt |
| D18 | 30.11.2026 | Lizenz Apache-2.0 | maximale Verbreitung und einfache Beteiligung, ausdrückliche Patentlizenz; gleich wie beim Schwesterprojekt Ablago | Festgelegt |
| D17 | 30.11.2026 | Home Assistant als erstes Integrationspaket, Homey als zweites | größte Verbreitung bei Bastlern | Vorschlag |
| D16 | 30.11.2026 | 2D-Grundriss zuerst, 3D-Ansicht später als Paket | schneller Nutzen für Mara; 3D ist laut Marktanalyse kein Alleinstellungsmerkmal | Vorschlag |
| D15 | 30.11.2026 | Onboarding ist der Weg, der Flur-Check bleibt das Produkt; kein freier 3D-Editor | erst laufendes Tablet, dann Verfeinerung | Vorschlag |
| D14 | 30.11.2026 | Scan- und Planungs-Apps (Polycam, Sweet Home 3D, RoomPlan) anbinden statt eigenen Scanner oder Einrichtungsplaner bauen | spezialisierte Werkzeuge können das besser; Fokus bleibt auf dem Zwilling | Vorschlag |
| D13 | 30.11.2026 | Abgrenzung: keine eigene Geräteintegration, Automationen, Alarmanlage, Cloud | siehe Kapitel [Abgrenzung im Überblick](01-overview.md#abgrenzung-was-wir-bewusst-nicht-bauen) | Vorschlag |
| D12 | 30.11.2026 | Projektname housetwin (abgelöst durch D32) | englisch, deckt den ganzen Umfang, keine Kollision gefunden; Domains und Marke noch zu prüfen | Vorschlag |
| D11 | 30.11.2026 | Konzept in acht Teile gegliedert, später als `docs/` im Repo | Konzept wächst; neue Mitwirkende brauchen einen kurzen Einstieg | Festgelegt |
| D10 | 30.11.2026 | Drei Schichten (Datengrundlage, Integrationen, Präsentation), je Kern und nachladbare Pakete | Kern für Mara und Renate, Pakete für Ben | Festgelegt |
| D9 | 30.11.2026 | Integrationen systemneutral: Home Assistant, Homey und andere als gleichberechtigte Pakete | Nutzer haben unterschiedliche Plattformen | Festgelegt |
| D8 | 30.11.2026 | Geführtes Onboarding vom Äußeren zum Inneren (Adresse, öffentliche Daten, eigener Bereich, Räume, Ausstattung, Smart Home) | der Einstieg entscheidet über die Annahme | Festgelegt |
| D7 | 30.11.2026 | Fokus-Persona 65+ (Renate) und deutschsprachige IT-Laiin (Mara) | Maßstab für Einstieg und Alltag | Festgelegt |
| D6 | 30.11.2026 | Projektname, Code und Handbuch auf Englisch; Deutsch als erste weitere Sprache; interne Abstimmung auf Deutsch | internationale Community, deutschsprachige Nutzer | Festgelegt |
| D5 | 30.11.2026 | Drei Blickwinkel: Qualität, Sicherheit (primär rückblickend), Entwicklung | schnelle Entwicklung mit Qualität und Absicherung | Festgelegt |
| D4 | 30.11.2026 | Handbuch als Nebenprodukt, immer aktuell mit Screenshots; Ziel: kein Handbuch nötig | Benutzerführung statt Anleitung | Festgelegt |
| D3 | 30.11.2026 | Niemals personenbezogene Daten im Projekt; automatische Schutzmaßnahmen in der CI | öffentliches Repo, private Hausdaten | Festgelegt |
| D2 | 30.11.2026 | Release early, release often; GitHub Actions maximal nutzen | schnelles Feedback, wenig Handarbeit | Festgelegt |
| D1 | 30.11.2026 | Open Source als öffentliches GitHub-Repo, Zielbild Tablet im Flur | gemeinsame Entwicklung, Nachnutzung | Festgelegt |

## Anhang zu D12: Namensprüfung

| Name | Aussprache international | Passt zum Umfang | Kollisionen | Urteil |
| --- | --- | --- | --- | --- |
| **DomusVox** (festgelegt) | lateinisch, auf Deutsch und Englisch gleich gesprochen | ja: Haus und Stimme, passt zu „Homes speak human“ | TMview ohne Treffer; Domain wird später registriert | festgelegt (D32) |
| **housetwin** (frühere Empfehlung) | einfach, zwei bekannte Wörter | ja: „digital twin“ ist der etablierte Fachbegriff | kein Produkt und kein Repo dieses Namens gefunden | beschreibend, gut auffindbar; als Marke schwächer, weil generisch |
| hallglance | einfach | nur der Flur-Check | „Glance“ im Smart-Home-Umfeld belegt, u. a. eine [Wandtablet-App für Homey](https://community.homey.app/t/anyone-interested-in-my-glance-wall-mounted-ipad-app/86029.md) | gut als Name der Flur-Ansicht, zu eng für das Projekt |
| homeglance | einfach | wie hallglance | [HomeGlance](https://gethomeglance-com.pages.dev/) existiert als App | ausgeschieden |
| hallwaytwin | einfach, aber lang | eng an den Flur gebunden | keine gefunden | zweite Wahl |
| dwelltwin | „dwell“ für Nicht-Muttersprachler ungeläufig | ja | keine gefunden | erklärungsbedürftig |

Geprüft am 30.11.2026: GitHub-Suche, npm und PyPI (alle frei), Websuche nach gleichnamigen Produkten. Offen: Domains und Markenrecherche (DPMA, EUIPO). Die Flur-Ansicht soll in der Oberfläche „Hallway View“ bzw. „Flurblick“ heißen.
