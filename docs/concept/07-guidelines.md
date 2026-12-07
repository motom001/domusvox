# Guidelines

These rules apply from the first commit. They are derived from the personas and, where possible, checked automatically in CI. Values marked *(assumption)* are starting values that we refine with real tests.

## Usability

Goal: nobody needs a manual. The manual exists anyway, as a by-product, always up to date.

| Rule | Derived from | Check |
| --- | --- | --- |
| The state of the house can be grasped in 3 seconds: one status line, one message | Mara | test with people without prior knowledge *(assumption)* |
| No jargon in the UI ("Connect" instead of "integration") | Mara, Renate | glossary and review by the quality perspective |
| Touch targets at least 44 px on touch screens (36 px with a mouse, as in Ablago), contrast according to WCAG 2.2 AA *(assumption)* | Renate | automatic accessibility check in CI |
| One step per screen, progress visible, every step reversible and interruptible | Renate | review for every onboarding feature |
| Every automatic assumption is shown and can be corrected | Renate, Ben | review |
| Roles limit what is visible and operable | Lio, Greta | tests per role |
| Every new feature names a persona and a use case | all | required field in the issue and PR templates |
| Manual screenshots are generated automatically from the demo house, in English and German | Pia, project requirement | Playwright run on every release |

### Screens, forms and tables

Rules for every page of the Workbench and of Home, from a usability review of the Workbench forms (Thomas, December 2026). The shared building blocks carry them: the form classes in `packages/wall/src/styles.css` (`form-grid`, `form-field`, `form-hint`, `form-choice`, `form-short`) and `packages/wall/src/components/SortableTable.tsx`.

| Rule | Derived from | Check |
| --- | --- | --- |
| **Use the space.** A page fills the width beside the navigation. Where a list and the thing chosen from it belong together, use three columns: navigation, the list (e.g. the fuse boxes and their parts), the chosen item with its editing on the right. Narrower, the chosen item comes right under the list. Nothing scrolls sideways while there is room | Ben, Mara | browser test `e2e/layout.spec.ts` (sideways scrolling), screenshots in the PR |
| **The answer is next to the action.** What a tap changes or opens appears where the finger is: beside the tapped part, under the button, never far down the page. On a narrow screen the page scrolls the answer into view | Mara, Renate | review; e2e test for the fuse box side column |
| **A box or dot sits right before its text.** Checkboxes and radio buttons are never stretched or pulled away from their label; each option is one line `[ ] text` | Renate | browser test `e2e/layout.spec.ts` (fails when text is more than 20 px away or a box is wider than 32 px) |
| **Switches say what is on.** A toggle or choice shows its state in words or with a mark, not only by colour; the chosen entry of a list looks like the current page (frame plus side bar) | Renate | review, accessibility check |
| **The right element, compactly placed.** Short values (numbers, codes) get short fields side by side in a `form-grid`; long texts get the full width; a choice of up to five goes as radio buttons, more as a select; each label once, never twice for the same field | Ben | review, layout test |
| **Hints belong to their field.** A hint stands right under its field in small grey text (`form-hint`) and is linked with `aria-describedby`, not as a box elsewhere | Mara | review |
| **Offer only what makes sense.** Fields that mean nothing for the chosen kind are hidden; lists offer only valid choices, and a short hint says why (e.g. N terminals only behind an RCD) | Ben, Mara | review, unit tests of the rules |
| **Relations work both ways.** Where A hangs on B, it can be set at A ("hangs on") and at B ("what hangs on it?") | Ben | review |
| **Every table can be sorted.** A click on a column head sorts it, a second click turns the direction; the arrow shows the direction and `aria-sort` tells screen readers. Tables from 10 rows get a filter field above them | Ben, Renate | shared component `SortableTable.tsx`, review |
| **Calm look as in Ablago.** Few colours, fine lines, one accent for the main action and the current place | all | review against motom001/dms |

## Accessibility

If the house speaks human, it has to reach every person, including those who cannot see, cannot hear or cannot grip finely. Accessibility is therefore a perspective of its own alongside quality, security, development and the architect. The focus personas for it are Jonas (blind) and Selin (deaf).

