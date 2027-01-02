# Operations and roadmap

Target picture: how DomusVox is developed, checked, released and run in people's homes. Guiding principles: **release early, release often**; everything GitHub can automate is automated; never personal data in the repo; the manual is a by-product and always up to date. Values marked *(assumption)* are starting values; open points are listed at the end. The details below were added after the first export of the concept *(D34–D37)*.

```text
Issue → Branch → Pull request → Checks (auto) → Review → Merge (auto: docs) → Release (auto) → Update at home (backup first)
```

## Roles and perspectives

| Role | Who | Task | Rights in the repo |
| --- | --- | --- | --- |
| Maintainer | project founder, account `motom001` | direction, priorities, releases, final merge approval | admin |
| Collaborator | one colleague at the start | implementation, reviews, own packages | write; merge after review |
| AI assistant | Claude | concept, code, first reviews per perspective | works only via branches and pull requests; the author of a commit is always a human, Claude appears as co-author; may merge its own pull requests as the development perspective after green CI (D37) |
| Community | everyone | issues, discussions, translations, packages | fork and pull request |

**The five perspectives as review roles.** At the start, maintainer and collaborator share them. Claude can take on any perspective as a first review; approval stays with a human.

| Perspective | Checks | When | Label |
| --- | --- | --- | --- |
| Quality | usability, user guidance, manual; alignment with Mara and Renate | acceptance criteria before the feature, review in the pull request | `review:quality` |
| Security | privacy, access, attack surface, dependencies | primarily after the fact before each release; beforehand as a sparring partner for access, keys and network | `review:security` |
| Accessibility | screen reader, two-channel signals, motor skills, Easy Language; alignment with Jonas and Selin | requirement before the feature, test before the release | `review:accessibility` |
| Development | architecture, code, tests, performance budget | in every pull request | `review:dev` |
| Architect | building standards (IFC/IFCX, bSDD, IDS, BCF, DIN 277), import and export, data model and deviations from standards, official sources instead of hand entry, "this already exists"; jargon translated into plain words; alignment with Arne | when the house model, an import or an export changes; beforehand as a sparring partner for the data model | `review:architect` |

## Documentation

Concept and manual live as Markdown files in the repo under `docs/` and are published as a website on GitHub Pages via GitHub Actions *(proposal, D30)*.

| Option | For | Against |
| --- | --- | --- |
| **Markdown in the repo + GitHub Pages** (recommended) | changes go through pull requests with review and CI; docs and code share the same version; screenshots, links, spelling, accessibility and privacy are checked automatically; website with search and language switch | one-time setup of the website build |
| GitHub Wiki | quick to edit, no setup | separate repo without pull requests and without CI checks; no secret or PII scan; not tied to releases; no clean bilingual support |
| Markdown in the repo only, no website | simplest | hard for Mara and Renate to find and read; no search |

**Implementation:** MkDocs with the Material theme and a language plugin (English leading, German as a `*.de.md` file next to it). A workflow builds the site on every merge to `main`, checks links and missing translations and generates the screenshots from the demo house. With each release a version of the docs is frozen *(assumption)*. The website itself is accessible from the start (WCAG 2.2 AA).

## Ways of working

