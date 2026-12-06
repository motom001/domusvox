# Personas und Anwendungsfälle

Jedes Feature verweist auf eine Persona und einen Anwendungsfall aus diesem Teil. Alle Personas sind frei erfunden.

## Personas

Elf Personas decken die Menschen im Haus (Nutzung), den Vermieter und den Architekten (Bereitstellung) und die Menschen hinter dem Projekt (Community) ab. Zwei Fokus-Personas prüfen jedes Feature: Mara für den Alltag am Tablet, Renate für den Einstieg. Jonas und Selin prüfen jedes Feature zusätzlich auf Barrierefreiheit: Nicht jeder Mensch kann sehen oder hören.

![Neun Personas prüfen jedes Feature: Mara, Renate, Lio, Greta, Jonas, Selin, Ben, Viktor und Pia (fiktiv, einheitlicher Illustrationsstil; Arne, der Architekt, ist noch nicht gezeichnet)](../assets/personas/personas-overview-de.svg)

| Persona | Rolle | Sprache | Technikaffinität | Kernbedürfnis | Ausschlusskriterium |
| --- | --- | --- | --- | --- | --- |
| **Mara, die Mitbewohnerin** (Fokus Alltag) | lebt im Haus, nutzt das Tablet täglich im Vorbeigehen | nur Deutsch | IT-Laiin | „Ist alles zu, kann ich los?“ in 3 Sekunden | ein englisches Wort, Fachbegriffe, langes Suchen |
| **Renate, 68, die Neugierige** (Fokus Einstieg) | Rentnerin, Eigenheim, will ihr Haus selbst digital abbilden und verstehen | Deutsch, etwas Englisch | gering, aber lernwillig | in Ruhe und ohne fremde Hilfe durchs Onboarding kommen, Erfolgserlebnisse | kleine Schrift, Zeitdruck, Fehler ohne Weg zurück |
| **Ben, der Bastler** | betreibt sein Smart-Home-System, richtet den Zwilling ein, irgendwo in Europa | Englisch | hoch | sein Haus schnell und korrekt abbilden, ohne zu programmieren | Konfiguration nur per Code |
| **Lio, das Kind** (10 Jahre) | nutzt das Tablet gelegentlich | Deutsch | mittel, verspielt | Licht im eigenen Zimmer, sehen ob jemand da ist | kann Wichtiges versehentlich verstellen |
| **Greta, der Gast** | Besuch, Babysitter, Haussitterin | beliebig | unbekannt | Licht und Heizung finden, ohne zu fragen | sieht private Infos der Bewohner |
| **Pia, die Beitragende** | Entwicklerin aus der Community oder Mitmaintainer | Englisch | hoch | schnell verstehen, lokal starten, sicher beitragen | Setup dauert länger als 15 Minuten |
| **Viktor, der Vermieter** | besitzt ein kleines Mehrfamilienhaus mit vier Wohnungen, stellt den Zwilling seinen Mietern als Service bereit | Deutsch | mittel | Mieterwechsel ohne Aufwand, Gebäude und Energie im Blick, Wohnungen attraktiver machen | Mehraufwand je Wohnung, Streit um Datenschutz, Verdacht auf Überwachung der Mieter |
| **Arne, der Architekt** | externer Architekt mit kleinem Büro; bekommt einen Auftrag von einer Privatperson oder einem kleinen Unternehmen (oft Neubau oder Umbau) und liefert fertige Pläne aus seinem Standard-CAD-Programm (IFC, DWG/DXF, PDF) | Deutsch, Fachsprache, etwas Englisch | hoch im CAD-Programm, gering beim Smart Home | seinen Plan übergeben, ohne ihn nachzuzeichnen, Änderungen in einem Format zurückbekommen, das sein Programm liest, sehen, dass das Modell den Standards folgt, die er kennt | Daten gehen beim Hin- oder Rückweg verloren, ein Eigenformat, wo es einen Standard gibt, Handeingabe von Dingen, die amtliche Quellen schon liefern |
| **Klaus, der Pflege braucht** (Fokus barrierefreier Umbau) | 76, sitzt seit einem Schlaganfall im Rollstuhl; seine Tochter Sabine plant mit ihm und einem Handwerker den Umbau seiner Wohnung | Deutsch | gering (Klaus), mittel (Sabine) | herausfinden, was sich ändern muss, damit er zu Hause bleiben kann (breitere Türen, bodengleiche Dusche, Treppenlift), und in welcher Reihenfolge | Regeln, die niemand erklärt, ein Plan, der das echte Haus nicht kennt, Änderungen, die man nicht zurücknehmen kann |
| **Jonas, der Blinde** (Fokus Barrierefreiheit) | lebt im Haus, seit Geburt blind, nutzt Smartphone und Tablet mit Screenreader (VoiceOver, TalkBack) und Sprachassistent | Deutsch | mittel, sehr geübt mit Screenreader | den Zustand des Hauses hören statt sehen: „Ist alles zu, brennt irgendwo Licht?“ | Bedienung nur über Bild oder Grundriss, unbeschriftete Schaltflächen, Information nur über Farbe |
| **Selin, die Gehörlose** (Fokus Barrierefreiheit) | lebt im Haus, gehörlos seit der Kindheit, verlässt sich auf Licht- und Vibrationssignale | Deutsche Gebärdensprache, Schriftdeutsch als Zweitsprache | mittel | Klingel, Rauchmelder oder fertige Waschmaschine sehen und spüren statt hören | Hinweise nur als Ton, lange verschachtelte Texte, Videos ohne Untertitel |

