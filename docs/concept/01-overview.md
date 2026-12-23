# DomusVox: Concept

An open-source digital twin of the home, shown on a tablet in the hallway: anyone walking past knows within three seconds whether everything is fine. Project name: **DomusVox**, Latin for "house" and "voice". Tagline: "Your home speaks with you", in German "Dein Zuhause spricht mit dir". This page is the entry point; the details are in parts 2 to 9. *(Assumption)* marks things that are set but still need confirmation.

## Target picture

A tablet hangs in the hallway and shows the house as a living model. In passing you see the floor plan with lights, windows, doors and temperature, a status line at the top ("All good" or the one thing that needs attention) and context for heading out, such as weather and waste collection. With one tap you switch a light or a shutter, or trigger a scene like "Leaving home".

The twin sits on top of existing smart home platforms, runs locally in the home network and almost sets itself up with a guided assistant: from the address, public building data and a phone scan.

### Home first, precise where it helps

The floor plan is the way to the hallway tablet, not the product. It may start roughly and becomes more precise only where that helps someone (D76). One house grows through three stages; each stage is complete in itself, and nobody has to go on to the next.

| Stage | For whom | What has to be right | What it gives |
| --- | --- | --- | --- |
| 1 Recognise | everyone, Mara above all | the rooms, how they lie next to each other, doors and windows | the hallway tablet with light, air and warmth |
| 2 Measure | Renate, Ben | single rooms to a few centimetres, with a scan or laserlog | place furniture, work out flooring and paint |
| 3 Understand the technology | Ben, Viktor | where lines, circuits and heating are | find faults, prepare a conversion |

- **The same house stays.** Better measures replace rough ones; names, furniture and devices stay in their rooms.
- **Measure only what a question needs.** Whether a cupboard fits takes one wall, not the whole house.
- **Start with the best that is known:** the address, an existing plan or a scan.
- **Say how precise something is** (D59).
- **Stage 3 stays out of the start.** Electricity, water and heating appear once someone switches them on (D65).

## Vision

> *Homes speak human. Everyone, everywhere, can read, understand and shape the place they live in.*
>
> Häuser sprechen Menschensprache. Jeder Mensch, überall, kann den Ort lesen, verstehen und gestalten, an dem er lebt.

The vision is deliberately big; the mission below is its tangible counterpart.

## Mission

> *We build an open-source digital twin of the home that anyone can set up on their own and anyone can read in three seconds. We turn public data and phone scans into a living model, connect it to whatever smart-home platform is already there, and show it on a hallway tablet: local, private and accessible by design.*
>
> Wir bauen einen quelloffenen digitalen Zwilling des Zuhauses, den jeder selbst einrichten und jeder in drei Sekunden lesen kann. Wir machen aus öffentlichen Daten und Handy-Scans ein lebendiges Modell, verbinden es mit der Smart-Home-Plattform, die schon da ist, und zeigen es auf einem Tablet im Flur: lokal, privat und barrierearm von Grund auf.

**Missions per persona** (testable, basis for release criteria; for the personas see [Personas and use cases](02-personas-use-cases.md))

| Persona | Mission (EN) | Mission (DE) | How we measure it *(assumption)* |
| --- | --- | --- | --- |
| Mara | *Know in three seconds whether you can leave the house.* | In drei Sekunden wissen, ob man das Haus verlassen kann. | Status line grasped in 3 s; no English word in the German UI |
| Renate | *Build your own twin, at your own pace, without help.* | Den eigenen Zwilling selbst bauen, im eigenen Tempo, ohne Hilfe. | Onboarding can be completed without help; every step reversible and interruptible |
| Ben | *From address to a running twin in under 30 minutes, on any platform.* | Von der Adresse zum laufenden Zwilling in unter 30 Minuten, auf jeder Plattform. | Setup time in testing; at least two platforms as packages |
| Lio and Greta | *See and control exactly what you are meant to, nothing more.* | Genau das sehen und bedienen, was für einen gedacht ist, nicht mehr. | Roles for child and guest; no private data in guest mode |
| Jonas and Selin | *Hear it, see it or feel it: every message reaches you.* | Hören, sehen oder spüren: Jede Meldung erreicht dich. | WCAG 2.2 AA in CI; status line via screen reader in 3 s; every message on at least two channels |
| Pia | *Contribute safely within fifteen minutes.* | In fünfzehn Minuten sicher beitragen. | Demo house with one command; CI checks tests, secrets and personal data |

## Unique selling points

