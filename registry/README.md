# Registry placeholders

These minimal packages reserve the name DomusVox on the public package registries. They contain no functionality yet.

| Registry | Package | Folder |
| --- | --- | --- |
| npm | `domusvox` | [npm/domusvox](npm/domusvox) |
| npm | `@domusvox/core` (scope `@domusvox`) | [npm/core](npm/core) |
| PyPI | `domusvox` | [pypi/domusvox](pypi/domusvox) |

Publishing runs through the workflow [publish.yml](../.github/workflows/publish.yml) with Trusted Publishing (OpenID Connect). No registry token is stored in the repository or in GitHub secrets.

Rules for every package:

- Author is "DomusVox contributors", never a personal name or e-mail address.
- Licence Apache-2.0, link back to this repository.
- Raise the version before publishing again; a version can be published only once.

## One-time setup (maintainer)

1. **npm organisation:** on npmjs.com, sign in, enable two-factor authentication and create the free organisation `domusvox` (this owns the scope `@domusvox`).
2. **First npm publish (local, once):** npm Trusted Publishing can only be configured for a package that already exists. From a checkout of `main`:
   ```sh
   npm login
   cd registry/npm/domusvox && npm publish --access public
   cd ../core && npm publish --access public
   ```
   Without a terminal, the first publish can run through the workflow instead: create a granular access token on npmjs.com (read and write, all packages, bypass 2FA, shortest expiry), store it as secret `NPM_TOKEN` in the GitHub environment `npm`, run the workflow with target `npm`, then delete the secret and revoke the token.
3. **npm Trusted Publisher:** for both packages, open *Settings → Trusted Publisher* on npmjs.com and choose GitHub Actions with owner `motom001`, repository `domusvox`, workflow `publish.yml`, environment `npm`. Then set *Publishing access* to "Require two-factor authentication and disallow tokens".
4. **PyPI pending publisher:** on pypi.org, sign in, enable two-factor authentication, open *Your account → Publishing → Add a new pending publisher* (GitHub): project `domusvox`, owner `motom001`, repository `domusvox`, workflow `publish.yml`, environment `pypi`.
5. **GitHub environments:** in the repository settings create the environments `npm` and `pypi` (optionally with yourself as required reviewer).
6. **Publish:** *Actions → Publish packages → Run workflow* on `main`, target `pypi` (first time) or `all`. Versions that already exist are skipped.
