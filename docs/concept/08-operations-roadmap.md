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

- **Issues** with templates that ask for persona and use case; every issue is tagged by the [tagging rule](#tagging-rule).
- **Project board** with the columns Idea, Ready, In progress, Review, Done.
- **Pull requests** against a protected `main`, at least one review, CODEOWNERS per layer.
- **Required CI checks:** tests, lint, accessibility check, completeness of the German translation, secret and PII scan.
- **Releases** automatically with version number and changelog from the commit messages (release-please). Versions count up as minor versions with every release; there is no fixed version roadmap (D39).
- **GitHub Pages** for the demo house and the manual, screenshots automatically via Playwright.
- **Discussions** for ideas and questions from the community.

## Tagging rule

Every issue carries the following labels and a milestone (D38). The labels are defined as code in `.github/labels.yml` and synced by a workflow; change them there, not in the GitHub UI.

| Group | Labels | Rule |
| --- | --- | --- |
| Persona | `persona:mara`, `persona:renate`, `persona:ben`, `persona:lio`, `persona:greta`, `persona:pia`, `persona:viktor`, `persona:jonas`, `persona:selin` | at least one: who is it for |
| Type | `type:feature`, `type:bug`, `type:docs`, `type:security`, `type:chore` | exactly one: what kind of work |
| Size | `size:S` (up to a day), `size:M` (a few days), `size:L` (a week or more, consider splitting) | exactly one, set during triage |
| Severity | `severity:critical`, `severity:high`, `severity:medium`, `severity:low` | bugs and security issues only |
| Milestone | see [Milestones](#milestones) | exactly one, set during triage |
| Layer | `layer:data`, `layer:integrations`, `layer:presentation`, `layer:operations` | recommended |
| Perspective | `perspective:quality`, `perspective:security`, `perspective:development`, `perspective:accessibility` | recommended: who should look at it |
| Feature | `feature:F1` to `feature:F28` | recommended: link to [Features](03-features.md) |

New issues arrive with `status:triage`. A workflow reads the answers of the issue form and adds persona, layer, perspective and feature labels automatically. During triage the maintainer adds type, size, severity and milestone and removes `status:triage`.

## Milestones

We plan by goals, not by version numbers (D39). A milestone describes what a persona can do once it is reached. Versions count up automatically with every release, so a milestone can span several releases.

| Milestone | Goal | Personas in focus |
| --- | --- | --- |
| First look | The demo house runs in the browser and can be touched on the hallway tablet: Hallway View, accessible list view, English and German, start with one command, checks in CI | Mara, Jonas, Pia |
| My home | The twin shows the real house: setup assistant, simple floor plan, Home Assistant package, devices in their rooms, pairing and roles | Ben, Renate, Mara |
| Start from the address | Onboarding begins with the address: building from public data, mark your own apartment, import from scan apps | Renate, Jonas, Ben |
| later | notices and signals, energy, Ablago, voice assistants, 3D view, more systems and languages | all |

New milestones are added when the previous goal is in sight.

## Open

- [x] Licence: Apache-2.0 (D18).
- [ ] Register a domain for DomusVox as soon as the repo goes public; trademark registration only when needed.
- [ ] Hosting of the demo house and a place for long test runs.
- [ ] Target tablet and screen size.