- **Standard:** WCAG 2.2 level AA as the minimum, oriented towards EN 301 549 and BITV 2.0 *(assumption)*.
- **Two-channel principle:** Every message is visible and audible; important messages are additionally tangible (vibration) or shown as a light signal in the house. Never colour only, never sound only.
- **Screen reader:** All controls are labelled. Floor plan and 3D view always have an equivalent list view. Testing uses VoiceOver, TalkBack and NVDA.
- **Speech output:** The status is read aloud locally on the tablet, without cloud; volume and speed are adjustable.
- **Motor skills:** no required gestures, no time limits, full operation via keyboard and switch control.
- **Cognition and language:** Easy Language as a switchable variant, symbols always with text. Flashing warnings at most three times per second (epilepsy protection); the system's reduced motion setting is respected.
- **Checks:** automatic accessibility check (e.g. axe-core) on every pull request, a screen reader walkthrough before every release, manual screenshots with alt text, tests with affected people from the community *(assumption)*.

## Building standards (architect perspective)

People who plan and build houses already have a language, programs and standards for all of this. DomusVox does not rebuild what exists; it takes it over and translates it. The architect perspective looks at DomusVox the way an external architect would who gets a brief from a private person or a small business, starts with the requirements for a new build or a conversion and delivers a finished plan from his standard program. The focus persona is Arne, the architect (D56).

- **Standards before our own:** Before we model, store or exchange something, we check whether a standard covers it: IFC and IFCX (buildingSMART) for the building model, bSDD for terms and properties, IDS for what a handover must contain, BCF for notes on a component, DIN 277 and the German living space ordinance (WoFlV) for areas, CityGML/LoD2 and ALKIS for the building from official data. Where we deviate, the decision log says why.
- **"This already exists":** The perspective says so openly, also late: "you are rebuilding something that has existed for years", with a link to it. Then we decide whether we take it over, wrap it or really need our own.
- **Official sources before hand entry:** Address, parcel, outline, height, year of construction and similar come from official or open data where available (cadastre, LoD2, OpenStreetMap, energy certificate) and keep their source and licence.
- **Import and export without loss:** A plan from an architect's program comes in and goes back out. What DomusVox does not take over is listed, never dropped silently; element IDs stay the same on the way back.
- **Jargon in, plain words out:** Technical terms never reach the app. Every term has a plain word in the [glossary](../guides/glossary.md); an architect's handbook explains both directions so architects find their own words and see how they map to "homes speak human".
- **Checks:** a review by the architect perspective for every change to the house model, import or export; round-trip tests with example files from common CAD programs *(assumption)*; later feedback from practising architects in the community.

## Privacy and security

Never personal data in the project. This applies to code, issues, screenshots and examples.

- **House data stays local:** Address, floor plan, scans, device IDs and tokens live in a house configuration that never reaches the repo thanks to `.gitignore`. Examples only use the fictional demo house.
- **Automatic safeguards:** GitHub secret scanning with push protection, plus a secret and PII scan (e.g. gitleaks) as a required check before every merge; protected `main` branch with mandatory review.
- **No cloud requirement, no tracking:** Everything runs in the home network. There are no accounts with us and no telemetry.
- **Transparency towards the outside:** Every package explains before installation which data it sends to whom (the weather service, for instance, the location). During onboarding the assistant states openly that an address lookup reveals the address to the map service; offline import is always possible.
- **Guest mode without private data:** History, presence and cameras are not visible to guests; guest access expires automatically.
- **Access and keys:** Every access has the smallest necessary role. API keys are named, narrowly scoped, revocable and stored encrypted in the local secret store, never in the house configuration or the repo. Administrator actions on the hallway tablet only with a PIN.
- **Shared areas** are stored without neighbours' names.
- **Moving out and renting:** On handover the household level (history, roles, devices, notes) is deleted; only the building and apartment models are passed on as a file. Landlords see no tenant data unless tenants share it explicitly and revocably. There is no shared database between households.
- **Security review:** The security perspective reviews features primarily after the fact so development stays fast, and is available as a sparring partner.

## Language

- Project name, code, commits, issues, manual and discussions are in **English**.
- **German** is the first additional UI language and must be complete in every release; a CI check reports missing translations.
- No UI text is hard-coded; all texts live in translation files so the community can contribute more languages.
- Internal discussion happens in German; these concept documents live in English under `docs/concept/`, with the German version as `*.de.md` next to them.