1. **Hallway twin with a three-second check** instead of yet another 3D editor (derived in the [market analysis](06-market-analysis.md)).
2. **House memory:** the twin keeps track of what happens in the house and what you need to know about it; documents, deadlines and renovation records come from the sister project [Ablago](https://ablago.app/), linked to their place in the house.
3. **Set up without drawing:** public building data and the phone scan provide the model ([Onboarding and user guidance](04-onboarding.md)).
4. **Platform-neutral:** Home Assistant, Homey and other platforms are equal packages ([Architecture](05-architecture.md)).
5. **Usable by everyone:** accessible to WCAG 2.2 AA, every message visible and audible, usable with screen reader and speech output and fully available in German; tested against a 68-year-old, an IT novice, a blind person and a deaf person ([Guidelines](07-guidelines.md)).
6. **Private by design:** local, no account, no tracking.

## Scope: what we deliberately do not build

We build the display and operation of the house and the path to get there. What specialised tools do better, we connect to or import.

| What we do not build | Who does it better | What we do instead |
| --- | --- | --- |
| Our own device integration (Zigbee, Wi-Fi devices, vendor drivers) and our own voice control of devices | Home Assistant, Homey and other platforms | Packages for these platforms |
| Our own automations and rule logic | the smart home platform | trigger and display existing scenes |
| 3D scanner with photogrammetry | Polycam and similar scan apps, Apple RoomPlan | import scans; RoomPlan via a slim companion app if needed *(assumption)* |
| Furnishing planner with furniture catalogue | Sweet Home 3D and similar planning apps | import furnishing, only as detailed as it helps orientation |
| CAD, building design, legally binding dimensions or floor areas | architecture software, surveyors | dimensions are approximations and are labelled as such |
| Document storage, contracts, deadlines and reminders | Ablago (sister project) | link Ablago folders to devices and rooms, show due deadlines |
| Alarm system, video recording, access control | certified security systems | at most display their state |
| Cloud service, user accounts with us, tracking (local roles and guest access exist, see [Architecture](05-architecture.md)) | nobody: we do not want this | everything runs locally at the user's home |
| Remote access on the go | VPN or the platform's remote access | point to those *(assumption)* |
| Energy optimisation and control (wallbox, battery) | energy management systems | display consumption and yield |
| Standards-compliant building physics (energy certificate, thermal bridge and condensation calculations) and airflow simulation | energy consultants, specialist software for building physics and flow | display building components, readings and indoor climate, locate anomalies in the room, import reports and thermography |
| Facility management for many properties (property management, utility billing) | facility management software | one household per installation; landlords hand the building model to the next household as a file *(assumption)* |

## The parts of the concept

The structure maps one to one to the folder structure in the repo. Each part is a Markdown file under `docs/concept/` (English, German as a `*.de.md` file next to it). On every merge, GitHub Actions builds a website on GitHub Pages from it that shows the manual and the concept together (see [Operations](08-operations-roadmap.md)).

| Part | Content | File in the repo |
| --- | --- | --- |
| [1 Overview](01-overview.md) | this page: target picture, vision, mission, USPs, scope | `docs/concept/01-overview.md` |
| [2 Personas and use cases](02-personas-use-cases.md) | nine personas with illustrations, prioritised use cases, scenes | `docs/concept/02-personas-use-cases.md` |
| [3 Features](03-features.md) | features per use case, core or package, release | `docs/concept/03-features.md` |
| [4 Onboarding and user guidance](04-onboarding.md) | guided start, flow diagram, user guidance | `docs/concept/04-onboarding.md` |
| [5 Architecture](05-architecture.md) | three layers, core and packages, levels, roles, data sources | `docs/concept/05-architecture.md` |
| [6 Market analysis](06-market-analysis.md) | alternatives and unique selling points | `docs/concept/06-market-analysis.md` |
| [7 Guidelines](07-guidelines.md) | usability, accessibility, privacy and security, language | `docs/concept/07-guidelines.md` |
| [8 Operations and roadmap](08-operations-roadmap.md) | roles, GitHub workflows, documentation, roadmap | `docs/concept/08-operations-roadmap.md` |
| [9 Decision log](09-decision-log.md) | all decisions with rationale | `docs/concept/09-decision-log.md` |

**Planned repo structure** *(proposal, D30 and D32)*

```text
domusvox/                        repo motom001/domusvox
  apps/
    wall/                        DomusVox Wall: Hallway View on the tablet
    setup/                       DomusVox Setup: setup assistant
    scan/                        DomusVox Scan: companion app for room scans
  core/                          DomusVox Core: house model, roles, interface
  sdk/                           DomusVox SDK: foundation for packages
  packages/
    domusvox-homeassistant/
    domusvox-homey/
    domusvox-ablago/
    domusvox-matter/
    domusvox-demo-house/
  docs/
    index.md                     website home page
    index.de.md                  German home page
    concept/                     this concept, parts 01 to 09
      01-overview.md
      01-overview.de.md          German version next to it
      ...
    manual/                      manual, screenshots generated automatically
    assets/
      personas/                  persona illustrations (SVG)
      scenes/                    use case scenes (SVG)
      diagrams/                  flow and architecture diagrams (SVG)
      screenshots/               generated from the demo house
  mkdocs.yml                     website configuration
```

## Open questions

- [x] Project name: DomusVox is decided (D32). No hits in TMview, domain follows later, no trademark registration for now.
- [ ] Which smart home systems do you run? Proposal: Home Assistant as the first package, Homey as the second.
- [ ] 2D floor plan first, 3D later: does that work?
- [ ] Does the order "first a running tablet, then refinement" fit?
- [ ] Which tablet or screen size is planned (portrait or landscape)?
- [x] Licence: Apache-2.0 (D18).
- [ ] In which federal state should the first LoD2/parcel adapter work? (The answer stays internal because it reveals where we live.)
- [ ] Is Android important for room scans, or is iPhone plus the manual path enough for now?
- [ ] Scope: is remote access placed correctly? (Multi-family houses, moving out and landlords are answered by the level model, see [Architecture](05-architecture.md).)
- [ ] Accessibility: are Jonas (blind) and Selin (deaf) enough, or should we add a persona with a motor or cognitive impairment? (So far covered by Renate and Easy Language.)
