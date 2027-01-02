# Published packages

DomusVox is published on these registries. Everything is built and published by the workflow [publish.yml](../.github/workflows/publish.yml) from a release tag; nobody publishes from a laptop.

| Registry | Package | Folder | Content |
| --- | --- | --- | --- |
| npm | `domusvox` | [npm/domusvox](npm/domusvox) | `npx domusvox`: the Hallway View with the demo house, no dependencies |
| npm | `@domusvox/core` (scope `@domusvox`) | [npm/core](npm/core) | house model, validation, integration interface, compiled from `packages/core` |
| GitHub Container Registry | `ghcr.io/motom001/domusvox` | [Dockerfile](../Dockerfile) | the same as `npx domusvox`, as a container for amd64 and arm64 |
| PyPI | `domusvox` | [pypi/domusvox](pypi/domusvox) | placeholder that reserves the name, weekly versions only |

The folders hold the package metadata; `scripts/build-packages.mjs` fills in the built files (`npm/core/dist`, `npm/domusvox/demo`) during the release. Try it locally:

```sh
npm ci && npm run build && npm run build:packages
node registry/npm/domusvox/bin/domusvox.js
```

Rules for every package:

- Author is "DomusVox contributors", never a personal name or e-mail address.
- Licence Apache-2.0, link back to this repository.
- Versions are set by release-please (see [Releases](../docs/concept/08-operations-roadmap.md#releases-and-versioning)); never change them by hand.

## How a release happens

Three channels (D42), all run by [publish.yml](../.github/workflows/publish.yml):

| Channel | When | Version | Install |
| --- | --- | --- | --- |
| `next` | nightly, if `main` changed | `0.4.0-next.17` | `npx domusvox@next`, `ghcr.io/motom001/domusvox:next` |
| `beta` | every Monday, or when the release pull request is merged by hand | `0.4.0` | `npx domusvox@beta`, `ghcr.io/motom001/domusvox:beta` |
| `latest` | daily check: newest beta after 7 days, no open `severity:critical` issue | `0.4.0` | `npx domusvox`, `ghcr.io/motom001/domusvox` |

1. Every night a `next` pre-release bundles the changes of the day. Every merge to `main` updates the release pull request "chore: release x.y.0" (release-please).
2. On Monday the workflow merges the release pull request once all required checks have passed on it. That creates the tag `vx.y.0` and the GitHub release (marked as pre-release), publishes npm (`beta`), the container image (`x.y.0`, `beta`) and PyPI, and attaches packages, SBOMs and checksums to the release.
3. The daily promotion moves npm `latest`, the container tags `latest` and `x.y` and the "latest release" mark on GitHub to that version.

Manual runs: *Actions → Release → Run workflow* with `next` (pre-release now), `beta` (cut now), `promote` (check the promotion now; with a version such as `0.6.0` that beta becomes `latest` at once, for an urgent fix), `release` (publish the current version again) or `pypi`.

## One-time setup (maintainer)

1. **npm organisation:** on npmjs.com, sign in, enable two-factor authentication and create the free organisation `domusvox` (this owns the scope `@domusvox`).
2. **First npm publish (once per package):** npm Trusted Publishing can only be configured for a package that already exists. If `domusvox` and `@domusvox/core` are not on npm yet, create a granular access token on npmjs.com (read and write, all packages, bypass 2FA, shortest expiry), store it as secret `NPM_TOKEN` in the GitHub environment `npm`, run *Actions → Release → Run workflow* with target `npm` (or let the first release do it), then delete the secret and revoke the token.
3. **npm Trusted Publisher:** for both packages, open *Settings → Trusted Publisher* on npmjs.com and choose GitHub Actions with owner `motom001`, repository `domusvox`, workflow `publish.yml`, environment `npm`. Then set *Publishing access* to "Require two-factor authentication and disallow tokens".
4. **PyPI pending publisher:** on pypi.org, sign in, enable two-factor authentication, open *Your account → Publishing → Add a new pending publisher* (GitHub): project `domusvox`, owner `motom001`, repository `domusvox`, workflow `publish.yml`, environment `pypi`.
5. **GitHub environments:** in the repository settings create the environments `npm` and `pypi` (optionally with yourself as required reviewer).
6. **Release token:** create a fine-grained personal access token on GitHub (*Settings → Developer settings → Fine-grained tokens*): only the repository `motom001/domusvox`, permissions *Contents* and *Pull requests* read and write, expiry one year. Store it as repository secret `RELEASE_PLEASE_TOKEN`. Without it the release pull request gets no checks and the weekly beta stops at the ruleset. Renew it before it expires.
7. **Container image visibility:** after the first release, open the package `domusvox` under your GitHub profile → *Packages → Package settings* and set the visibility to public.