**Was daraus folgt**

- **Mara:** Jeder Text der Oberfläche ist von Anfang an übersetzbar. Eine deutsche Oberfläche ohne englische Reste ist ein Release-Kriterium, automatisch geprüft in der CI.
- **Renate:** Große Schrift und Bedienelemente, hoher Kontrast, ein Schritt pro Bildschirm, jederzeit „Zurück“ und „Später weitermachen“, Fortschritt sichtbar. Sie ist der Maßstab für das Onboarding.
- **Ben und Pia:** Code, Issues, Handbuch und Diskussionen auf Englisch, damit die internationale Community mitarbeiten kann.
- **Viktor:** Das Modell braucht Ebenen. Gebäude und Wohnung gehören dem Vermieter und gehen beim Auszug an den Nachmieter; Möbel, eigene Geräte, Verläufe und Dokumente gehören dem Haushalt und werden beim Auszug gelöscht oder mitgenommen. Viktor sieht nie Daten seiner Mieter ohne deren Zustimmung.
- **Arne:** Standards gehen vor eigenen Erfindungen: IFC und IFCX für den Austausch, Begriffe aus bSDD, IDS für das, was eine Übergabe enthalten muss, amtliche Daten statt Handeingabe. Jeder Fachbegriff, den er benutzt, hat in der App ein einfaches Wort und im [Glossar](../guides/glossary.md), später im Handbuch für Architekten, eine Zeile, die zwischen beiden übersetzt („Häuser sprechen Menschensprache“). Nichts, was er übergibt, geht stillschweigend verloren: Was DomusVox nicht übernimmt, wird aufgelistet.
- **Klaus:** Ein Umbau ist ein Zweig des Hauses: Der aufgenommene Stand bleibt, der geplante liegt daneben. Ein Regelpaket (z. B. barrierefreies Wohnen nach DIN 18040-2) wird zur Checkliste mit einem Vorschlag je Punkt, etwa zu welcher Seite sich eine Tür verbreitern lässt oder welche Dusche passt. Ein Hinweis, nie ein Verbot. Vorher und Nachher lassen sich vergleichen und an Handwerker oder Architekt weitergeben.

## Anwendungsfälle

**Format.** Jeden Anwendungsfall und jedes Issue schreiben wir aus Sicht einer Persona, in einer von zwei Formen:

