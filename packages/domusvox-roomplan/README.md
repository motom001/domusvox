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
- Reads both RoomPlan exports: parametric (boxes with transforms) and mesh (meshes in
  world coordinates, groups that arrive as a single mesh).
- Splits a multi-room export (a whole flat in one scan) into rooms: the walls block a
  fine grid, each room grows from the label RoomPlan placed in it (`kitchen`,
  `bedroom`, …) until it meets a wall or a neighbour. Gaps where the scan missed a wall
  are shared fairly; doors between rooms belong to both.
- Reads glTF as well (GLB, `.gltf` with embedded data, or a zip of `.gltf` and `.bin`),
  with its own small reader: node names, transforms and vertex positions only.
  Materials, textures and photos in the file are never read. Polycam's layout is
  understood: `Walls/Wall_n`, `Openings/Doors/Door_n`, `Openings/Windows/Window_n`,
  `Floors/Floor_Kitchen` (one floor per room, named after its type, which then sets the
  room boundaries also where no wall is), furniture under `Objects`. Compressed meshes
  (Draco, meshopt) are reported as `compressed`.

```ts
import { importRoomPlan, inspectRoomPlan } from "@domusvox/roomplan";

const scan = importRoomPlan(new Uint8Array(await file.arrayBuffer()));
scan.rooms[0].outline; // [{ x: 0, y: 0 }, { x: 5, y: 0 }, ...] in metres
scan.rooms[0].openings; // doors, windows and openings with their wall

// What a scan contains, without any measurement, safe to share for support
inspectRoomPlan(bytes).counts; // { wall: 6, door: 1, window: 2, ... }
```

The file is read in memory and never sent anywhere.

## Models built by hand or generated

A floor plan modelled by hand or generated with a script (Blender, trimesh, …) is read
like a scan when it follows this layout. Best as GLB (or USDZ):

- Metres, Y up (as glTF defines), the floor at height 0. Each part is its own node
  with a mesh (a box is enough); groups around them are fine.
- Walls `Wall_1` … (or `Wand_01`), as boxes as long and thick as the wall.
- Doors `Door_1` (or `Tür_01`) from the floor to the top of the door. A lintel
  `Türsturz_01` above a doorway counts as a door up to its lower edge.
- Windows `Window_1` (or `Fenster_01`) from sill to top; open passages `Opening_1`
  (or `Durchgang_01`).
- One floor per room, named after its type: `Floor_Kitchen`, `Floor_Living_Room`,
  `Floor_Bedroom`, `Floor_Bathroom`, `Floor_Dining_Room`, `Floor_Office`,
  `Floor_Hallway`, `Floor_Other_1`. `Boden_01` counts as a room without a type.
- Furniture is optional; it is read only under a group `Objects`.

## Into the house

```ts
import { addScan, addScannedRoom, describeRescan, rescanRoom } from "@domusvox/roomplan";

// A new room with outline, walls, doors and windows (house model fields
// room.outline, apartment.walls, apartment.openings)
house = addScannedRoom(house, scan.rooms[0], {
  floorId: "ground-floor",
  roomId: "living-room",
  name: { en: "Living room", de: "Wohnzimmer" },
});

// A whole flat at once: rooms named after their RoomPlan label (en/de),
// walls and doors between rooms only once, with both rooms
house = addScan(house, flatScan, { floorId: "ground-floor" });

// Rescan one room: keeps id, name and devices (placed devices move along),
// fits the new scan onto the old room (four quarter turns, centred), joins it
// with the walls and doors it shares, and says what changed
const { house: updated, changes } = rescanRoom(house, "living-room", newScan.rooms[0]);
changes; // { areaBefore: 19.5, areaAfter: 19.8, doors: 0, windows: 1, openings: 0, fit: 0.05 }
describeRescan(changes, "de"); // ["Grundfläche 19,8 m² statt 19,5 m²", "Ein Fenster mehr"]
```

