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

## Kept apart: what changes by the minute

What the house keeps is versioned with it: devices, radios as set, links. Whether a device is online, how many clients are connected and which channel a radio picked by itself is state from the system that runs the network and is never stored. Names and MAC addresses of clients are neither stored nor shown, only their count.

## Connection and route

A link is the connection stage of [chapter 18](18-connections-routes.md): A is connected to B, wherever the cable runs. Links appear in the common view of all connections with kind `network`. Where the cable runs is the route stage: a service line of kind `network` in the plan that names its connection.

## Systems that lead

FRITZ!Box (TR-064, only in the home network), TP-Link Omada (Open API of the controller) and UniFi (API key) know channels, ports and which device hangs where. DomusVox reads them, never writes: what comes from there is locked in DomusVox and labelled with its source; changes are made there. Each is a package of its own on the home server (D9, D64), because the smart home hubs (Homey, Home Assistant) pass on presence but neither topology nor radio channels.

## Wi-Fi coverage

The coverage is a rough estimate from distance and walls (COST-231 multi-wall model, wall loss by material) and always says so. It shows four levels, good, enough, weak and none, as text per room as well as in the plan. A trial access point can be moved freely to compare before and after; nothing is saved until it is accepted (#469 and following).

## IFCX layer

The layer `network` holds the devices as children of their space and the links as children of the building, each with DomusVox's own value in `domusvox::network` so it comes back unchanged.
