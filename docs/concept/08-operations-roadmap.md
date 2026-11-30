# Operations and roadmap

A framework we flesh out step by step together with the repo. Guiding principle: release early, release often, and everything GitHub can automate is automated.

## Roles and perspectives

| Role | Task | When it applies |
| --- | --- | --- |
| Maintainer | direction, priorities, merge approval | ongoing |
| Collaborator (one colleague at the start) | implementation, reviews | ongoing |
| Quality perspective | usability, user guidance, manual, alignment with the personas | before and after every feature |
| Security perspective | critical review, sparring partner when looking for solutions | primarily after the fact, so development stays fast |
| Accessibility perspective | screen reader, speech output, two-channel signals, motor skills, Easy Language; alignment with Jonas and Selin | before every feature (requirement) and before every release (test) |
| Development perspective | implementation in code, performance, operating model | ongoing |
| Community | issues, packages, translations | from the first public release |

## Documentation

Concept and manual live as Markdown files in the repo under `docs/` and are published as a website on GitHub Pages via GitHub Actions *(proposal, D30)*.

| Option | For | Against |
| --- | --- | --- |
| **Markdown in the repo + GitHub Pages** (recommended) | changes go through pull requests with review and CI; docs and code share the same version; screenshots, links, spelling, accessibility and privacy are checked automatically; website with search and language switch | one-time setup of the website build |
| GitHub Wiki | quick to edit, no setup | separate repo without pull requests and without CI checks; no secret or PII scan; not tied to releases; no clean bilingual support |
| Markdown in the repo only, no website | simplest | hard for Mara and Renate to find and read; no search |

**Implementation:** MkDocs with the Material theme and a language plugin (English leading, German as a `*.de.md` file next to it). A workflow builds the site on every merge to `main`, checks links and missing translations and generates the screenshots from the demo house. With each release a version of the docs is frozen *(assumption)*. The website itself is accessible from the start (WCAG 2.2 AA).

## GitHub workflows

- **Issues** with templates that ask for persona and use case; labels per layer (data, integrations, presentation) and per perspective.
- **Project board** with the columns Idea, Ready, In progress, Review, Done.
- **Pull requests** against a protected `main`, at least one review, CODEOWNERS per layer.
- **Required CI checks:** tests, lint, accessibility check, completeness of the German translation, secret and PII scan.
- **Releases** automatically with version number and changelog from the commit messages *(assumption: e.g. release-please)*.
- **GitHub Pages** for the demo house and the manual, screenshots automatically via Playwright.
- **Discussions** for ideas and questions from the community.

## Roadmap

| Release | Content | Personas in focus |
| --- | --- | --- |
| 0.0 | repo, licence, CI with safeguards, demo house, templates | Pia |
| 0.1 | minimal core in all three layers, packages Home Assistant and demo house | Mara, Ben |
| 0.2 | onboarding with address and building from OSM, Homey package | Renate, Ben |
| 0.3 | LoD2 and parcel for the first federal states, scan import | Renate |
| later | 3D view, furnishing, more systems and languages | all |

## Open

- [x] Licence: Apache-2.0 (D18).
- [ ] Register a domain for DomusVox as soon as the repo goes public; trademark registration only when needed.
- [ ] Hosting of the demo house and a place for long test runs.
- [ ] Target tablet and screen size.
