# domusvox

**Homes speak human.** DomusVox is an open-source digital twin of the home, shown on a tablet in the hallway.

This is an early preview. It contains DomusVox Wall, the Hallway View, with a fictional demo house and simulated devices. It does not connect to a real home yet.

```sh
npx domusvox
```

Then open <http://127.0.0.1:4173/>. Options: `--port 8080`, `--host 0.0.0.0` (reachable from other devices in your network, for example a tablet).

- Requires Node.js 22 or newer, no further dependencies
- Project, concept and releases: <https://github.com/motom001/domusvox>
- Licence: Apache-2.0

Every release is built by GitHub Actions with [npm provenance](https://docs.npmjs.com/generating-provenance-statements); the software bill of materials (SBOM) is attached to the GitHub release.
