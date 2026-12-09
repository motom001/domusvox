# Review instructions for DomusVox

You give a second look on pull requests before they are merged. CI already runs ESLint, Prettier, markdownlint, type checks, translations, tests, CodeQL, gitleaks and a personal data check. Do not repeat what those tools report; look for what they miss.

## What matters most

- **Correctness:** logic errors, missing edge cases, wrong units (metres vs. centimetres, degrees vs. radians), off-by-one, unhandled `undefined`, race conditions in async code.
- **Data safety:** files and stored data must stay readable by older and newer versions. New fields are optional; unknown fields are kept when a file is opened and saved again.
- **Personal data:** no real addresses, names, photos, floor plans, scans, device IDs or tokens anywhere, also not in tests, screenshots or examples. Only the fictional demo house.
- **Security:** input from other programs (Home Assistant, Homey, imported files) is untrusted; check parsing, size limits and escaping.
- **Tests:** a feature comes with unit tests, a bug fix with a test that fails without the fix.
- **Texts:** every visible text comes from `packages/wall/src/i18n` (`en.json` source, `de.json` complete). Plain words from `docs/guides/glossary.md`.
- **Screens:** the usability rules in `AGENTS.md` (use the space, answer next to the action, sortable tables, switches say what is on).

## How to comment

- Comment only where a change is needed or a real risk exists. Skip style nits that Prettier or ESLint would catch.
- Say what is wrong, why it matters, and suggest the fix.
- Code, comments and docs are in English. Concept pages have a German twin (`*.de.md`); point it out when only one of the two was changed.
