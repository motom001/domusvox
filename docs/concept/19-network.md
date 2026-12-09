# The home network

Routers, switches and access points are placed in the plan like any other element; the house knows their Wi-Fi radios and which port is connected to which. Guiding question: Mara's Wi-Fi drops in the living room, and Ben wants to see why and where a second access point would help before he buys one (#467).

## What the house knows

| Part | Holds | IFC |
| --- | --- | --- |
| **Device** | name, role, room, the element placed in the plan, position and height, its radios, the system it was read from | `IfcCommunicationsAppliance` with a predefined type (below) |
| **Radio** | band (2.4, 5 or 6 GHz), channel, width, transmit power (dBm) | none; DomusVox's own attribute |
| **Link** | both ends (device and port), medium (cable, mesh, powerline), speed, PoE | `IfcCableSegment` for a cable; Brick `connectsTo` names both ends |

| Role | In German | Predefined type |
| --- | --- | --- |
| router | Router | `ROUTER` |
| switch | Switch | `NETWORKHUB` |
| access point | Accesspoint | `NETWORKAPPLIANCE` |
| repeater | Repeater | `REPEATER` |
| NAS | NAS | `COMPUTER` |
| other | anderes | `NOTDEFINED` |

The elements themselves are the ones the registry already has: access point, network switch and NAS in `building_services`, the data socket in `electrical`. Cables drawn in the plan are the fork's service lines of kind `network`.

## Placed in the plan

