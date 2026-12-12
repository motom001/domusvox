# <picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo/domusvox-wordmark-light.svg"><img src="docs/assets/logo/domusvox-wordmark.svg" alt="DomusVox" height="56"></picture>

[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/17406/badge)](https://www.bestpractices.dev/projects/17406) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/motom001/domusvox/badge)](https://scorecard.dev/viewer/?uri=github.com/motom001/domusvox)

**Homes speak human.** Everyone, everywhere, can read, understand and shape the place they live in.

DomusVox is an open-source digital twin of the home, shown on a tablet in the hallway: anyone walking past knows within three seconds whether everything is fine. It runs locally, connects to the smart home platform you already have (Home Assistant, Homey and others) and sets itself up from the address, public building data and a phone scan.

> Status: early development. The first Hallway View runs in the browser with a fictional demo house; real homes follow with the Homey and Home Assistant packages.

## Try it

You need [Node.js](https://nodejs.org/) 22 or newer.

```sh
npm install
npm start
```

Then open the address shown in the terminal (usually <http://localhost:5173>) on a computer or tablet, or open the [online demo](https://app.domusvox.de/) without installing anything. The demo house is fictional and lives on its own: windows open and close, lights go on and off. Tap a light or shutter to switch it, and change language, text size and contrast at the top. Add `?demo=still` to the address for a house that only changes when you tap, or `?demo=doorbell` (front door) or `?demo=gate` (garden gate) to start with a ringing bell. The [demo overview](https://www.domusvox.de/demo/) has a link for every view.

## Repository layout

| Folder | What it is |
| --- | --- |
| [packages/core](packages/core) | DomusVox Core: house model (building, apartment, household), validation, integration interface, status logic |
| [packages/domusvox-demo-house](packages/domusvox-demo-house) | the fictional demo house with a simulated smart home system |
| [packages/wall](packages/wall) | DomusVox Wall: the Hallway View web app for a wall tablet, English and German |
| [docs](docs) | concept and website |

## Checks

`npm run check` runs lint, type check, translation check and unit tests. `npm run build && npm run test:a11y` builds the Hallway View and checks it in a browser with axe-core against WCAG 2.2 AA (install the browser once with `npx playwright install chromium`). All of this also runs on every pull request, together with the secret and personal data scan.

- **Concept:** [docs/concept](docs/concept/01-overview.md) (English, German as `*.de.md`)
- **Website:** <https://app.domusvox.de/help/>, built with MkDocs Material from `docs/` and published via GitHub Actions
- **Online demo:** <https://app.domusvox.de/>, the same app with the fictional demo house; your own DomusVox runs at home
- **Package catalogue:** <https://registry.domusvox.de/>
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **Packages:** name placeholders for npm and PyPI in [registry/](registry/README.md)
- **Security:** [SECURITY.md](SECURITY.md)
- **Licence:** [Apache-2.0](LICENSE)

*Deutsch:* Das Konzept gibt es vollständig auf Deutsch, jeweils als `*.de.md` neben der englischen Datei und auf der Website über die Sprachumschaltung.
