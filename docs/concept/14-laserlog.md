# Measuring with laserlog: the round trip

DomusVox knows the house from the address, a scan or a quick drawing. [laserlog](https://github.com/motom001/laserlog) measures it properly: room by room with a Bluetooth laser, door to door, with the room height and the windows. This page describes how a floor travels from DomusVox to laserlog and back. Guiding question: Mara should press one button to measure and one to come back, and nothing in her house should get lost on the way.

## Two systems, one lead

laserlog works fully on its own: projects, measuring, sketches and exports need no DomusVox. The link to DomusVox is optional and only adds the round trip. DomusVox leads for the whole home: it brings everything together, so the house, its rooms, furniture and devices live there, and laserlog only lends a floor for measuring.

## The path

1. **Start in DomusVox.** The house exists (address, outline, floors). On a floor, **Measure with laserlog** opens laserlog in the browser.
2. **laserlog takes the floor.** It creates one project for the floor ("Home · Ground floor") with one room per DomusVox room. Doors that DomusVox knows between two rooms are already joined door to door. Every value starts as ≈ estimated. A floor without rooms starts as an empty project.
3. **Measure in laserlog.** laserlog's own tour leads from room to room; nothing changes in DomusVox meanwhile.
4. **Back to DomusVox.** **Back to DomusVox** in laserlog opens the address DomusVox gave on the way out, with the measured floor.
5. **DomusVox takes it over.** It says in words what changes ("Kitchen 12 cm wider, window 2 new, height 2.48 m"), saves a version with the source "laserlog", and offers undo. The floor stays where it is on the outline of the house.
6. **Carry on** in openPlan3D: furnish, add lamps and devices.

A file stays as the fallback both ways: laserlog's openPlan3D export can already be loaded in DomusVox today ("Load file" in the openPlan3D section).

## Nothing is uploaded

Both directions use a link that carries the floor after the `#`, as DomusVox already does for openPlan3D: the payload is the key-sorted compact JSON, raw DEFLATE, base64url without padding. The part after `#` never reaches a server; laserlog stays a static page, DomusVox stays in the home network.

| Direction | Link |
| --- | --- |
| DomusVox → laserlog | `https://app.laserlog.de/#/domusvox/v1/<payload>` |
| laserlog → DomusVox | `<returnTo>#/laserlog/v1/<payload>` |

## The payload

Both directions carry the same envelope. The plan inside is openPlan3D's handoff format, version 1, which laserlog writes and DomusVox reads already.

```json
{
  "domusvoxRoundTrip": 1,
  "home": { "id": "h-3f2a", "name": "Home" },
  "floor": { "level": 0, "name": "Ground floor" },
  "returnTo": "http://nas.local:8080/plan-editor.html",
  "rooms": [{ "id": "kitchen", "section": 0, "outline": [[0, 0], [4.12, 0], [4.12, 3.12], [0, 3.12]] }],
  "turn": { "angle": -0.31, "pivot": { "x": 6.2, "y": 4.8 } },
  "plan": { "openplanHandoffVersion": 1, "walls": [], "doors": [], "windows": [], "sections": [] }
}
```

- **rooms** ties each DomusVox room id to its section in the plan. laserlog keeps the id with the room (a survey) and sends it back, also when the room was renamed or redrawn. A room laserlog adds has no id; DomusVox creates it.
- **outline** (DomusVox → laserlog only) is each room's outline on the wall centre lines; laserlog moves it in by half of each wall's thickness to the faces it measures.
- **turn** lays a house that stands at its street's angle along the axes, as for openPlan3D; laserlog keeps it and sends it back, and DomusVox turns the floor back.
- **returnTo** is only sent DomusVox → laserlog. laserlog shows its host on the button ("Back to DomusVox on nas.local") and only follows `http` and `https`.
- **Lengths** are metres. The plan keeps walls on their centre lines, as openPlan3D does; laserlog turns them into clear inner faces and back with each wall's thickness.
- **Measure states** (✓ measured, ≈ estimated, [x] calculated) go back per wall and opening in an extra block `laserlog`, so DomusVox can show what has been measured. DomusVox does not need them to take the plan.
- **No personal data** beyond what the person typed: no address, no coordinates. The home's name stays in the link, which is never uploaded.

## Matching

DomusVox matches rooms by id first, then by place (as with openPlan3D today: a room that stays where it was keeps its id, name, use and devices). Walls, doors and windows of that floor are replaced by the measured ones. Furniture and devices are not part of the trip: DomusVox keeps them in their room (today taking a plan from openPlan3D replaces furniture too; the round trip must not). Rooms that laserlog did not get back (deleted there) are listed in the change summary and only removed when the person takes the change over.

## Placement

A floor that came from DomusVox goes back with its first room where DomusVox had it; laserlog places the other rooms door to door from there. A floor measured in laserlog from scratch is fitted into the outline of the house, and can be moved and turned in openPlan3D.

## Later

- Several floors at once, with the stairs between them.
- The laser module (`src/laser` in laserlog) as a package. DomusVox's own walk (#270) that would have used it is gone (#591).
- openPlan3D's 3D view on the hallway tablet.
