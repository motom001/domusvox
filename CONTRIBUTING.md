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
- Code, commits, issues and docs are in English. Concept pages have a German version as `*.de.md` next to the English file.
- Preview the website locally:

  ```text
  pip install -r requirements-docs.txt
  mkdocs serve
  ```

  Then open <http://127.0.0.1:8000>.

## Checks before you push

`npm run check` runs what the CI runs for code: ESLint (strict TypeScript, security and accessibility rules), Prettier, markdownlint, type check, translations and tests. `npm run format` fixes the formatting. Python scripts are checked with [Ruff](https://docs.astral.sh/ruff/) (`ruff check . && ruff format --check .`).

## Texts and languages

Every text in the Hallway View comes from a message file in [packages/wall/src/i18n](packages/wall/src/i18n): `en.json` is the source, `de.json` must always be complete. In components, write `t("key")` instead of text; `npm run check:i18n` fails on hard-coded text and on missing or broken translations. Use plain words from the [glossary](docs/guides/glossary.md).

**Add a language:** copy `en.json` to a file named by the language code (for example `fr.json`) and translate the values, starting with `language.name` (the language's own name, e.g. "Français"). Nothing else is needed: the Hallway View offers the new language in its language switch.

## Commits and releases

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:` ...). They decide what appears in the release notes: `feat` under "New", `fix` under "Fixed", `perf`, `docs` and `deps` in their own sections; `chore`, `ci`, `refactor` and `test` stay out. Releases are created by release-please; see [registry/README.md](registry/README.md).
