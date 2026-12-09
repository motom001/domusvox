# Pakete und die Registry

DomusVox bleibt im Kern klein; Möbel, Bauelemente, Materialien, Datenquellen und Smart-Home-Anbindungen kommen als **Pakete**. Dieses Kapitel beschreibt, was ein Paket ist, wie es aufgebaut ist, woher Pakete kommen (die **domusvox-registry**), wie die Werkbank sie installiert und welche offenen Kataloge wir nachnutzen können (Entscheidung D50).

Der Plan folgt bewusst dem Paketsystem von Ablago (gleicher Entwickler, dort seit Ablago 0.63 im Einsatz): ein Registry-Repository, ein statischer Katalog mit Prüfsummen je Archiv, ein Herausgeber je Paket und die Installation unter **Werkbank → Versionen und Pakete**; die Signatur des Katalogs folgt in einem zweiten Schritt, wie bei Ablago. Wo DomusVox abweicht, sagt das Kapitel warum.

## Was in Pakete gehört

| Art | Bringt | Code | Beispiele |
| --- | --- | --- | --- |
| **Grundpaket** | die Grundelemente, die jedes Zuhause braucht; immer installiert, jedes andere Inhaltspaket darf davon abhängen | nein | `basis`: Tür, Fenster, Durchgang, die Kategorien des Raumscans als einfache Blöcke |
| **Elementpakete** | Bauelemente mit Platzierungsregeln | nein | `elements`: Kamin, Treppe, Heizkörper, Einbauküchenzeile |
| **Möbelpakete** | Möbel als Elemente mit 2D-Symbol und 3D-Modell | nein | `furniture_kenney`, `furniture_kaykit` |
| **Materialpakete** | Boden-, Wand- und Arbeitsplattenmaterial (Texturen mit Größe in Metern) | nein | `materials_ambientcg` |
| **Stile** | ein Aussehen für Plan und 3D (Farben, Linien, Licht) | nein | die Stile aus #112 später als Pakete |
| **Sprachen** | Oberflächentexte und Elementnamen in einer weiteren Sprache | nein | `language.fr` |
| **Ergänzungen** | erweitern genau ein anderes Paket (mehr Farben, weitere Sprachen für seine Elemente) | nein | `furniture_kenney.colours` |
| **Funktionspakete** | Datenquellen, Integrationen, Ansichten und Ebenen | ja | `osm`, `sachsen`, `open_meteo`, `homey`, `homeassistant` |

Zwei Regeln halten Pakete auseinander, wie bei Ablago:

- **Ein Elementtyp lebt in genau einem Paket.** Andere verweisen darauf als `paket:schlüssel` (z. B. `basis:door`) und nennen das Paket als Abhängigkeit.
- **Das Haus hängt nie von einem Paket ab, um angezeigt zu werden.** Ein platziertes Stück behält seine Grundfläche und Höhe im Hausmodell (wie heute `Furniture`). Fehlt sein Paket oder wird es entfernt, zeichnet DomusVox einen einfachen Block an seiner Stelle und sagt, welches Paket mehr zeigen würde. Übergabedateien (D26) bleiben überall lesbar.

Renate liest nie das Wort „Paket“ (Architekturregel 2): Der Einrichtungsassistent bietet „Möbel als einfache Formen“ oder „Möbel mit Holzoptik“ an; nur die Werkbank zeigt Pakete beim Namen, für Ben.

## Elemente und Platzierungsregeln