- **Issues in persona format** (D33): "As Mara, I want to see at a glance whether all windows are closed, so that I can leave without worry." The title names the core in a few words, e.g. "Connect to Home Assistant" (D41); the persona sentence goes into the body. The form asks for persona, use case (e.g. A1), feature (e.g. F17), acceptance criteria and the perspectives concerned. The bug form warns against real house data and screenshots from one's own home.
- **Labels and milestones:** every issue is tagged by the [tagging rule](#tagging-rule) (persona, type, size, severity for bugs, milestone; layer, perspective and feature recommended) and belongs to a goal-based [milestone](#milestones).
- **Project board** with the columns Idea, Ready, In progress, Review, Done; cards move automatically with issue and PR status.
- **Ready** means persona, use case, acceptance criteria and perspectives are known.
- **Done** means tests are green, German is complete, manual and screenshots are updated and the accessibility check is green.
- **Discussions** for ideas, questions and announcements.

## Branches, commits and pull requests

- `main` is always releasable and protected: no direct pushes, no force pushes, only via pull requests with green CI.
- Short branches per issue: `feat/F17-status-line`, `fix/...`, `docs/...`; squash merge.
- Commit messages in English following Conventional Commits (`feat:`, `fix:`, `docs:`); version number and changelog are derived from them.
- The author of every commit is a human. Work by Claude carries a `Co-Authored-By` line. DCO sign-off on every commit *(assumption, open)*.
- Pull request template: issue link, persona, screenshots from the demo house, checklist of the five perspectives.
- At least one review by a human; CODEOWNERS per layer. **Exception (D37):** pull requests of the development perspective (Claude) may be merged by Claude after green CI if commits, PR text and code contain no session links and no links to Claude sessions or artifacts; the co-author line stays. A CI check for such links is planned.

## Releases and versioning

- **Semantic Versioning.** Until 1.0 breaking changes are allowed but marked in the changelog. 1.0 comes when Mara and Renate manage without help, as defined in the missions.
- **Release automation (D40):** release-please collects commits in a release PR. Merging it creates tag, GitHub release and changelog. The section headings of the notes are in English and German ("New · Neu"); the entries come from the English commit messages, and a bilingual block with installation and verification is added to every release.
- **No version roadmap (D39):** versions count up as minor versions with every release; planning happens in goal-based [milestones](#milestones).
- **Channels (D42):** three channels, all automatic in GitHub Actions; nobody has to approve a release by hand.
  - `next`: every night the changes of the day are published together as a pre-release such as `0.4.0-next.17` (npm dist-tag `next`, container tag `next`), only if `main` changed; it can also be started by hand. At first `next` came with every merge; with several merges per hour that filled npm too fast (bundled daily since 2026-11-30). The container image `next`, however, is built again after every merge since 2026-12-09 (`main-image.yml`), so everything merged can be tried together; quick merges cancel the build still running. For developers and early adopters: `npx domusvox@next`.
  - `beta`: every Monday a scheduled run merges the release PR of release-please once all required checks have passed on it. The checks run because release-please works with a repository token (`RELEASE_PLEASE_TOKEN`); checks started by the workflow itself do not count for the ruleset. That creates a real version such as `0.4.0` with tag, GitHub release (marked as pre-release), changelog, SBOMs and build provenance (npm dist-tag `beta`, container tags `0.4.0` and `beta`, PyPI). Merging the release PR earlier by hand works too.
  - `latest`: a daily run promotes the newest beta to `latest` once it has been out for 7 days and no open issue carries `severity:critical` (npm dist-tag, container tags `latest` and `0.4`, GitHub release marked as latest). Only `latest` is what `npm i domusvox`, `docker pull ghcr.io/motom001/domusvox` and later the Home Assistant add-on install, so Mara and Renate only get versions that have proven themselves for a week. For an urgent fix, a maintainer makes a named beta `latest` at once (manual run, target `promote` with its version).
  - PyPI has no channels and gets the weekly versions only.
- **Per release (D40):** npm packages `domusvox` (`npx domusvox` starts the Hallway View with the demo house) and `@domusvox/core`, container image `ghcr.io/motom001/domusvox` for amd64 and arm64, the browser demo on GitHub Pages, a software bill of materials (SBOM, CycloneDX and SPDX) for the npm packages and the image, and signed build provenance (GitHub artifact attestations, npm provenance) for every file. Everyone can check with `gh attestation verify` that a file was built from this repository. The Home Assistant add-on follows with the milestone "My home"; a frozen docs version per release comes later.
- **First release:** 0.1.0 as a preview with the milestone "First look".

## GitHub Actions

| Workflow | Trigger | What it does |
| --- | --- | --- |
| `ci` | pull request, push | ESLint (strict, type-aware TypeScript rules, security and accessibility rules), Prettier, type check, translations, unit tests, build, accessibility check; static analysis of docs (markdownlint), workflows (actionlint with shellcheck), Dockerfile (Hadolint) and Python (Ruff) |
| `e2e` | pull request | Playwright against the demo house in tablet sizes, performance budget |
| `accessibility` | pull request | axe-core, contrast, keyboard operation |
| `i18n` | pull request | missing or unused translations; German must be complete |
| `privacy` | pull request, push | secret scan (gitleaks), personal data scan, image metadata (EXIF, GPS), session and Claude links |
| `security` | pull request, push, weekly | CodeQL (TypeScript, workflows, Python), dependency review with licence check, container scan with Trivy |
| `scorecard` | push, weekly | OpenSSF Scorecard: rates the project's security practices |
| `docs` | merge to `main` | build the website, check links, generate screenshots from the demo house, publish to GitHub Pages |
| `release` (`publish.yml`) | merge to `main`, nightly, Monday, daily | release-please; channel `next` nightly, weekly `beta` (checks and merges the release PR: npm, container image, PyPI, SBOM, signed build provenance), daily promotion to `latest` |
| `triage` | new issue or PR | labels, board, welcome message for first contributions |
| `issue-labels` | new or edited issue | persona, layer, perspective and feature labels from the form answers |
| `main-image` | merge to `main` | container image `next` with the newest state of `main`, about 3 minutes |
| `labels` | change to `.github/labels.yml` | sync the labels to GitHub (dry run on pull requests) |

**Sparing the runners.** All workflows share 20 runners for the whole account, openPlan3D included, and many pull requests are pushed at the same time. So:

- A new push cancels the still running checks of the previous push (`concurrency` with `cancel-in-progress`).
- `scripts/ci-changes.sh` tells `ci` and `security` which areas a pull request touches. A pull request that only changes documentation skips lint, tests and the browser check; the dependency review and the container scan run only when workflows, manifests or what goes into the image change. CodeQL runs for every language on every pull request, because the merge rule waits for each result. Skipped checks count as passed for the required checks. Pushes to `main`, the weekly run and manual runs always run everything, and a failed detection runs everything too.
- The browser check (`Build and accessibility check`) runs once a pull request is ready for review, not on every push to a draft. Open pull requests as drafts while they are still changing and mark them ready when they are done: that starts the browser check, and a draft can't be merged without it.
- Persona journeys and the preview image run only with the label `preview`.

Dependabot updates npm dependencies, actions, the container base image and Python tools weekly and in groups; security updates come at once. Runtime updates appear in the release notes ("deps"), the rest as maintenance. Like all pull requests of the development perspective, updates with green CI may be merged without waiting. Actions run with minimal permissions and are pinned to commit hashes.

## Security process

- **`SECURITY.md`:** vulnerabilities are reported confidentially via GitHub private vulnerability reporting. Answer within 7 days, fix of critical issues within 30 days *(assumption)*. The latest release is supported.
- **Automated:** secret scanning with push protection, Dependabot alerts and security updates, CodeQL, dependency review, Trivy container scan, OpenSSF Scorecard; findings are collected under *Security* in the repository.
- **Human:** a security review after the fact before every minor release; a threat model lives under `docs/` and is updated with new access paths or interfaces.
- **Disclosure:** GitHub security advisory, with a CVE where needed.
- **Accounts:** two-factor authentication required for everyone with write access.

## Licence and contributions

- **Apache-2.0** (D18), like the sister project Ablago: free use, with a patent clause. Files `LICENSE` and `NOTICE`.
- Contributions under the same licence, no extra agreement (no CLA).
- `CONTRIBUTING.md` (also in German) and `CODE_OF_CONDUCT.md` (Contributor Covenant).
- Third-party data such as OpenStreetMap (ODbL) and official geodata are loaded only at the user's home, not distributed in the repo; sources are credited in the interface.

## Communication

- **GitHub Issues** for bugs and concrete wishes, **GitHub Discussions** for ideas, questions and announcements. English is the default; a German category is welcome.
- **Release notes** in English and German, written so that Mara understands what changes for her.
- **Internal coordination** between maintainer and collaborator in German; every decision ends up in the decision log.

## Operations at the user's home

- **Installation**, three ways for residents: as a Home Assistant add-on with one click; as a Docker container for Homey and other systems on a home server, NAS or Raspberry Pi; as a browser demo without installation (demo house only). For developers additionally as an npm package (`npx domusvox`). Mara and Renate never need a command line. Technology and data storage: see [Architecture](05-architecture.md#technology-delivery-and-data-storage) (D35, D36). The tablet opens DomusVox Wall in a kiosk browser and is paired via QR code.
- **Updates:** Setup shows when a new release is available; only the public release list is queried, and this can be switched off. A backup is created automatically before every update; configurations are migrated, rolling back is possible. No updates without consent *(assumption)*.
- **Backups:** daily local backup of the house data (model, assignments, roles) with seven versions; export as one encrypted file, which also serves the handover when moving out. API keys and tokens are not part of the normal export.
- **Help:** a diagnostics export removes personal data automatically and can be attached to an issue.
- **Minimum hardware:** Raspberry Pi 4 or similar, tablet with a current browser *(assumption)*.

## Tagging rule

Every issue carries the following labels and a milestone (D38). The labels are defined as code in `.github/labels.yml` and synced by a workflow; change them there, not in the GitHub UI.

| Group | Labels | Rule |
| --- | --- | --- |
| Persona | `persona:mara`, `persona:renate`, `persona:ben`, `persona:lio`, `persona:greta`, `persona:pia`, `persona:viktor`, `persona:arne`, `persona:jonas`, `persona:selin`, `persona:klaus` | at least one: who is it for |
| Type | `type:feature`, `type:bug`, `type:docs`, `type:security`, `type:chore` | exactly one: what kind of work |
| Size | `size:S` (up to a day), `size:M` (a few days), `size:L` (a week or more, consider splitting) | exactly one, set during triage |
| Severity | `severity:critical`, `severity:high`, `severity:medium`, `severity:low` | bugs and security issues only |
| Milestone | see [Milestones](#milestones) | exactly one, set during triage |
| Layer | `layer:data`, `layer:integrations`, `layer:presentation`, `layer:operations` | recommended |
| Perspective | `perspective:quality`, `perspective:security`, `perspective:development`, `perspective:accessibility`, `perspective:architect` | recommended: who should look at it |
| Feature | `feature:F1` to `feature:F28` | recommended: link to [Features](03-features.md) |

New issues arrive with `status:triage`. A workflow reads the answers of the issue form and adds persona, layer, perspective and feature labels automatically. During triage the maintainer adds type, size, severity and milestone and removes `status:triage`.

## Milestones

We plan by goals, not by version numbers (D39). The goals follow the way a home is set up: first the building from the address, then the rooms, then the devices (D44). A milestone describes what a persona can do once it is reached. Versions count up automatically with every release, so a milestone can span several releases.

| Milestone | Goal | Personas in focus |
| --- | --- | --- |
| First look | The demo house runs in the browser and can be touched on the hallway tablet: Hallway View, accessible list view, English and German, start with one command, checks in CI | Mara, Jonas, Pia |
| Start from the address | Next goal. Onboarding begins with the address: building outline, orientation, height and parcel from public data, mark your own apartment in the building | Renate, Jonas, Ben |
| My rooms | The apartment gets its rooms: room scans from the phone put together into one floor plan, a floor plan image to draw on, rescan a single room | Renate, Ben |
| My home | The twin shows the live state of the real house: smart home connections (Homey first, D43) map their devices to the existing rooms, pairing and roles, running on a NAS | Ben, Mara |
| later | notices and signals, energy, Ablago, voice assistants, 3D view, more systems and languages | all |

New milestones are added when the previous goal is in sight.

## Open

- [x] Licence: Apache-2.0 (D18).
- [x] Merge rule: the development perspective may merge its own pull requests without session or Claude links (D37).
- [x] Release rhythm: channels next (nightly), beta (weekly), latest (after 7 days), D42.
- [x] Data storage as files plus SQLite behind a storage interface (D36).
- [x] No version roadmap, versions count up automatically (D39).
- [ ] DCO sign-off on every commit, or leave it out at the start?
- [ ] Chat channel next to GitHub Discussions (e.g. Matrix), now or later?
- [ ] Register a domain for DomusVox; trademark registration only when needed.
- [ ] Hosting of the demo and a place for long test runs.
- [ ] Target tablet and screen size.
