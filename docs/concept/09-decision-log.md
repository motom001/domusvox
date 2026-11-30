# Decision log

Every decision gets a short entry here so it stays traceable later why something is the way it is. New entries go on top; a proposal becomes "Decided" as soon as the maintainer agrees.

| ID | Date | Decision | Rationale | Status |
| --- | --- | --- | --- | --- |
| D39 | 2026-11-30 | No version roadmap: versions count up automatically as minor versions with every release (release-please); work is planned in goal-based milestones without version numbers ("First look", "My home", "Start from the address"), each described by what a persona can do once it is reached | release early, release often without promising version contents; goals keep the direction clear without deadline pressure | Proposal |
| D38 | 2026-11-30 | Tagging rule: every issue has at least one persona label, exactly one type, one size and one milestone, plus a severity for bugs and security issues; layer, perspective and feature labels recommended; labels as code in `.github/labels.yml`, synced by a workflow; a workflow sets labels from the issue form answers | issues stay findable by persona, kind and effort; labels cannot drift because they live in the repo | Decided |
| D33 | 2026-11-30 | Use cases and issues in persona format: "As <persona>, I want ..., so that I ..." or "As <persona>, I have ..., so that I ..., and what matters to me is ..."; issue forms with persona selection, layer and perspectives | keeps every change tied to a person and a goal; the "what matters to me" part becomes the acceptance criteria | Decided |
| D32 | 2026-11-30 | Project name DomusVox (always spelled like this, never in capitals), tagline "Your home speaks with you" / "Dein Zuhause spricht mit dir"; the parts are called DomusVox Core, Setup, Scan, Wall and SDK, packages domusvox-\<name> (e.g. domusvox-homeassistant); repo motom001/domusvox; domain later, no trademark registration for now | Latin "house" and "voice", carries the vision; pronounced the same internationally; no hits in TMview; trademark registration too expensive for such an early project | Decided |
| D31 | 2026-11-30 | Feature overview as a separate part ([3 Features](03-features.md)): each feature names use cases, core or package and release; no use case without a feature, no feature without a use case; personas and scenes as consistent SVG illustrations without photos | makes it traceable why something is built; basis for issues, labels and release scope; illustrations make personas tangible without personal data | Proposal |
| D30 | 2026-11-30 | Documentation as Markdown in the repo (docs/concept, docs/manual, docs/assets), published via GitHub Actions on GitHub Pages with MkDocs Material, English leading, German next to it; no GitHub Wiki; concept in nine parts 01 to 09 | review and CI checks for docs too (incl. PII scan), docs versioned with the code, readable website for non-developers | Proposal |
| D29 | 2026-11-30 | Accessibility as a fourth perspective: personas Jonas (blind) and Selin (deaf), use cases Z1–Z6 (Z1, Z2 in release 0.1), WCAG 2.2 AA as the minimum, two-channel principle for every message, list view equivalent for screen readers, local speech output, switchable Easy Language | "Homes speak human" only holds if the house also reaches people who cannot see or hear; accessibility added later is expensive | Proposal |
| D28 | 2026-11-30 | Placing building physics: component properties (wall structure, insulation, window type) in the core; indoor climate package with dew point and ventilation notice (priority 2); heat, electricity and water consumption via packages; thermal bridges only via import (thermography, reports); no standards-compliant calculation, no flow simulation | displaying and locating helps all personas; standards-compliant calculation and CFD are a matter for energy consultants and specialist software | Proposal |
| D27 | 2026-11-30 | The model keeps itself up to date: new devices are suggested from the platform, furniture and renovations recorded as a dated change, every version versioned and restorable | a stale model loses trust; versions make renovations traceable | Proposal |
| D26 | 2026-11-30 | Handover and landlords: move-out = export of the building and apartment model as a file, the household level is deleted; landlords offer the twin as a service by passing on the file, without a shared installation or database | next tenants do not start from scratch; tenant data stays with the household; no cloud needed | Proposal |
| D25 | 2026-11-30 | Model in three levels: building, apartment, household; one installation per household | answers multi-family houses, moving out and landlords with one model; separates the house from residents' data | Proposal |
| D24 | 2026-11-30 | House memory together with Ablago: Ablago manages documents, deadlines and renovation records, DomusVox links them to location and state in the house; connection as an integration package via the Ablago interface, read-only | no duplicate document storage; both projects local, open, no subscription; Ablago interface still to be checked | Proposal |
| D23 | 2026-11-30 | Furnishing import via Sweet Home 3D instead of Planner 5D (B8) | according to the market analysis, Planner 5D has no reliable export | Proposal |
| D22 | 2026-11-30 | No own Alexa skill and no Google Assistant action | Alexa skills need a public cloud service; Google shut down Conversational Actions in 2023 | Proposal |
| D21 | 2026-11-30 | Voice assistants only for the house state: Matter package with virtual sensors for Apple Home, Alexa and Google; Siri Shortcuts via local API. Device control by voice stays with the platform | one local route for all three; platforms already bring devices there via Matter bridges | Proposal |
| D20 | 2026-11-30 | Slim local user management in the core: roles (administrator, resident, child, guest), paired devices, time-limited guest access, narrowly scoped and revocable API keys; no accounts with us | guest mode and child permissions platform-neutral and secure; Mara and Renate never have to log in | Proposal |
| D19 | 2026-11-30 | Vision: "Homes speak human. Everyone, everywhere, can read, understand and shape the place they live in." | deliberately big ambition; the mission remains the tangible counterpart | Decided |
| D18 | 2026-11-30 | Licence Apache-2.0 | maximum reach and easy participation, explicit patent grant; same licence as the sister project Ablago | Decided |
| D17 | 2026-11-30 | Home Assistant as the first integration package, Homey as the second | widest adoption among tinkerers | Proposal |
| D16 | 2026-11-30 | 2D floor plan first, 3D view later as a package | quick value for Mara; according to the market analysis 3D is not a unique selling point | Proposal |
| D15 | 2026-11-30 | Onboarding is the path, the hallway check stays the product; no free-form 3D editor | first a running tablet, then refinement | Proposal |
| D14 | 2026-11-30 | Connect scan and planning apps (Polycam, Sweet Home 3D, RoomPlan) instead of building our own scanner or furnishing planner | specialised tools do this better; focus stays on the twin | Proposal |
| D13 | 2026-11-30 | Scope: no own device integration, automations, alarm system, cloud | see the chapter [Scope in the overview](01-overview.md#scope-what-we-deliberately-do-not-build) | Proposal |
| D12 | 2026-11-30 | Project name housetwin (superseded by D32) | English, covers the full scope, no collision found; domains and trademark still to be checked | Proposal |
| D11 | 2026-11-30 | Concept divided into eight parts, later as `docs/` in the repo | the concept is growing; new contributors need a short entry point | Decided |
| D10 | 2026-11-30 | Three layers (data foundation, integrations, presentation), each with core and loadable packages | core for Mara and Renate, packages for Ben | Decided |
| D9 | 2026-11-30 | Platform-neutral integrations: Home Assistant, Homey and others as equal packages | users have different platforms | Decided |
| D8 | 2026-11-30 | Guided onboarding from the outside in (address, public data, own area, rooms, furnishing, smart home) | the first steps decide adoption | Decided |
| D7 | 2026-11-30 | Focus persona 65+ (Renate) and German-speaking IT novice (Mara) | yardstick for onboarding and everyday use | Decided |
| D6 | 2026-11-30 | Project name, code and manual in English; German as the first additional language; internal discussion in German | international community, German-speaking users | Decided |
| D5 | 2026-11-30 | Three perspectives: quality, security (primarily after the fact), development | fast development with quality and safeguards | Decided |
| D4 | 2026-11-30 | Manual as a by-product, always up to date with screenshots; goal: no manual needed | user guidance instead of instructions | Decided |
| D3 | 2026-11-30 | Never personal data in the project; automatic safeguards in CI | public repo, private house data | Decided |
| D2 | 2026-11-30 | Release early, release often; use GitHub Actions as much as possible | fast feedback, little manual work | Decided |
| D1 | 2026-11-30 | Open source as a public GitHub repo, target picture tablet in the hallway | joint development, reuse | Decided |

## Appendix to D12: name check

| Name | International pronunciation | Fits the scope | Collisions | Verdict |
| --- | --- | --- | --- | --- |
| **DomusVox** (decided) | Latin, pronounced the same in German and English | yes: house and voice, fits "Homes speak human" | no hits in TMview; domain will be registered later | decided (D32) |
| **housetwin** (earlier recommendation) | simple, two well-known words | yes: "digital twin" is the established technical term | no product and no repo of that name found | descriptive, easy to find; weaker as a brand because generic |
| hallglance | simple | only the hallway check | "Glance" is taken in the smart home space, including a [wall tablet app for Homey](https://community.homey.app/t/anyone-interested-in-my-glance-wall-mounted-ipad-app/86029.md) | good as the name of the hallway view, too narrow for the project |
| homeglance | simple | like hallglance | [HomeGlance](https://gethomeglance-com.pages.dev/) exists as an app | ruled out |
| hallwaytwin | simple, but long | tied closely to the hallway | none found | second choice |
| dwelltwin | "dwell" is unfamiliar to non-native speakers | yes | none found | needs explanation |

Checked on 2026-11-30: GitHub search, npm and PyPI (all free), web search for products with the same name. Open: domains and trademark search (DPMA, EUIPO). The hallway view is to be called "Hallway View" or "Flurblick" in the UI.