## Into the house outline

When the address assistant found the building outline, the rooms of a floor are
turned onto the building's sides and moved inside. All four quarter turns are
tried; windows must lie on outside walls, and where the person counted windows
per side for this floor, the counts decide which way round.

```ts
import { fitToOutline, floorInput, houseTarget, transformFloor } from "@domusvox/roomplan";

const target = houseTarget(house, "first-floor"); // outline, apartment part, windows per side
const [best, ...others] = fitToOutline(floorInput(house, "first-floor"), target);
house = transformFloor(house, "first-floor", best.transform); // rooms, walls, openings, devices
```

Then the outline can count for the outside and the scan for the inside:
`alignOuterWalls(house, floorId)` moves outside walls (up to 60 cm away, parallel)
onto the outline, half an outside wall inside it. A bay or recess the scan missed
becomes a step in the wall, windows and doors move with their wall, rooms grow or
shrink with it, and missing pieces of outside wall next to a room are added. The
outline decides: a window that names no wall (common in models from other apps)
moves into the outside wall it lies along, corners are closed, inside walls reach
the moved outside wall, and a wall seen twice is kept once.
`describeOuterWalls(changes, "de")` lists the changes for the person to confirm.

## Windows and doors without drawing

`addOpening(house, roomId, { kind, side, width, offset? })` puts a window,
door or opening on the north, east, south or west side of a room (the plan's
north is up), centred or `offset` metres from the west or north end. It works
for drawn rectangles and scanned outlines alike. A door on a wall another room
shares belongs to both rooms.

## The scan app's report

Polycam's "Floor Plan" export (a zip) has a CSV with one block per room and
one for the whole scan. `readScanReport(bytes)` takes the CSV or the whole zip
and keeps only the floor area per room, the living area and the compass
direction with its uncertainty. The address, latitude, longitude and altitude
in the file are skipped while reading and never kept.
`compareWithReport(house, floorId, report, language)` lists rooms whose area
differs by more than 7 % (the plan measures to the middle of the walls, the
app to the wall faces), rooms the plan lacks, and checks the compass against
the house outline; `describeReport` says it in words.

A scanned room keeps `scanTurn`, how far the plan is turned from the scan's
own frame (degrees clockwise). Polycam's compass is the direction of the
scan's x axis (right on the scan's own plan; checked with a real export), so
the scan's north lies `scanTurn + 90 - compass` degrees clockwise from the
plan's north. A compass less sure than ±20° is not used.

## Rooms scanned one by one

Rooms scanned separately are put together by naming a neighbour and a side, so
this works without a mouse. The room is placed against the neighbour, snapped
onto the edges around it (up to 30 cm by default), and the wall and door both
scans saw are kept once, with both rooms.

```ts
import { addRoomNextTo, joinSharedParts, moveRoom, snapRoom } from "@domusvox/roomplan";

house = addRoomNextTo(house, kitchenScan.rooms[0], {
  floorId: "ground-floor",
  roomId: "kitchen",
  name: { en: "Kitchen", de: "Küche" },
  neighbourId: "hallway",
  side: "below", // left, right, above or below, as seen on the floor plan
  align: "start", // or "centre", "end"
  quarterTurns: 1,
});

// Correcting by hand: move the room with its walls, doors and devices, then
// snap and join again
house = joinSharedParts(snapRoom(moveRoom(house, "kitchen", { x: 0.5, y: 0 }), "kitchen"), "ground-floor");
```

A long wall (e.g. along a hallway) takes in the shorter walls of the rooms
along it; doors in a shared wall connect both rooms.

## Privacy

A scan shows the inside of a home. Real scans never go into this repository:
`*.usdz`, `*.glb` and `*.gltf` are git-ignored, except the fictional scans in `fixtures/`,
which `fixtures/generate.py` creates with Pixar's USD library (`pip install usd-core`)
and `fixtures/generate_gltf.py` without any library.
