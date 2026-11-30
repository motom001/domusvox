# @domusvox/roomplan

Imports room scans from iPhone and iPad apps that use Apple RoomPlan (for example
Polycam in room mode) and turns them into floor plan rooms for DomusVox.

- Reads the USDZ export, with text (USDA) or binary (USDC) layers inside, using the
  USD parser of [three.js](https://threejs.org). Plain JavaScript, no native code,
  runs in the browser and in Node.js.
- Finds walls, doors, windows, openings and furniture by their RoomPlan names
  (`Wall0`, `Door0`, `Window0`, `Opening0`, furniture under `Object_grp`).
- Turns the scan so the walls run along the axes, moves it to start at 0/0 and
  chains the walls into the room outline (also for L-shaped rooms).
- Puts each door, window and opening on its wall, with width, height and sill height.

```ts
import { importRoomPlan, inspectRoomPlan } from "@domusvox/roomplan";

const scan = importRoomPlan(new Uint8Array(await file.arrayBuffer()));
scan.rooms[0].outline; // [{ x: 0, y: 0 }, { x: 5, y: 0 }, ...] in metres
scan.rooms[0].openings; // doors, windows and openings with their wall

// What a scan contains, without any measurement, safe to share for support
inspectRoomPlan(bytes).counts; // { wall: 6, door: 1, window: 2, ... }
```

The file is read in memory and never sent anywhere.

## Privacy

A scan shows the inside of a home. Real scans never go into this repository:
`*.usdz` is git-ignored, except the fictional scans in `fixtures/`, which
`fixtures/generate.py` creates with Pixar's USD library (`pip install usd-core`).
