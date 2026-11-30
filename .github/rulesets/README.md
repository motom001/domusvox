# Repository rulesets

`main.json` protects the default branch. Import it once: *Settings → Rules → Rulesets → New ruleset → Import a ruleset*, choose `main.json`, check and *Create*. After a change to the file, delete the old ruleset and import it again.

What it enforces on `main`:

- changes only through pull requests, merged as squash; no force pushes, no deletion, linear history
- no approval required (single maintainer; the development perspective may merge after green CI, D37), but open review threads must be resolved
- required checks: lint and tests, build and accessibility, static analysis, secret scan, personal data check, website build, CodeQL (three languages), dependency review, container scan
- CodeQL findings of severity high or above, or errors, block the merge

Repository admins may bypass the rules **in pull requests only** (`bypass_mode: pull_request`). This is needed for the release pull request: release-please creates it with the workflow token, and GitHub does not start checks for such pull requests. Alternatively, store a fine-grained token with contents and pull request write access as secret `RELEASE_PLEASE_TOKEN`; the checks then run on the release pull request as well.

The check names must match the job names in `.github/workflows/`. When a job is renamed, update `main.json` in the same pull request.
