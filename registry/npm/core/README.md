# @domusvox/core

**Homes speak human.** DomusVox is an open-source digital twin of the home, shown on a tablet in the hallway.

DomusVox Core holds the house model (building, apartment, household), its validation with understandable errors, the integration interface, the status summary and the storage interfaces. This is an early preview: the interfaces will still change before 1.0.

```sh
npm install @domusvox/core
```

```js
import { parseHouse, summarize } from "@domusvox/core";

const house = parseHouse(JSON.parse(text)); // throws HouseValidationError with readable messages
const status = summarize(house, states);
```

- ES module with TypeScript types, Node.js 22 or newer, no dependencies
- Project, concept and releases: <https://github.com/motom001/domusvox>
- Licence: Apache-2.0

Every release is built by GitHub Actions with [npm provenance](https://docs.npmjs.com/generating-provenance-statements); the software bill of materials (SBOM) is attached to the GitHub release.