- **Als** <Persona> **wünsche ich mir** <...>, **damit ich** <...>.
- **Als** <Persona> **habe ich** <Bedarf oder Problem>, **damit ich** <...>, **und dabei ist mir** <...> **wichtig**.

Die Tabelle unten ist die Kurzform; die Issue-Vorlagen fragen den ganzen Satz ab (D33).

Priorisiert nach Release: **P1** = erstes Release, **P2** = kurz danach, **P3** = später. Jede Zeile ist ein Kandidat für ein GitHub-Issue. Die Spalte Schicht verweist auf die [Architektur](05-architecture.md).

| ID | Persona | Anwendungsfall | Schicht | Prio |
| --- | --- | --- | --- | --- |
| A1 | Mara | Beim Verlassen sehen, ob Fenster/Türen offen und Lichter an sind | Präsentation | P1 |
| A2 | Mara | Licht oder Rollladen eines Raums durch Antippen im Grundriss schalten | Präsentation | P1 |
| A3 | Mara | Szene „Haus verlassen“ auslösen, mit Liste was noch offen ist | Präsentation | P2 |
| A4 | Mara | Hinweis bekommen, der Handlung braucht (Regen + Fenster offen, Waschmaschine fertig) | Integrationen | P2 |
| A5 | Mara | Energieverbrauch und PV-Ertrag des Tages auf einen Blick | Integrationen | P2 |
| R1 | Renate | Onboarding im eigenen Tempo: unterbrechen, später fortsetzen, jeden Schritt zurücknehmen | Datengrundlage | P1 |
| R2 | Renate | Einen Raum mit dem iPhone scannen, Schritt für Schritt in Bild und Text angeleitet | Datengrundlage | P2 |
| R3 | Renate | Große Schrift und hoher Kontrast, ohne in Einstellungen suchen zu müssen | Präsentation | P1 |
| B1 | Ben | Den Zwilling mit dem Smart-Home-System verbinden (zuerst Homey, dann Home Assistant, MQTT u. a.) | Integrationen | P1 |
| B2 | Ben | Grundriss hochladen oder zeichnen und Räume definieren | Datengrundlage | P1 |
| B3 | Ben | Geräte per Drag & Drop Räumen zuordnen, mit Vorschlag aus den Bereichen des Smart-Home-Systems | Integrationen | P1 |
| B4 | Ben | Tablet als Kiosk einrichten (Vollbild, Bildschirm aus bei Abwesenheit) | Präsentation | P2 |
| B5 | Ben | Update einspielen, ohne seine Konfiguration zu verlieren | Betrieb | P2 |
| B6 | Ben | Von 2D-Grundriss auf 3D-Modell wechseln | Präsentation | P3 |
| B7 | Ben, Renate | Vorhandenen Scan aus einer Scan-App wie Polycam importieren (z. B. USDZ, glTF, OBJ, Grundriss als Bild/DXF) | Datengrundlage | P2 |
| B8 | Ben, Renate | Einrichtung aus einer Planungs-App wie Sweet Home 3D übernehmen statt sie neu anzulegen (Planner 5D hat laut [Marktanalyse](06-market-analysis.md) keinen verlässlichen Export) | Datengrundlage | P3 |
| L1 | Lio | Nur freigegebene Geräte bedienen (eigenes Zimmer), Rest nur ansehen | Präsentation | P2 |
| G1 | Greta | Gastmodus: Basisfunktionen ohne Verläufe, Anwesenheit oder Kameras | Präsentation | P2 |
| C1 | Pia | Repo klonen und mit Demo-Haus in einem Befehl lokal starten | Betrieb | P1 |
| C2 | Pia | Pull Request stellen, der automatisch auf Tests, Lint, Secrets und PII geprüft wird | Betrieb | P1 |
| C3 | Pia | Handbuch-Screenshots (Englisch und Deutsch) werden bei jedem Release automatisch neu erzeugt | Betrieb | P2 |
| G2 | Greta, Ben | Gastzugang per QR-Code oder Link, zeitlich begrenzt und jederzeit widerrufbar | Präsentation | P2 |
| B9 | Ben | Zugänge verwalten: Geräte koppeln, Rollen vergeben, API-Schlüssel mit engem Umfang erzeugen und widerrufen | Integrationen | P1 |
| A6 | Mara, Renate | Per Sprache fragen „Ist das Haus bereit?“ (Siri, Alexa, Google) und eine Antwort bekommen | Präsentation | P2 |
| A7 | Mara | Fällige Fristen aus Ablago in der Statuszeile sehen („Wartung Heizung in 2 Wochen“) | Integrationen | P2 |
| R4 | Renate | Gerät im Grundriss antippen und Handbuch, Garantie und Rechnung aus Ablago öffnen | Präsentation | P2 |
| B10 | Ben | Geräte und Räume mit Ablago-Mappen verknüpfen, mit Vorschlägen anhand der Namen | Integrationen | P2 |
| B11 | Ben, Renate | Umbau dokumentieren: betroffene Räume markieren, Grundriss vorher/nachher, Unterlagen aus der Ablago-Umbaumappe in der Hauschronik | Datengrundlage | P3 |
| G3 | Greta | Freigegebene Bedienungsanleitungen sehen (z. B. Heizung, Waschmaschine), aber keine privaten Dokumente | Präsentation | P3 |
| U1 | Ben, Renate | Neues Gerät taucht im Smart-Home-System auf: der Zwilling fragt „Wo steht es?“ und man setzt es mit einem Tipp in den Raum | Integrationen | P1 |
| U2 | Ben | Gerät verschwindet oder antwortet lange nicht: Hinweis „entfernt oder defekt?“ statt falschem Zustand im Grundriss | Integrationen | P2 |
| U3 | Renate | Neues Möbel hinzufügen oder umstellen: einzelnen Raum neu scannen oder Möbel per Ziehen platzieren, der Rest des Modells bleibt | Datengrundlage | P3 |
| U4 | Ben, Viktor | Umbau als neue Modellversion: Grundriss vorher bleibt in der Hauschronik, nachher wird aktiv (ergänzt B11) | Datengrundlage | P3 |
| V1 | Viktor | Gebäude- und Wohnungsmodell (Wände, Fenster, Heizung, Zähler, Einbauten) einmal erstellen und je Wohnung als Paket an Mieter weitergeben | Datengrundlage | P3 |
| V2 | Mara, Viktor | Beim Auszug: Übergabe-Assistent löscht alles Persönliche (Möbel, eigene Geräte, Verläufe, Rollen, Dokument-Verknüpfungen) und übergibt Gebäude- und Wohnungsebene an den Nachmieter | Datengrundlage | P3 |
| V3 | Viktor | Gebäudewerte sehen (Gemeinschaftszähler, Heizanlage, Treppenhaus), Verbräuche einzelner Wohnungen nur mit Zustimmung der Mieter | Integrationen | P3 |
| E1 | Mara, Viktor | Wärme-, Strom- und Wasserverbrauch je Tag, Raum oder Wohnung sehen, mit Vergleich zum Vormonat | Integrationen | P2 |
| E2 | Mara, Renate | Lüftungsempfehlung: „Bad jetzt 10 Minuten lüften“, berechnet aus Temperatur, Luftfeuchte und Taupunkt (Schimmelrisiko) | Präsentation | P2 |
| E3 | Viktor, Ben | Bauteile beschreiben: Wandaufbau und Dämmung, Fenstertyp und Verglasung, z. B. aus Energieausweis oder Bauunterlagen | Datengrundlage | P3 |
| E4 | Viktor, Ben | Schwachstellen sehen: Thermografie-Bilder oder Gutachten zu Wärmebrücken am Bauteil im Modell verorten; kalte Ecken aus Sensordaten markieren | Datengrundlage | P3 |
| Z1 | Jonas | Hauszustand mit Screenreader lesen: Statuszeile und jeder Raum als beschriftete Liste in sinnvoller Reihenfolge; der Grundriss hat immer eine Textalternative | Präsentation | P1 |
| Z2 | Renate, Jonas, Lio | Bedienen ohne Feinmotorik und ohne Zeitdruck: große Tippflächen, keine Wischgesten nötig, keine Zeitlimits, alles auch per Tastatur oder Schaltersteuerung | Präsentation | P1 |
| Z3 | Jonas, Mara | Gesprochener Status auf Tipp oder per Sprachassistent („Alle Fenster zu, Licht im Bad an“), Sprachausgabe lokal auf dem Tablet | Präsentation | P2 |
| Z4 | Selin | Töne sichtbar machen: Klingel, Rauchmelder, Wasseralarm oder fertige Waschmaschine als Blinken am Tablet, Lichtsignal im Haus und Vibration am Handy | Integrationen | P2 |
| Z5 | Selin, Renate, Lio | Einfache Sprache und Symbole, auf Wunsch umschaltbar; kurze Sätze, ein Gedanke pro Hinweis | Präsentation | P2 |
| Z6 | Jonas | Onboarding vollständig mit Screenreader: Adresse eingeben, Wohnung aus einer Liste wählen statt auf der Karte zu zeichnen, Räume per Name und Größe anlegen | Datengrundlage | P2 |
| AR1 | Arne, Renate | Einen Plan aus dem CAD-Programm des Architekten übernehmen (jetzt IFC, später IFCX); DomusVox listet auf, was übernommen wurde und was nicht | Datengrundlage | P3 |
| AR2 | Arne | Das geänderte Haus als IFC mit denselben Bauteil-IDs zurückbekommen, damit der nächste Planstand darauf aufbaut | Datengrundlage | P3 |
| AR3 | Arne, Ben | Seine Fachbegriffe in einem Handbuch für Architekten finden: welches einfache Wort DomusVox für welchen Begriff nutzt und welcher Standard dahintersteht | Betrieb | P2 |
| AR4 | Arne, Viktor | Eine Übergabe vor dem Versand gegen eine Anforderungsliste (IDS) prüfen und in einfachen Worten sehen, was noch fehlt | Datengrundlage | P3 |
| K1 | Klaus | Einen barrierefreien Umbau als Zweig des aufgenommenen Hauses beginnen und eine Checkliste aus einem Regelpaket abarbeiten (Türbreiten, Bewegungsflächen, Schwellen), je Punkt mit Vorschlag | Datengrundlage | P3 |
| K2 | Klaus, Renate | Objekte gegen barrierefreie tauschen (Duschwanne gegen bodengleiche Dusche, Haltegriffe, erhöhtes WC) und sehen, ob der Platz reicht | Datengrundlage | P3 |
| K3 | Renate, Klaus | Einer Treppenlift-Firma genau den Ausschnitt geben, den sie braucht: die Treppe mit Stufenzahl, Steigung und Auftritt, Breite, Wendelung, den verbundenen Geschossen und dem freien Platz oben und unten, als Standarddatei (IFC, später IFCX), ohne sonst etwas aus dem Haus | Datengrundlage | P3 |

![Vier Szenen im Flur zu den Anwendungsfällen A1, Z3, Z4 und R1](../assets/scenes/scenes-a1-z3-z4-r1-de.svg)

Die Szenen zeigen Anwendungsfälle so, wie Personas sie erleben. Im Repo liegen Personas und Szenen als SVG unter `docs/assets/`, im selben schlichten Stil, ohne Fotos und ohne echte Personen. Weitere Szenen entstehen mit jedem neuen Anwendungsfall *(Annahme)*.

**Vorschlag Release 0.1:** A1, A2, R1, R3, B1, B2, B3, B9, C1, C2, U1, Z1, Z2. Damit steht ein 2D-Grundriss mit Live-Zuständen und Schalten, verbunden mit Home Assistant, plus sichere Beitragswege von Tag eins an.

*(Frage)* Ist 2D zuerst und 3D später für dich in Ordnung?
