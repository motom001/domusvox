# Contributing to DomusVox

Thank you for helping. A few rules keep the project safe and understandable.

## Personas and use cases first

Every issue and every feature starts from a persona (see [Personas and use cases](docs/concept/02-personas-use-cases.md)). We write use cases in one of two forms:

- **As** <persona>, **I want** <...>, **so that I** <...>.
- **As** <persona>, **I have** <need or problem>, **so that I** <...>, **and what matters to me is** <...>.

The issue templates guide you through this. Every issue is tagged with persona, type, size and milestone (bugs also with severity); see the [tagging rule](docs/concept/08-operations-roadmap.md#tagging-rule). Labels are defined in `.github/labels.yml`; change them there in a pull request.

## Never personal data

No real addresses, names, photos, floor plans, scans, device IDs or tokens, not in code, issues, screenshots or examples. Use the fictional demo house. Every pull request runs a secret scan (gitleaks) and a personal data check (`python3 scripts/check_pii.py`). You can run both locally before you push.

## Workflow

- Work on a branch and open a pull request against `main`; `main` is protected.
- Code, commits, issues and docs are in English. Concept pages have a German version as `*.de.md` next to the English file.
- Preview the website locally:

  ```
  pip install -r requirements-docs.txt
  mkdocs serve
  ```

  Then open http://127.0.0.1:8000.
