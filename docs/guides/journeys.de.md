# Änderungen sehen, ohne sie auszuprobieren

Ein Pull Request mit dem Label `preview` geht die Persona-Klickpfade durch (das Setzen des Labels startet sie; main geht sie immer, damit es ein „vorher“ gibt). Dasselbe Label baut ein Vorschau-Image `ghcr.io/motom001/domusvox:pr-<Nummer>` zum Ausprobieren auf dem NAS. Ohne das Label fällt beides weg, damit die gemeinsamen Runner frei bleiben. Die Klickpfade sind kurze Wege durch DomusVox, wie Mara, Renate, Ben und Viktor sie gehen würden, mit einem Bildschirmfoto nach jedem Schritt. Die Bilder kommen aus dem Container-Image der Änderung, der eingebettete openPlan3D-Editor ist also mit drauf. Wer prüft, beurteilt die Änderung anhand der Bilder und probiert sie nur aus, wenn etwas falsch aussieht.

## Was der Pull Request zeigt

Die Prüfung **Persona journeys** schreibt einen Kommentar in den Pull Request und aktualisiert ihn bei jedem Push:

- **Changed**: jeder Bildschirm, der anders aussieht als auf main, vorher und nachher, mit dem Anteil des Bildschirms, der sich geändert hat.
- **New screens**: Schritte, die es auf main noch nicht gibt.
- **Stopped**: ein Klickpfad, der nicht weiterkam, mit Schritt, Grund und einem Bild des Bildschirms in diesem Moment.
- **All journeys, step by step**: zugeklappt, jeder Bildschirm der Änderung.

Die Bilder in voller Größe und eine Seite mit allen (`index.html`) liegen im Artefakt **journeys-report** des Laufs. Die Bildschirmfotos liegen auf dem Branch `journey-screens`; er hat immer genau einen Commit, `main/` und einen Ordner je offenem Pull Request. Der Ordner eines geschlossenen Pull Requests wird entfernt.

## Die Klickpfade

| Persona | Klickpfad |
| --- | --- |
| Mara | öffnet DomusVox zum ersten Mal und schaut sich um (Musterhaus, Raum, Liste, 3D) |
| Mara | richtet ihr Zuhause ab der Adresse ein, bis openPlan3D und zurück zum Flurblick |
| Mara | schaut auf dem Handy nach ihrem Zuhause |
| Renate | liest das Tablet im Flur: Wandmodus, Geschosse, große Schrift, hoher Kontrast |
| Renate | sieht das Tablet abends (dunkel) und geht am ruhigen Bildschirm vorbei |
| Ben | zeichnet den Grundriss in openPlan3D und sieht ihn in 3D |
| Ben | verbindet Homey (ein erfundenes Homey, im Browser beantwortet) |
| Ben | sucht ein Paket |
| Viktor | hält zwei Häuser auseinander |

Sie laufen auf Deutsch, auf dem Bildschirm des Flur-Tablets (1280 × 800), zu einem festen Tag und einer festen Uhrzeit, mit reduzierter Bewegung. Nichts verlässt den Rechner: Kartendaten kommen vom erfundenen Rathaus in `packages/domusvox-osm/src/fixtures`, jede andere Adresse draußen ist gesperrt. Nimm in einem Klickpfad nie eine echte Adresse oder ein echtes Zuhause.

## Selbst laufen lassen

```sh
docker run --rm -p 8080:8080 ghcr.io/motom001/domusvox:next   # oder :pr-<Nummer>
npm run journeys -w @domusvox/wall
```

Die Bilder landen in `packages/wall/journeys-out/`. `JOURNEYS_URL` nennt eine andere Adresse, zum Beispiel `JOURNEYS_URL=http://nas:8080`. Zwei Läufe vergleichen:

```sh
node scripts/journeys-report.mjs --current <neuer Ordner> --baseline <alter Ordner> --out report
```

## Einen Schritt ergänzen oder ändern

Die Klickpfade liegen in `packages/wall/journeys/<persona>.journey.ts`. Ein Schritt ist eine Aktion und ein `shot("Beschriftung")`:

```ts
await page.getByRole("button", { name: "Große Schrift" }).click();
await shot("Large text");
```

- Dinge über Rolle und Namen finden, so wie ein Screenreader, und Seiten über ihre Adresse öffnen. Nie über die Position in einem Menü: Menüs ändern sich.
- Beschriftungen kurz und auf Englisch; sie werden die Überschriften im Kommentar.
- Ein Klickpfad zeigt, die Tests in `packages/wall/e2e` prüfen Details. Nur Schritte aufnehmen, die ein Mensch sehen möchte.
- Vor jedem Bild wartet der Klickpfad, bis die Seite still steht (zwei gleiche Bildschirmfotos hintereinander), damit Pläne und 3D-Ansichten fertig gezeichnet sind.
