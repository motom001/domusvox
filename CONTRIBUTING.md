# Contributing to DomusVox

Thank you for helping. A few rules keep the project safe and understandable.

## Personas and use cases first

Every issue and every feature starts from a persona (see [Personas and use cases](docs/concept/02-personas-use-cases.md)). We write use cases in one of two forms:

- **As** <persona>, **I want** <...>, **so that I** <...>.
- **As** <persona>, **I have** <need or problem>, **so that I** <...>, **and what matters to me is** <...>.

The issue templates guide you through this. The **title** names the core in a few words, for example "Connect to Home Assistant" or "Shutter does not stop"; the persona sentence goes into the issue body. Every issue is tagged with persona, type, size and milestone (bugs also with severity); see the [tagging rule](docs/concept/08-operations-roadmap.md#tagging-rule). Labels are defined in `.github/labels.yml`; change them there in a pull request.

## Never personal data

No real addresses, names, photos, floor plans, scans, device IDs or tokens, not in code, issues, screenshots or examples. Use the fictional demo house. Every pull request runs a secret scan (gitleaks) and a personal data check (`python3 scripts/check_pii.py`). You can run both locally before you push.

## Workflow

- Work on a branch and open a pull request against `main`; `main` is protected.
- Name the branch after the issue it works on: `issue-<number>-<short-topic>`, for example `issue-356-flat-workbench`; for several issues `issue-344-345-<topic>`. Then anyone can see from the name alone which issue a branch belongs to. The pull request names the issue too ("Closes #<number>"), and GitHub deletes the branch after the merge.
- Code, commits, issues and docs are in English. Concept pages have a German version as `*.de.md` next to the English file.
- Preview the website locally:

  ```text
  pip install --require-hashes -r requirements-docs.txt
  mkdocs serve
  ```

  Then open <http://127.0.0.1:8000>.

## Checks before you push

**Tests are part of every change:** a new feature comes with unit tests (Vitest, next to the code as `*.test.ts`), a bug fix with a test that fails without it, and a parser of foreign input with property-based tests (fast-check, see `packages/core/src/fuzz.test.ts`). Pages of the Hallway View are covered by the browser accessibility test.

`npm run check` runs what the CI runs for code: ESLint (strict TypeScript, security and accessibility rules), Prettier, markdownlint, type check, translations and tests. `npm run format` fixes the formatting. Python scripts are checked with [Ruff](https://docs.astral.sh/ruff/) (`ruff check . && ruff format --check .`).

## Second look by Copilot

GitHub Copilot can review a pull request as a second reviewer. Its instructions are in [.github/copilot-instructions.md](.github/copilot-instructions.md). Each review costs AI credits and runs on GitHub Actions, so it is requested only where a mistake would be expensive, not for every pull request:

- large changes (roughly 400 changed lines or more),
- file formats, stored data and migrations,
- security, sign-in, tokens and input from other programs,
- releases and workflows in `.github/`.

Request it on the pull request page (*Reviewers → Copilot*) or with the API:

```text
gh api -X POST repos/<owner>/<repo>/pulls/<number>/requested_reviewers \
  -f 'reviewers[]=copilot-pull-request-reviewer[bot]'
```

Before merging, read every Copilot comment. Apply the ones that are right, answer the others in one line why not, and resolve the thread; open review threads block the merge. A Copilot review never replaces green CI, and a missing Copilot review does not block a merge.

## Texts and languages

Every text in the Hallway View comes from a message file in [packages/wall/src/i18n](packages/wall/src/i18n): `en.json` is the source, `de.json` must always be complete. In components, write `t("key")` instead of text; `npm run check:i18n` fails on hard-coded text and on missing or broken translations. Use plain words from the [glossary](docs/guides/glossary.md).

**Add a language:** copy `en.json` to a file named by the language code (for example `fr.json`) and translate the values, starting with `language.name` (the language's own name, e.g. "Français"). Nothing else is needed: the Hallway View offers the new language in its language switch.

## Commits and releases

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:` ...). They decide what appears in the release notes: `feat` under "New", `fix` under "Fixed", `perf`, `docs` and `deps` in their own sections; `chore`, `ci`, `refactor` and `test` stay out. Releases are created by release-please; see [registry/README.md](registry/README.md).

Pull requests are squash-merged, so the **PR title becomes the commit message** on `main` and must follow Conventional Commits too (for example `feat: QR sticker for the fuse box door`). The "PR title (Conventional Commits)" check enforces this. A plain title is invisible to release-please: the change is left out of the next release. If that already happened, add a block like this to the merged PR description and the next release picks it up:

```text
BEGIN_COMMIT_OVERRIDE
feat: QR sticker for the fuse box door
END_COMMIT_OVERRIDE
```

## Logo

The logo is a house that speaks: the wall runs into a speech bubble, and three level bars inside show a voice. The files live in [docs/assets/logo](docs/assets/logo):

| File | Use |
| --- | --- |
| `domusvox-wordmark.svg`, `domusvox-mark.svg` | On light backgrounds |
| `domusvox-wordmark-light.svg`, `domusvox-mark-light.svg` | On dark or coloured backgrounds |
| `domusvox-wordmark-mono.svg`, `domusvox-mark-mono.svg` | One colour only (print, stamps); the bars are cut out |
| `domusvox-app-icon.svg`, `domusvox-app-icon-maskable.svg` | App icons; the PNG icons in `packages/wall/public` are made from these |
| `favicon.svg` | Browser tabs; switches to white in dark mode |

Colours: ink `#1e1b4b`, indigo `#4f46e5`, light indigo `#a5b4fc` on dark. The name is always written in lower case in the wordmark. Keep the mark at least 16 px tall and leave free space of at least a quarter of its height around it. Please do not redraw, stretch or recolour it.
