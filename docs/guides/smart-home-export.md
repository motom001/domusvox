# Share results with the smart home

DomusVox works out things no hub knows by itself: whether something is still open before you leave, which maintenance is due, later airing advice, mould risk and Wi-Fi coverage. Home Assistant, Homey and MQTT can read these results, so you see them on your PC and use them in automations without a tablet (epic [#540](https://github.com/motom001/domusvox/issues/540)).

Only DomusVox's own results go out. A window sensor that comes from Homey stays Homey's; DomusVox never sends it back as a second sensor (one device, one source).

## What goes out

| Group | Values | Default |
| --- | --- | --- |
| Status | house status (ok, attention), something open, open and tilted windows, open doors and gates, lights on, unreachable devices; open and lights on per room | on |
| Maintenance | status per entry (ok, soon, due), next date, number due | on |
| Climate | airing advice per room (none, air now, fan running, fan helping), mould risk per room (none, watch, risk), rooms to air, rooms with mould risk; never the humidity itself | on |
| Electrical | voltage drop, cable loss, cable too thin per circuit (planning values) | off |
| Tablets | per tablet: online, battery, where it opens; never for a hub limited to a flat | on |

Which groups go out is chosen for each home, in the Workbench with that home open. A home without a choice of its own uses the one made before.

Each value has a stable key (for example `room.kitchen.open`), a data type (binary, number, enum, text, date, event), a unit where it has one, and its basis (measured, assumed, planned).

## Home Assistant and Homey

Both have a ready-made client that pairs and subscribes for you:

| Hub | Client | Install |
| --- | --- | --- |
| Home Assistant | [domusvox-clients-homeassistant](https://github.com/motom001/domusvox-clients-homeassistant) | HACS, as a custom repository of type *Integration* |
| Homey (Pro and Self-Hosted Server) | app `de.domusvox` in [domusvox-clients](https://github.com/motom001/domusvox-clients/tree/main/homey) | `homey app install` for now, App Store later |

Both find DomusVox by themselves and wait until you let them in from the Workbench (see below); otherwise enter DomusVox's address and a code from the Workbench. In Home Assistant each room becomes a device in its area; in Homey you add the house first, then the rooms you want. For Home Assistant use either the integration or MQTT, not both, or every value shows twice.

## Found by itself

DomusVox announces itself in the home network over mDNS as `_domusvox._tcp` (TXT: `version`, `id`). When you add a device, Homey and Home Assistant offer the DomusVox they found, so you type neither an address nor a code:

1. The hub asks once: `POST /api/pair/hub/request` with `{ "name": "Homey Pro" }`. The answer is `{ id, token, expires }`, valid for 10 minutes. The same name from the same address replaces its earlier request; at most 5 wait at once.
2. The Workbench shows it under **Tablets → Share with the smart home → Waiting to connect**. Whoever sets up chooses *Read* or *Read and act* and lets it in, or turns it away.
3. The hub asks with its token: `POST /api/pair/hub/request/<id>` with `{ "token": "…" }`. 202 while it waits, 201 with `{ tablet, key }` once it is let in (the key comes once), 403 if it was turned away, 410 when the time ran out.

The announcement stops with `DOMUSVOX_MDNS=off`, and never runs while DomusVox listens on the loopback address only. In Docker it needs the network of the host (`network_mode: host`, see `deploy/docker-compose.yml`); without it, use the code below.

## Pair a hub with a code

A hub pairs like a hallway tablet and gets the same rights: its role, and its flats once flats are set up.

1. In the Workbench under **Tablets → Share with the smart home**, tick what goes out, enter a name (for example "Home Assistant") and choose **Show code**. Without the Workbench: `POST /api/tablets/pairings` with `{ "name": "Home Assistant", "role": "view", "kind": "hub" }` from a set-up device.
2. The hub sends the code once: `POST /api/pair/hub` with `{ "code": "…" }`. The answer holds its key (`dvx_…`) once; the hub keeps it and sends it as `Authorization: Bearer dvx_…`.
3. The hub reads `GET /api/export` (all values now) and keeps `GET /api/export/events` open: first an `entries` event with everything, then `changed` with `{ entries, removed }`.

With several homes on the server, add `?home=<id>`.

## What a hub may do

A hub acts only with its own key (`Authorization: Bearer dvx_…`), never with a browser's cookie, and only on what it reads itself: `POST /api/export/actions`.

| Action | Body | Role of the hub |
| --- | --- | --- |
| Mark maintenance done | `{ "action": "maintenance_done", "entry": "<id>", "date": "YYYY-MM-DD" }` (date optional, default today) | switch |
| Reload, back to start, wake a tablet | `{ "action": "tablet_command", "tablet": "<id>", "command": "reload" }` (`start`, `wake`) | switch |
| Where a tablet opens | `{ "action": "tablet_start_view", "tablet": "<id>", "view": "3d" }` (`plan`, `list`) | set up |

A hub paired with the role *view* only reads. Maintenance done is saved as a new version under the hub's name, like a change from a tablet.

## MQTT

If you run a broker (zigbee2mqtt brings one), DomusVox can publish its results there itself. Home Assistant then makes the entities by itself through MQTT discovery; ioBroker, openHAB and Node-RED read the same topics.

| Variable | Meaning |
| --- | --- |
| `MQTT_URL` | `mqtt://broker:1883`, or `mqtts://broker:8883` with TLS |
| `MQTT_USERNAME`, `MQTT_PASSWORD` or `MQTT_PASSWORD_FILE` | the broker's sign-in, if it asks for one |
| `MQTT_BASE_TOPIC` | default `domusvox` |
| `MQTT_DISCOVERY_PREFIX` | default `homeassistant` |
| `MQTT_LANGUAGE` | `en` (default) or `de`: names of the entities in Home Assistant |

Topics: `domusvox/status` (online, offline), `domusvox/<home>/<key as path>` with the value, for example `domusvox/demo/room/kitchen/open`, and `…/attributes` with extras as JSON. Everything is retained. Each room becomes a device in Home Assistant, placed in the area with the room's name.

Everyone who may read the broker sees the whole house. For flats, give each tenant their own broker user that may only read their branch; flats get their own branches once the Workbench offers them ([#534](https://github.com/motom001/domusvox/issues/534)).

## Privacy

Home Assistant keeps values for a long time. Open windows, lights and airing show when someone is at home, so only status and maintenance go out by default. Camera pictures, names of people or Wi-Fi clients, notes and documents never go out.
