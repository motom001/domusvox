# Published packages

DomusVox is published on these registries. Everything is built and published by the workflow [publish.yml](../.github/workflows/publish.yml) from a release tag; nobody publishes from a laptop.

| Registry | Package | Folder | Content |
| --- | --- | --- | --- |
| npm | `domusvox` | [npm/domusvox](npm/domusvox) | `npx domusvox`: the Hallway View with the demo house, no dependencies |
| npm | `@domusvox/core` (scope `@domusvox`) | [npm/core](npm/core) | house model, validation, integration interface, compiled from `packages/core` |
| GitHub Container Registry | `ghcr.io/motom001/domusvox` | [Dockerfile](../Dockerfile) | the same as `npx domusvox`, as a container for amd64 and arm64 |
| PyPI | `domusvox` | [pypi/domusvox](pypi/domusvox) | placeholder that reserves the name, published by hand |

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

1. Every merge to `main` updates the release pull request "chore: release x.y.0" (release-please). It lists what changed since the last release.
2. Merging the release pull request creates the tag `vx.y.0` and the GitHub release.
3. The workflow then builds the npm packages and the container image, creates the SBOMs (CycloneDX and SPDX) and the signed build provenance, publishes to npm and ghcr.io and attaches packages, SBOMs and checksums to the GitHub release.

## One-time setup (maintainer)

1. **npm organisation:** on npmjs.com, sign in, enable two-factor authentication and create the free organisation `domusvox` (this owns the scope `@domusvox`).
2. **First npm publish (once per package):** npm Trusted Publishing can only be configured for a package that already exists. If `domusvox` and `@domusvox/core` are not on npm yet, create a granular access token on npmjs.com (read and write, all packages, bypass 2FA, shortest expiry), store it as secret `NPM_TOKEN` in the GitHub environment `npm`, run *Actions → Release → Run workflow* with target `npm` (or let the first release do it), then delete the secret and revoke the token.
3. **npm Trusted Publisher:** for both packages, open *Settings → Trusted Publisher* on npmjs.com and choose GitHub Actions with owner `motom001`, repository `domusvox`, workflow `publish.yml`, environment `npm`. Then set *Publishing access* to "Require two-factor authentication and disallow tokens".
4. **PyPI pending publisher:** on pypi.org, sign in, enable two-factor authentication, open *Your account → Publishing → Add a new pending publisher* (GitHub): project `domusvox`, owner `motom001`, repository `domusvox`, workflow `publish.yml`, environment `pypi`.
5. **GitHub environments:** in the repository settings create the environments `npm` and `pypi` (optionally with yourself as required reviewer).
6. **Container image visibility:** after the first release, open the package `domusvox` under your GitHub profile → *Packages → Package settings* and set the visibility to public.
