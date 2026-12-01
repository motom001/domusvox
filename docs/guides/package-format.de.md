# Ein Paket bauen

Ein Inhaltspaket bringt Bauelemente oder Möbel in DomusVox: wie sie heißen, wie groß sie sind, wie sie platziert werden, wie sie im Grundriss und in 3D aussehen. Dafür brauchst du keinen DomusVox-Code, nur JSON-Dateien, SVG-Symbole und auf Wunsch glTF-Modelle. Pakete werden über die [domusvox-registry](https://github.com/motom001/domusvox-registry) veröffentlicht; ihre Vorlage und `RULES.md` sind der beste Einstieg. Das Konzept dahinter steht in [Pakete und die Registry](../concept/12-packages.md).

## Dateien

```text
mein_paket/
  manifest.json        Pflicht: wer, was, welche Version, welche Lizenz
  elements.json        die Elementtypen
  symbols/*.svg        2D-Symbole für den Grundriss
  models/*.glb         3D-Modelle (optional)
  README.md, LICENSE, CHANGELOG.md
```

Beide JSON-Dateien prüft ein veröffentlichtes JSON Schema:

- [package-manifest-1.json](https://motom001.github.io/domusvox/schema/package-manifest-1.json) für `manifest.json`
- [package-elements-1.json](https://motom001.github.io/domusvox/schema/package-elements-1.json) für `elements.json`

DomusVox prüft dieselben Regeln noch einmal beim Laden (`parseElementPackage` in `@domusvox/core`). Zwei Regeln halten alte und neue Versionen zusammen: **unbekannte Felder werden ignoriert**, **eine andere `schema`-Nummer wird abgelehnt**.

## Ein Element

```json
{
  "key": "sofa_three",
  "category": "seating",
  "names": { "en": "Sofa, three seats", "de": "Sofa, drei Sitze" },
  "spoken": { "en": "Sofa for three, 2.2 metres wide", "de": "Sofa für drei, 2,2 Meter breit" },
  "size": { "width": 2.2, "depth": 0.9, "height": 0.8 },
  "resize": { "width": [1.6, 2.8] },
  "placement": { "rule": "at-wall", "gap": 0.05 },
  "clearance": [{ "side": "front", "depth": 0.6 }],
  "symbol": "symbols/sofa.svg",
  "model": "models/sofa.glb",
  "modelDetailed": "models/detailed/sofa.glb",
  "modelFit": "stretch",
  "scanCategories": ["sofa"]
}
```

- **`size`** in Metern: Breite und Tiefe auf dem Boden, Höhe nach oben, und `elevation` für alles, was nicht am Boden beginnt (Fensterbrüstung). Das ist die Größe im Grundriss und in 3D.
- **`placement.rule`** ist eine von `in-wall`, `at-wall`, `free`, `under`, `on`, `ceiling`. Ein Paket wählt nur die Regel; wie das Platzieren funktioniert, entscheidet DomusVox.
- **`spoken`** lesen Screenreader vor. Sag in einem kurzen Satz, was es ist und wie groß.

## 3D

Jedes Element hat in 3D einen Körper, auch ohne Modell: DomusVox zeichnet dann einen Block in der Größe `size`. Mit Modell sieht es aus wie das echte Ding.

- **`model`**: ein glTF-Binary (`.glb`), leicht genug fürs Flur-Tablet (etwa 3.000 Dreiecke, Texturen bis 512 × 512 px, etwa 300 KB).
- **`modelDetailed`** (optional): ein schwereres Modell für den Desktop, unter `models/detailed/` (bis 50.000 Dreiecke, 4 MB).
- **Ausrichtung**: Meter, Y nach oben, Ursprung in der Mitte der Grundfläche auf dem Boden, Vorderseite Richtung +Z. Bei Elementen an der Wand ist die Vorderseite die Seite zum Raum.
- **`modelFit`**: `stretch` (Standard) bringt jede Seite einzeln auf die gewählte Größe, passend für Schränke und Küchenzeilen; `uniform` behält die Proportionen und passt das Modell ein, passend für Stühle, Lampen und Pflanzen.

## Grundriss-Symbole

SVG nur mit Formen und Pfaden: `svg`, `g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `title`, `desc`. Keine Skripte, Links, Texte, Styles, Event-Handler und keine Verweise nach außen. Zeichne in `currentColor`, dann folgt das Symbol der Optik.

## Im Haus

Ein platziertes Stück behält im Hausmodell seine Grundfläche und Höhe und nennt sein Element als `paket:key`, zum Beispiel `basis:sofa`. Fehlt das Paket, zeichnet DomusVox an seiner Stelle trotzdem einen Block und sagt, welches Paket mehr zeigen würde.

## Versionen

Pakete folgen SemVer. `domusvox` nennt die DomusVox-Versionen, die ein Paket braucht (`">=0.6.0"`), `dependencies` die Pakete, die es braucht (`{ "basis": ">=1.0.0" }`). Element-Keys gehören zur öffentlichen Schnittstelle: Umbenennen ist eine Major-Version, mit `replaces` (`{ "couch": "sofa_three" }`), damit platzierte Stücke mitwandern.
