# @domusvox/openplan3d

Hands a DomusVox floor plan to [openPlan3D](https://openplan3d.com), a free floor plan
editor under the MIT licence, and reads its plans back (#187). openPlan3D adds what the
DomusVox editor leaves out on purpose: furniture from a catalogue, a 3D view, materials,
DXF and PDF.

```ts
import {
  applyOpenPlan,
  houseToOpenPlan,
  openPlanLink,
  readOpenPlanFile,
} from "@domusvox/openplan3d";

const plan = houseToOpenPlan(house, { language: "de" });
window.open(await openPlanLink(plan), "_blank"); // nothing is uploaded

// Back: a file exported from openPlan3D (its JSON, project ZIP or interchange JSON)
const plan = await readOpenPlanFile(new Uint8Array(await file.arrayBuffer()));
const { house: next } = applyOpenPlan(house, plan, { newName });
```

## Format

The plan is written in openPlan3D's handoff format, version 1 (its
`docs/handoff-format-v1.md`): Apple RoomPlan JSON with a few additions. Walls, doors,
windows, passages and furniture are blocks with `dimensions` in metres and a
column-major 4×4 `transform`; RoomPlan's x is the plan's x (east), its z the plan's y
(south). Doors and windows name their wall in `parentIdentifier`. Rooms are `sections`
with a point inside them, their kind (`label`) and their name (`displayName`). Each
floor is a `story`, its level.

Coming back, walls, doors, windows and passages replace those of the floors in the
file; rooms are found again from the walls, and a room keeps its name, use and devices
where it stays. Furniture is kept where it lies inside a room.

openPlan3D's own files come back the same way: its JSON export (the web project, in
centimetres, `floors[]` with `walls`, `doors`, `windows`, `rooms` and `furniture`) and
its project ZIP (`web.json` is taken, else `plan.json`, in metres). Rooms are matched by
the walls around them, names that only count rooms ("unidentified", "Room 4") are left
out, and names such as "Wohnzimmer" or "Kitchen" give the room its use. Catalogue ids
become DomusVox categories (`bed_queen` → `bed`, `fridge` → `refrigerator`). A scan made
there lies around the scanner, partly below zero; it is moved to start half a metre
from 0,0. Its DXF export is a drawing (lines on layers, no walls or rooms) and is not
read.

## What is sent where

`openPlanLink` puts the whole plan, compressed, after the `#` of the link
(`#/import/v1/…`). Browsers never send that part to a server: the plan goes from this
page to the openPlan3D page in the same browser, and openPlan3D keeps it in the browser.
Plans too big for a link (about 260,000 characters) are saved as a file to open there.
No address, position or device is in the plan; only rooms, walls, openings, furniture
and the names of rooms and floors.

openPlan3D can also be hosted at home; `openPlanLink` takes its address.

## Inside DomusVox

The container ships openPlan3D next to DomusVox (`bin/domusvox.js --openplan3d <dir|url>`,
set in the Dockerfile) and serves it under `/plan/`. The floor plan editor then opens it as a
layer over the work area: the plan goes in as a message, laid straight first
(`straighteningTurn`, `turnPlan`), with the further buildings on the plot
(`houseToOpenPlan(house, { plot: true })`, walls named `PLOT_PREFIX…` that never come back as
house walls) and the parcels as outlines (`parcelRings`); openPlan3D's embed mode hands back
every save. Nothing is downloaded, uploaded or sent outside this server.
openPlan3D's own project is kept next to the house in this browser, so furniture and materials
are there again next time, as long as the walls have not been changed in DomusVox since (#195).
Names of rooms and pieces changed in DomusVox are put into it (`withHouseNames`): DomusVox only
adds what it knows on top. A room a save from openPlan3D takes out is named in the bar, with its
devices and the room they are in now.

The furniture of the installed packages goes with the plan as openPlan3D's `catalog` (#200), its
models as `blob:` addresses of the page (packages live in the browser). A piece placed from it keeps
the element as `hostId` ("package:key", or "package:key:variant"; `hostIdForElement`), and coming
back it is that element again (`elementForHostId`). An element's looks go along as `variants` and
its optional parts as `parts`; the look a piece shows (its custom model's `variant.key`), its
`parts` and its `slotColors` come back as `variant`, `parts` and `colours` (option keys through
`colourKey`, #203, #237). Elements openPlan3D draws itself
(`ELEMENTS_IN_OPENPLAN3D`), doors, windows and stairs are not offered. The embed mode lives
on the `embed-mode` branch of the fork `motom001/openplan3d` and is pinned to one commit.
