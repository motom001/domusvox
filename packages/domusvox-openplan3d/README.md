# @domusvox/openplan3d

Hands a DomusVox floor plan to [openPlan3D](https://openplan3d.com), a free floor plan
editor under the MIT licence, and reads its plans back (#187). openPlan3D adds what the
DomusVox editor leaves out on purpose: furniture from a catalogue, a 3D view, materials,
DXF and PDF.

```ts
import { houseToOpenPlan, openPlanLink, applyOpenPlan } from "@domusvox/openplan3d";

const plan = houseToOpenPlan(house, { language: "de" });
window.open(await openPlanLink(plan), "_blank"); // nothing is uploaded

// Back: the JSON saved in openPlan3D ("Export → Download interchange JSON")
const { house: next } = applyOpenPlan(house, JSON.parse(text), { newName });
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

## What is sent where

`openPlanLink` puts the whole plan, compressed, after the `#` of the link
(`#/import/v1/…`). Browsers never send that part to a server: the plan goes from this
page to the openPlan3D page in the same browser, and openPlan3D keeps it in the browser.
Plans too big for a link (about 260,000 characters) are saved as a file to open there.
No address, position or device is in the plan; only rooms, walls, openings, furniture
and the names of rooms and floors.

openPlan3D can also be hosted at home; `openPlanLink` takes its address.
