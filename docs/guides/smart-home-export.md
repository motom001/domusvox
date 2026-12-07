# Share results with the smart home

DomusVox works out things no hub knows by itself: whether something is still open before you leave, which maintenance is due, later airing advice, mould risk and Wi-Fi coverage. Home Assistant, Homey and MQTT can read these results, so you see them on your PC and use them in automations without a tablet (epic [#540](https://github.com/motom001/domusvox/issues/540)).

Only DomusVox's own results go out. A window sensor that comes from Homey stays Homey's; DomusVox never sends it back as a second sensor (one device, one source).

## What goes out

| Group | Values | Default |
| --- | --- | --- |
| Status | house status (ok, attention), something open, open and tilted windows, open doors and gates, lights on, unreachable devices; open and lights on per room | on |
| Maintenance | status per entry (ok, soon, due), next date, number due | on |
| Electrical | voltage drop, cable loss, cable too thin per circuit (planning values) | off |

Each value has a stable key (for example `room.kitchen.open`), a data type (binary, number, enum, text, date, event), a unit where it has one, and its basis (measured, assumed, planned).

## Pair a hub

A hub pairs like a hallway tablet and gets the same rights: its role, and its flats once flats are set up.

1. Create a pairing code for a hub (Workbench → Tablets; until the Workbench offers hubs: `POST /api/tablets/pairings` with `{ "name": "Home Assistant", "role": "view", "kind": "hub" }` from a set-up device).
2. The hub sends the code once: `POST /api/pair/hub` with `{ "code": "…" }`. The answer holds its key (`dvx_…`) once; the hub keeps it and sends it as `Authorization: Bearer dvx_…`.
3. The hub reads `GET /api/export` (all values now) and keeps `GET /api/export/events` open: first an `entries` event with everything, then `changed` with `{ entries, removed }`.

With several homes on the server, add `?home=<id>`.

## Privacy

Home Assistant keeps values for a long time. Open windows, lights and airing show when someone is at home, so only status and maintenance go out by default. Camera pictures, names of people or Wi-Fi clients, notes and documents never go out.