A piece placed in the floor plan editor that is a known network element (router, access point, switch, NAS, DECT base and repeater, phones, fax, network and phone sockets from the official packages) counts as a network device at once, with its role and radios taken from the element (#609, `placedNetworkDevices`). It is not stored twice: only when something is changed about it (a channel, a link) is it kept in `network`, attached to the piece. The IFCX layer and the readers of FRITZ!Box, Omada and UniFi work with what is kept.

## Kept apart: what changes by the minute

What the house keeps is versioned with it: devices, radios as set, links. Whether a device is online, how many clients are connected and which channel a radio picked by itself is state from the system that runs the network and is never stored. Names and MAC addresses of clients are neither stored nor shown, only their count.

## Connection and route

A link is the connection stage of [chapter 18](18-connections-routes.md): A is connected to B, wherever the cable runs. Links appear in the common view of all connections with kind `network`. Where the cable runs is the route stage: a service line of kind `network` in the plan that names its connection.

## Systems that lead

FRITZ!Box (TR-064, only in the home network), TP-Link Omada (Open API of the controller) and UniFi (API key) know channels, ports and which device hangs where. DomusVox reads them, never writes: what comes from there is locked in DomusVox and labelled with its source; changes are made there. Each is a package of its own on the home server (D9, D64), because the smart home hubs (Homey, Home Assistant) pass on presence but neither topology nor radio channels.

Every package turns its answer into one reading (boxes with role and radios, links between them, a client count per box), and the core merges it (`network-sync.ts`): devices and links are matched by `source`, a new box arrives without a place for the person to put it in the plan, position, room and height stay the person's, links drawn by hand stay, and a box the system no longer reports is named, not deleted. Clients are only counted; their names and addresses are dropped inside the package, before anything is kept.

The FRITZ!Box (`domusvox-fritzbox`, #522) answers its mesh list: Hosts:1 `X_AVM-DE_GetMeshListPath` over TR-064 with digest login, then a JSON file. The mesh master is the router, a mesh box reached by cable an access point, one reached over Wi-Fi or powerline a repeater; its `AP:2G`/`AP:5G`/`AP:6G` interfaces are the radios with their current channel.

The FRITZ!Box also answers its DECT list (`X_AVM-DE_Dect:1`, #531): each registered handset becomes a phone hanging on the base over DECT, a DECT repeater a repeater sending DECT. The base is the mesh master, or, with `FRITZBOX_READ=dect`, the FRITZ!Box as a DECT base of its own. Only name and kind are kept, not whether a handset is on right now.

Omada (`domusvox-omada`, #525) is read over the controller's Open API with client credentials: token, site, devices (gateway → router, switch, ap → access point; MAC as external id; uplink device and port; client count), then each access point's radios (actual channel, width, power). UniFi (`domusvox-unifi`, #525) is read over the Network integration API with an API key (`X-API-KEY`): sites, devices and each device's details (uplink device, radios by GHz with channel and width; consoles and gateways by model are the router). UniFi names no uplink port and no client count per box, so those stay empty.

On the home server each system is set up through its environment, the secrets stay there, and the Workbench view Network offers "Read from …" for each one set up (`POST /api/network/<id>/read`, needs a device that may set up): FRITZ!Box with `FRITZBOX_PASSWORD` (or `_FILE`), `FRITZBOX_USER`, `FRITZBOX_ADDRESS` (default `http://fritz.box:49000`) and `FRITZBOX_READ` (`all`, the default, or `dect` for a FRITZ!Box that is only modem and DECT base while Omada or UniFi runs the network); Omada with `OMADA_ADDRESS`, `OMADA_ID`, `OMADA_CLIENT_ID`, `OMADA_CLIENT_SECRET` (or `_FILE`) and `OMADA_SITE`; UniFi with `UNIFI_ADDRESS`, `UNIFI_API_KEY` (or `_FILE`) and `UNIFI_SITE`. A controller or console with a certificate of its own is trusted through `NODE_EXTRA_CA_CERTS`, never by switching checks off.

A home network lies in one home. The first home that reads a system keeps it (`PUT /api/network/<id>/home?home=<id>`, kept in `integrations/network.json` in the data folder): from then on only that home lists and reads it, the others no longer see it. "Let go" in the view Network gives it back to no home. A system no home has taken yet shows in every home, as before.

## Wi-Fi coverage

The coverage is a rough estimate from distance and walls and always says so (`coverage.ts`, #469). It uses the COST-231 multi-wall model: the loss in the first metre (40 dB at 2.4 GHz, 46 dB at 5 GHz), a distance term with exponent 2.5, and a loss for every wall, door, window and slab on the straight line from the access point. The strongest access point counts. Reflections, furniture and the antenna pattern are left out.

| Wall material | Loss at 5 GHz | Guessed when |
| --- | --- | --- |
| drywall | 4 dB | inner wall under 12 cm |
| wood | 5 dB | outer wall under 15 cm |
| glass | 3 dB | never |
| aerated concrete | 8 dB | never |
| brick | 10 dB | outer wall, or inner wall from 12 cm |
| sand-lime brick | 12 dB | inner wall from 15 cm |
| concrete | 15 dB | never |
| metal | 30 dB | never |

Doors and windows lose 3 dB, a bare opening nothing. A slab loses 18 dB (concrete, the default) or 7 dB (wood). At 2.4 GHz walls lose 0.6 times as much, at 6 GHz 1.3 times. Walls and slabs can be given their material in the plan; values follow ITU-R P.2040 as the open planners Beamwise and Plexus use them.

Levels: good from −62 dBm (video calls), enough from −70, weak from −78, below that none. A room gets the level that at least 80 % of it reaches, shown as text per room as well as in the plan. To try an access point, place one in the floor plan editor: each room shows before → after, and Undo takes it away (see below). The Workbench view Network is the list of all boxes, with radios, channels, links, reading from the systems and the hints (#609).

## In the floor plan editor

With the Network topic chosen in openPlan3D's Topic menu, its bar offers **Radio: Off | 2.4 GHz | 5 GHz | DECT** (fork #271). openPlan3D tells DomusVox the choice (`control`); DomusVox works out the coverage of every floor from the house as it is drawn and sends it back as an `overlay`: a see-through colour per level inside the rooms (green good, light green enough, orange weak, soft red none) and one word per room (`plan-editor/coverage-overlay.ts`, #609). It follows every save, so moving an access point shows its reach at once. The bar says that it is a rough estimate. Rooms whose level changed since the choice was made say so (`weak → good`), so an access point placed to try shows what it brings; Undo takes it away again. Every placed device that needs Wi-Fi, DECT or a socket (wall tablet, smart speaker, camera, phones, fax, DECT base) gets a short label above it with what it finds there: the level and the metres to the next socket or phone socket (#472).

## Hints and checking a place

Hints are calm and never block (`network-hints.ts`): two boxes closer than 20 m on the same channel (on 2.4 GHz channels less than 5 apart overlap), a room no box reaches on any band, an access point, repeater or switch connected to nothing, a sending box without a place. Checking a place (#472) answers for a tablet, camera or speaker where it is planned: the room, the best Wi-Fi level there and the distance to the next socket drawn on that floor; if that is not good, the nearest better place within 1.5 m (good Wi-Fi, a socket within 1.5 m), shown dashed. Nothing is saved by checking.

## Phones and DECT

Phones belong to the same view (#531): a DECT base, a handset, a desk phone, a fax machine and the socket they plug into are boxes with the roles `dect_base`, `phone`, `fax` and `socket`. A socket keeps its plug type (`tae_nfn`, `tae_f`, `tae_nff`, `rj11`, or `rj45` for a network socket); in the plan it is the catalogue's phone socket with that type as its variant. A handset hangs on its base with a link of the medium `dect`, a base, fax or desk phone on a socket with `phone_line`, and an IP-DECT base on the network (often with PoE, also in multi-cell systems) with an ordinary `cable` link. The phone cable itself is the service line kind `phone` in the plan.

DECT is one more radio band (`dect`, 1.9 GHz). A FRITZ!Box can send Wi-Fi and DECT at once, a repeater either. The range uses the same estimate as Wi-Fi: 38 dB in the first metre, walls 0.55 times their loss at 5 GHz, a base sends with 24 dBm. Its levels differ because a handset hears weaker signals: good from −75 dBm, enough from −82, weak from −88. A base takes six handsets unless its radio says otherwise (`maxHandsets`); more registered handsets give a hint, so does a handset placed where DECT is weak. Checking a place can also look for DECT and for the next phone socket.

## IFCX layer

The layer `network` holds the devices as children of their space and the links as children of the building, each with DomusVox's own value in `domusvox::network` so it comes back unchanged.
