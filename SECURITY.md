# Security policy

**English** · [Deutsch](SECURITY.de.md)

Please report security problems **privately** via [GitHub private vulnerability reporting](https://github.com/motom001/domusvox/security/advisories/new), not as a public issue. We answer within 7 days.

**No rewards.** This project is maintained by one person in their spare time and has no bug bounty programme. We do not pay money or give rewards in kind for reports. If you like, we credit you in the release notes or the advisory. We do not answer requests that make a payment a condition.

If you accidentally committed a secret or personal data, tell the maintainers right away. Rotate the secret first; removing it from the history comes second.

## Supported versions

DomusVox is a preview before 1.0. Security fixes go into the latest release only.

## Verify a release

Every npm package, container image and file attached to a GitHub release is built by GitHub Actions from the release tag. It carries a signed build provenance and a software bill of materials (SBOM, CycloneDX and SPDX).

```sh
gh attestation verify domusvox-0.1.0.tgz --repo motom001/domusvox
gh attestation verify oci://ghcr.io/motom001/domusvox:0.1.0 --repo motom001/domusvox
npm audit signatures
```

## Automated checks

CodeQL, dependency review with licence check, Dependabot, a Trivy container scan, OpenSSF Scorecard, secret scanning (gitleaks) and a personal data check run on every pull request or weekly. See [Operations](docs/concept/08-operations-roadmap.md#security-process).