Jedes Element in einem Inhaltspaket wird gleich beschrieben, damit der Elemente-Vorrat (#164) alle zeigen und richtig platzieren kann.

| Eigenschaft | Bedeutung |
| --- | --- |
| `key` | stabil im Paket, nie umbenannt (Liste für Umbenennungen wie bei Ablago) |
| `category` | eine aus einer festen Liste (Sitzen, Tisch, Bett, Stauraum, Küche, Bad, Gerät, Heizung, Tür, Fenster, Treppe …); die Kategorien des Raumscans lassen sich darauf abbilden |
| `names` | Name je Sprache plus eine kurze gesprochene Beschreibung für Screenreader („Sofa für drei, 2,2 Meter breit“) |
| `size` | Standardmaß Breite × Tiefe × Höhe in Metern, mit erlaubtem Bereich je Seite, falls es sich anpassen lässt |
| `placement` | eine Regel aus der Liste unten |
| `clearance` | Flächen, die frei bleiben müssen, z. B. der Schwenkbereich einer Tür, die Front eines Backofens, Sitzraum am Tisch |
| `symbol` | 2D-Plansymbol als eingeschränktes SVG (nur Pfade und Formen, keine Skripte, keine Links, kein Text) |
| `model`, `modelDetailed`, `modelFit` | optional ein 3D-Modell als glTF-Binärdatei (`.glb`), leicht genug fürs Tablet, optional ein detailliertes für den Desktop, und ob es sich auf die gewählte Größe streckt oder seine Proportionen behält; Meter, Y nach oben, Ursprung in der Mitte der Grundfläche auf dem Boden, Vorderseite Richtung +Z. Ohne Modell zeichnet die 3D-Ansicht einen Block in der Größe `size` |
| `scanCategories` | RoomPlan-Kategorien, für die das Element stehen kann, z. B. `sofa`, damit aus einem gescannten Block ein Modell werden kann (siehe „Blöcke gegen Modelle tauschen“) |
| `variants` | Ausführungen, die sich nur im Aussehen unterscheiden, mit je einem Modell, z. B. Schrank mit geschlossenen, Spiegel- oder Glasfronten; die erste ist der Standard. Ein platziertes Stück merkt sich seine `variant` |
| `colours` | Teile, deren Farbe man wählt, z. B. `body` (Korpus) und `front` (Fronten); die Farbfläche ist ein Materialname in den Modellen, die erste Option ist der Standard. Ein platziertes Stück merkt sich seine `colours` (Fläche → Option) |
| `optional` | Teile, die man ein- oder ausschaltet, z. B. die Rückenlehne eines Barhockers; der Knoten ist ein Knoten in jedem Modell, `on` sagt, ob er beim Platzieren zu sehen ist. Ein platziertes Stück merkt sich seine `parts` (Knoten → an) (#237) |
| `licence`, `attribution` | SPDX-Kennung und Namensnennung, je Element, wo sie vom Paket abweicht |
| `products` | optional: GTIN/EAN-Nummern und Produktnamen, für die das Element steht (#46) |

**Platzierungsregeln** (aus #164):

| Regel | Verhält sich wie | Beispiele |
| --- | --- | --- |
| `in-wall` | sitzt in einer Wand, rastet an der nächsten Wand ein, nie frei | Tür, Fenster, Durchgang |
| `at-wall` | steht mit dem Rücken an einer Wand, wahlweise mit Abstand | Schrank, Küchenzeile, Heizkörper, Kamin an der Wand |
| `free` | steht irgendwo und dreht sich frei | Tisch, Sessel, freistehender Kamin |
| `under` | passt unter ein anderes Element (genannte Kategorien) | Stuhl unter Tisch, Waschmaschine unter Arbeitsplatte |
| `on` | steht auf einem anderen Element | Mikrowelle auf Arbeitsplatte, Lampe auf Beistelltisch |
| `ceiling` | hängt an der Decke | Deckenlampe, Rauchmelder |

Platzierungsregeln sind Daten, kein Code; der Editor im Kern wertet sie aus. Ein Paket kann also nie ändern, wie Platzieren funktioniert, nur was platziert wird.

## Paketformat

Ein Ordner je Paket, gleich in der Registry und als hochgeladenes Archiv (`<id>-<version>.zip`):

```text
furniture_kenney/
  manifest.json        Pflicht
  elements.json        Elementtypen (Schema oben)
  symbols/             2D-Symbole, SVG
  models/              3D-Modelle, GLB
  texts/de.json        Namen und Beschreibungen je Sprache (Englisch in elements.json)
  README.md            was es bringt, mit Bildschirmfotos
  LICENSE              Lizenztext(e)
  CHANGELOG.md         Änderungen je Version
  tests/expected.json  was nach der Installation da sein muss
```

DomusVox nutzt JSON (mit veröffentlichtem JSON-Schema, wie das Hausmodell) statt Ablagos YAML: Hausmodell, Kern und Browser sprechen schon JSON, und der Browser kann es ohne weiteren Parser prüfen.

```json
{
  "schema": 1,
  "id": "furniture_kenney",
  "publisher": "domusvox",
  "kind": "furniture",
  "version": "1.0.0",
  "name": { "en": "Furniture, low poly", "de": "Möbel, schlicht" },
  "description": { "en": "About 140 pieces of furniture in a simple, friendly look." },
  "licence": "CC0-1.0",
  "authors": [{ "name": "Kenney", "url": "https://kenney.nl" }],
  "domusvox": ">=0.6.0",
  "dependencies": { "basis": ">=1.0.0" },
  "extends": null,
  "content": { "elements": "elements.json" },
  "network": [],
  "regions": ["*"],
  "size": { "download": 4200000, "unpacked": 9800000 }
}
```

- **`schema`** ist Pflicht; ein anderer Wert wird abgelehnt. **Unbekannte Felder werden ignoriert**, damit neue optionale Felder ältere DomusVox-Versionen nie brechen (wie bei Ablago).
- **`id`**: Kleinbuchstaben, Ziffern und `_`, 2 bis 40 Zeichen; ein Punkt kennzeichnet eine Ergänzung (`furniture_kenney.colours`, dann nennt `extends` das Hauptpaket).
- **`publisher`**: wer es herausgibt. Offizielle Pakete tragen `domusvox`, andere eine umgekehrte Domain (`org.example`). Dieselbe id von einem anderen Herausgeber wird nie als Update angenommen. Sobald das Projekt eine Domain hat, wird `domusvox` zu dieser umgekehrten Domain.
- **`network`**: die Adressen, mit denen ein Paket spricht; leer bei Inhaltspaketen. Das zeigt die Werkbank als „sendet Daten an …“ (Architekturregel 4).
- **`regions`**: wie in D45 für Datenquellen (`*`, `DE`, `DE-SN`).
- **`topics`** (optional, höchstens 3): Themen, die das Paket mitbringt, je mit `id`, `name` und `about` auf Englisch und Deutsch und den `trades`, `lineKinds`, `catalogCategories`, `views` und `barControls`, die es schaltet ([Themen](20-topics.de.md)). Das Paket `garden` bringt das Thema Garten mit (#494).
- **Funktionspakete** nennen zusätzlich ihr Einstiegsmodul und die Kern-Schnittstelle, die sie umsetzen (`SiteSource`, `Integration`, später `Layer`); sie erscheinen außerdem für Entwickler auf npm unter `@domusvox/*`.

### Versionen

- Pakete folgen SemVer. Elementschlüssel gehören zur öffentlichen Schnittstelle: Ein Schlüssel zu entfernen oder umzubenennen ist eine Hauptversion, mit einer `replaces`-Liste, damit platzierte Stücke zum neuen Schlüssel wandern.
- `domusvox` nennt den Bereich der DomusVox-Versionen, den das Paket braucht; die Werkbank bietet nur passende Versionen an.
- Updates fügen nur hinzu oder ändern; ein Update löscht nie Stücke aus dem Haus. Ein entferntes Paket hinterlässt Blöcke (siehe oben).

## Woher Pakete kommen: die Registry

| Variante | So funktioniert es | Dafür | Dagegen |
| --- | --- | --- | --- |
| **A: npm-Scope `@domusvox`** | jedes Paket ist ein npm-Paket; DomusVox installiert von npm | mit Trusted Publishing und Provenance schon eingerichtet; Entwickler kennen es | braucht Node und einen Server zum Installieren, nicht aus der Browser-Demo oder vom Tablet; Install-Skripte sind ein bekanntes Lieferkettenrisiko; keine gemeinsame Signatur über „was das Projekt freigegeben hat“; Möbelmodelle gehören nicht auf npm |
| **B: statischer Katalog `domusvox-registry`** *(empfohlen)* | ein Repository `motom001/domusvox-registry` mit einem Ordner je Paket; die CI prüft jeden Pull Request, baut `<id>-<version>.zip`, schreibt `catalog.json` mit SHA-256 je Archiv und veröffentlicht ihn auf GitHub Pages (Signatur später) | funktioniert aus dem Browser und vom Server; einmal signiert, belegt eine Signatur den ganzen Katalog; Sammeldateien ohne Internet möglich; gleiches Modell wie Ablagos dms-registry, dort bewährt | ein Repository mehr und Signaturschlüssel zu hüten |
| **C: eigenes Index-Repo mit Verweis auf npm** | ein signierter Index listet npm-Tarballs und ihre Prüfsummen | npm bleibt der Speicher | trotzdem keine Browser-Installation für Inhalte; zwei Systeme zu verstehen |
| **D: OCI-Artefakte auf ghcr.io** | Pakete als Artefakte in der Container-Registry | Signatur mit Sigstore eingebaut | ohne Proxy nicht aus dem Browser lesbar; für Beitragende ungewohnt |

**Empfehlung: B**, mit npm daneben für Entwickler. Die Werkbank installiert nur aus Katalogen; Funktionspakete erscheinen zusätzlich auf npm, damit Server-Builds und andere Projekte sie nutzen können.

- **Repository:** [`motom001/domusvox-registry`](https://github.com/motom001/domusvox-registry) (Apache-2.0 für das Werkzeug, jedes Paket mit eigener Lizenz), mit `RULES.md` (Lizenzen, was verboten ist, Namen), JSON-Schemas, einer Vorlage und einem Prüfskript, das bei jedem Pull Request in der CI läuft.
- **Katalog:** `catalog.json` nennt je Paket id, Herausgeber, Art, Versionen, Lizenz, Größen, nötige DomusVox-Version, Abhängigkeiten, `network`, `regions`, die Archiv-Adresse und ihre SHA-256. Die Archive liegen neben dem Katalog auf GitHub Pages; der Branch `gh-pages` behält jede veröffentlichte Version, und eine veröffentlichte Version ändert sich nie. In Schritt 2 kommt `catalog.sig` daneben.
- **Wo er liegt:** GitHub Pages des Registry-Repositorys (später eine eigene Domain). GitHub Pages liefert CORS-Header, daher können Browser-Demo und Tablet ihn direkt lesen.
- **Erste Pakete:** Offizielle Pakete, die es in diesem Repository schon gibt (`osm`, `sachsen`, `open_meteo`, `demo_house`), bleiben hier und kommen mit DomusVox; sie wandern in den Katalog, sobald Funktionspakete installierbar sind (siehe „Code in Paketen“).

## Sicherheit

Die Registry startet **ohne Signatur** (Schritt 1) und bekommt sie, bevor etwas Riskanteres als Inhalte installierbar wird (Schritt 2). Schritt 1 ist vertretbar, weil Inhaltspakete keinen Code enthalten, die Katalogadresse fest in DomusVox steht und nur über HTTPS abgerufen wird und jedes Archiv gegen seine Prüfsumme im Katalog geprüft wird. Schritt 2 kommt spätestens, bevor Code-Pakete oder weitere Kataloge (Expertenmodus) installierbar werden.

**Schritt 1, von Anfang an:**

- **Prüfsummen:** Jedes Archiv muss zu seiner SHA-256 im Katalog passen, sonst wird nichts installiert.
- **Feste Adresse:** DomusVox liest den offiziellen Katalog nur von seiner eingebauten HTTPS-Adresse und folgt Umleitungen nur zu `https://`.

**Schritt 2, später (Signatur):**

- **Signierter Katalog:** Ed25519 über die genauen Bytes von `catalog.json`, zwei Projektschlüssel (einer als Secret in der CI der Registry, ein Reserveschlüssel offline beim Maintainer), beide öffentlichen Schlüssel in DomusVox eingebaut. Der Browser prüft mit WebCrypto (Ed25519 können aktuelle Chrome-, Safari- und Firefox-Versionen), der Server mit `crypto.verify` aus Node, ohne weitere Abhängigkeit. Gleiches Dateiformat wie Ablagos `katalog.sig`.
- **Nie älter:** DomusVox merkt sich den Zeitpunkt des letzten gültigen Katalogs und lehnt einen älteren ab, damit niemand ein korrigiertes Paket zurückschmuggeln kann.
- **Herausgeber-Bindung:** Nur der signierte offizielle Katalog darf den Herausgeber `domusvox` liefern. Anderen Katalogen (Expertenmodus, später) wird wie bei SSH beim ersten Kontakt vertraut: Die Person bestätigt einmal den Fingerabdruck des Schlüssels.

**In beiden Schritten:**

- **Inhaltspakete enthalten keinen Code.** Die Registry-Prüfung und DomusVox setzen das beide durch: nur die genannten Dateiarten, SVG auf Formen und Pfade beschränkt (keine Skripte, keine Links, keine externen Verweise, kein `foreignObject`), glTF mit dem Khronos glTF Validator geprüft, keine externen URIs in Modellen, keine Dateinamen mit `..`, Grenzen gegen ZIP-Bomben (z. B. 64 MB je Archiv, 128 MB entpackt).
- **Größenbudget fürs Tablet:** höchstens etwa 3.000 Dreiecke je Stück in der leichten Stufe, Texturen höchstens 512 × 512 px, etwa 300 KB je Stück; die Registry-Prüfung misst das (gltf-transform) und lehnt schwerere Modelle ab. Eine schwerere Stufe für den Desktop ist optional.
- **Datenschutz:** Der Katalog wird nur abgerufen, wenn jemand „Pakete suchen“ drückt, nie im Hintergrund; DomusVox sendet nur die Anfrage selbst (keine Kennung, keine Hausdaten). Links zur Katalog-Webseite tragen die DomusVox-Version nur im Fragment nach `#`, wie bei Ablago.
- **Code in Paketen:** zunächst nur offizielle Funktionspakete, in diesem Repository geprüft und mit DomusVox ausgeliefert. Code aus einem Katalog zu installieren folgt später, mit angegebenen Rechten, die die Person bestätigt, und einer Sandbox (Web Worker oder WebAssembly wie Ablagos Paketläufer); das ist eine eigene Entscheidung.

## Installieren in der Werkbank

Eine Ansicht **Pakete** in der Werkbank, wie bei Ablago:

- **Installiert:** jedes Paket mit Version, Herausgeber, Herkunft („offizieller Katalog“, „hochgeladen am …“) und was es gebracht hat (12 Möbel, 4 Materialien).
- **Verfügbar:** oben „Für dich empfohlen“ (nach Region aus der Adresse, D45; nach dem, was der Raumscan gefunden hat, z. B. „dein Scan hat 3 Sofas und ein Bett: Möbel in schlichter Optik“), dann alle übrigen; ein Suchfeld; Filter nach Art.
- **Vorschau vor dem Installieren:** Name, Beschreibung, Bildschirmfotos, Lizenz und Namensnennung, Größe, was mitkommt (nötige Pakete kommen dazu und sind mit „kommt mit, gebraucht von …“ markiert) und in einfachen Worten, was es nach außen sendet („nichts“ bei Inhaltspaketen).
- **Ein Schritt für mehrere Pakete**, ein Knopf, alles wird vor dem ersten Paket geprüft; schlägt eines fehl, wird es vollständig zurückgenommen.
- **Updates** nur auf Wunsch („Nach neuen Versionen suchen“), mit Liste der Änderungen; **Entfernen** lässt Blöcke im Haus.
- **Ohne Internet:** ein Paket oder eine Sammeldatei hochladen, die auf einem anderen Gerät erstellt wurde (später, wie bei Ablago).
- **Elemente-Vorrat:** Der Vorrat im Grundriss-Editor (#164) zeigt die Elemente aller installierten Pakete nach Kategorie, mit Suche; ohne Paket zeigt er das Grundpaket (Türen, Fenster, Durchgänge, Blöcke).

**Barrierefreiheit:**

- Die Paketliste ist eine echte Liste mit Überschriften und Knöpfen, keine Kacheln, die nur mit Zeiger gehen; jede Aktion geht per Tastatur in fester Reihenfolge (Suche, Filter, Liste, Vorschau, Installieren).
- Fortschritt und Ergebnis werden in einem höflichen Live-Bereich angesagt („2 von 3 Paketen installiert“) und als Text gezeigt, nie nur über Farbe oder Animation (Zwei-Kanal-Prinzip, D29).
- Zustände wie „vom DomusVox-Projekt signiert“, „nicht geprüft“ oder „Update verfügbar“ sind Text mit Symbol, nicht nur Farbe.
- Jedes Element hat eine gesprochene Beschreibung und eine Größe in Worten, damit Jonas Möbel in der Listenansicht ohne Plan platzieren und finden kann.
- Beschreibungen in kurzen Sätzen; für jedes offizielle Paket eine Zusammenfassung in Einfacher Sprache.
- Ziehen ist nie nötig: Elemente werden mit „Element wählen, dann Ort wählen“ platziert (#164); Ziehen ist ein Extra.

**Offizielle Pakete kommen mit DomusVox (#280):** Die offiziellen Pakete der Registry (Möbel, Garten, Elektro und die anderen) stecken in jedem DomusVox-Build: Image, Add-on, npm-Paket und Online-Demo. `packages/wall/bundled-packages.json` legt je Paket eine Version fest; der Build holt genau diese Archive aus dem veröffentlichten Katalog und prüft ihre Prüfsummen. Beim ersten Start werden sie aus der App selbst installiert, ohne Internet und ohne Auswahl. Unter **Installiert** stehen sie wie jedes andere Paket. Ein Paket, das jemand entfernt, bleibt entfernt; ein Update aus der Registry bleibt erhalten, und das nächste DomusVox-Release bringt die Versionen mit, die es ausliefert. `node scripts/update-bundled-packages.mjs` legt die neuesten veröffentlichten Versionen fest. Für einen schnellen Build ohne Pakete `DOMUSVOX_BUNDLE_PACKAGES=off` setzen; für einen Build ohne Internet `DOMUSVOX_BUNDLE_MIRROR` auf eine lokale Kopie der Registry-Seite zeigen lassen.

**Wo installierte Pakete liegen:** Bis der Kern-Server da ist, im Browser des Geräts (IndexedDB und Cache API), damit Demo und Einrichtung auf einem Tablet funktionieren; mit dem Kern-Server (persistente Speicherung, später) hält der Server sie und jedes Gerät bekommt dieselben Pakete.

## Nachnutzbare Kataloge

Geprüft am 1. Dezember 2026. Für die offizielle Registry werden nur Lizenzen empfohlen, die sich zusammen mit einem Apache-2.0-Projekt weitergeben lassen: **CC0, CC BY 3.0/4.0** für Inhalte und **MIT, BSD, Apache-2.0** für Code. Copyleft-Inhalte (GPL, CC BY-SA, Free Art License) werden nicht abgelehnt, weil sie schlecht wären, sondern weil jedes Modell seine eigenen Weitergabebedingungen in die Hausdateien trüge, die Menschen weitergeben; solche Pakete können in anderen Katalogen leben. Nicht-kommerzielle, bearbeitungsfreie, „Royalty Free“- und unklare Lizenzen werden nie angenommen.

| Quelle | Lizenz | Format | Umfang und Qualität | Eignung für Web und Tablet | Urteil |
| --- | --- | --- | --- | --- | --- |
| [Kenney Furniture Kit](https://kenney.nl/assets/furniture-kit) | CC0 | GLB, OBJ, FBX (je Download zu bestätigen) | etwa 140 Dateien, Low Poly, freundliche Optik | sehr gut, klein | **ja**: erstes Möbelpaket |
| [KayKit Furniture Bits](https://kaylousberg.itch.io/furniture-bits) (Kay Lousberg) | CC0 1.0, keine Nennung nötig | OBJ, FBX, glTF | 50+ Stücke in der freien Version, Low Poly | sehr gut | **ja**: zweites Paket oder nach Kategorie zusammengeführt |
| [Ultimate Interior Props Pack](https://poly.pizza/bundle/Ultimate-Interior-Props-Pack-9KfkK2H0ve) (Zsky, auf Poly Pizza) | CC BY 4.0, Nennung „Assets made by Zsky“ | FBX, glTF | 100+ Kleinteile (Lampen, Pflanzen, Küche) | gut | **ja** mit Namensnennung |
| [Quaternius](https://quaternius.com)-Pakete | CC0 | glTF, FBX | mehrere Haus- und Innenraumpakete, Low Poly | gut | **ja**, je Paket nach Prüfung seiner Seite |
| [Poly Haven](https://polyhaven.com/license)-Modelle | CC0 | glTF, blend | einige Dutzend Möbel, fotorealistisch, schwere Texturen | nur reduziert; so zu schwer | **später**, handverlesen und reduziert für den Stil „natürlich“ |
| [ambientCG](https://ambientcg.com)- und Poly-Haven-Texturen | CC0 | PNG/JPG-Maps | Hunderte Böden, Hölzer, Fliesen | gut, auf 512 px verkleinert | **ja**: Materialpaket |
| [Sweet Home 3D](https://www.sweethome3d.com/license/)-Bibliotheken | freier Katalog: GPL oder CC BY; beigesteuerte Bibliotheken: meist Free Art License, einige GPL, einige CC BY / CC BY 4.0; Lizenz je Bibliothek, nicht je Modell | SH3F (ZIP mit OBJ und Properties-Datei), OBJ, DAE | Tausende Modelle, gemischte Qualität | mittel (OBJ, oft schwer) | **nicht im Ganzen**; einzelne CC-BY-Bibliotheken möglich (z. B. Treppen, CC BY 4.0). Besser: ein **lokaler Import**, mit dem Ben seine eigenen SH3F-Bibliotheken in sein DomusVox lädt; nichts wird weitergegeben (passt zu D23) |
| [BlenderKit](https://www.blenderkit.com), freie Assets | CC0 oder „Royalty Free“; Royalty Free darf nicht als Bibliothek weitergegeben werden | blend, über Add-on und Konto | sehr viele, oft hochwertig | schwer, Umwandlung nur mit Blender | **nein** als Quelle; einzelne CC0-Stücke nur von Hand |
| [FreeCAD library](https://github.com/FreeCAD/FreeCAD-library) (Teile und BIM-Objekte) | CC BY 3.0 *(Annahme, Lizenzdatei prüfen)* | FCStd, STEP, teils IFC | technische Teile, einige Türen, Fenster, Sanitär | braucht Umwandlung | **vielleicht später** für Türen und Fenster |
| BIM-Objekte von Herstellern und Portalen (z. B. BIMobject) | eigene Bedingungen, meist keine Weitergabe | IFC, RFA | genaue Produkte | schwer | **nein** für die Registry; IFC nur als Import eigener Dateien |
| [react-planner](https://github.com/cvdlab/react-planner) | MIT (Code) | JS-Katalog (lines, holes, items) | kleiner Demo-Katalog; letzte Änderung April 2024 | — | **keine Modelle**, bestätigt aber die Trennung „in der Wand“ (holes) und „im Raum“ (items), die oben genutzt wird |
| Amazon Berkeley Objects | CC BY-NC 4.0 | glTF | viele echte Produkte | — | **nein** (nicht kommerziell) |
| Trimble 3D Warehouse, Sketchfab, Objaverse | je Modell; 3D Warehouse verbietet Sammlungen | verschieden | riesig, gemischt | — | **nein** für die Registry |

**Produktsuche für #46:** [Open Products Facts](https://world.openproductsfacts.org) (Datenbank unter ODbL) kann ein Produkt zur EAN zur Laufzeit nennen, auf Wunsch, mit Namensnennung; die Daten werden nicht in die Registry kopiert. 3D-Modelle von Herstellern („in deinem Raum ansehen“) bleiben Links, die die Person öffnet, keine Pakete.

**Empfohlener Start:** `basis` (Türen, Fenster, Durchgänge, Blöcke für die Kategorien des Raumscans), `furniture_kenney` und `furniture_kaykit` (CC0), `materials_ambientcg` (CC0); dann die Zsky-Kleinteile mit Nennung, dann ein Sweet-Home-3D-Import für eigene Bibliotheken.

## Blöcke gegen Modelle tauschen

Ein Raumscan liefert Möbel als Blöcke mit RoomPlan-Kategorie (`sofa`, `bed`, `table` …). Ist ein Möbelpaket installiert, schlägt die Werkbank je Block ein Modell vor („3 Blöcke sehen aus wie ein Sofa, als ‚Sofa, 3 Sitze‘ zeigen?“); die Grundfläche bleibt, das Modell wird innerhalb seines erlaubten Bereichs darauf skaliert. Das geht in der Listenansicht genauso wie im Plan.

## Offene Fragen

- Der Herausgebername (bis dahin `domusvox`). Die Registry liegt unter `registry.domusvox.de`.
- Wann die Signatur kommt (Schritt 2) und wer signiert: nur die CI der Registry, oder zusätzlich Sigstore-Provenance je Archiv wie bei unseren Releases (D40).
- Die Sandbox für Funktionspakete aus Katalogen (Web Worker oder WebAssembly) und ihre Rechteliste.
- Ob Stile (#112) schon jetzt oder später Pakete werden.
