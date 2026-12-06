# Tablets: pairing, roles and start room

DomusVox runs on a server in the home network (the NAS) and is shown on tablets: on the wall in the hallway, in the kitchen, in a guest flat. This page describes how a tablet joins the server, what it may do there, where it opens and how it is looked after from the Workbench. Guiding question: Ben pairs a tablet in one minute without typing a password on it, and Mara finds her way from the hallway without choosing anything.

User accounts (people with passwords, passkeys, roles per person, #14) come later and borrow from Ablago. Until then **the tablet is the unit**: a tablet has a name, a role and a start.

## Pairing (#413)

1. In the Workbench, **Tablets → Add a tablet**: name ("Hallway"), role and start.
2. DomusVox shows a QR code and a short code. Both work **once** and for **10 minutes**.
3. The tablet scans the QR code (or opens `/pair.html` and types the code). The server gives it its own **device key**.
4. The tablet is in the list at once. **Remove** takes effect immediately.

The device key is 32 random bytes with the prefix `dvx_`. The server keeps only its SHA-256 hash, as Ablago does with API keys; the key itself is never shown again. In a browser the key lives in an `HttpOnly`, `SameSite=Strict` cookie, so page scripts cannot read it; scripts use `Authorization: Bearer dvx_…`.

**Until the first tablet is paired the server stays open**, as today: everyone in the home network may do everything. The Workbench says so calmly and offers to pair this device first, as the one that sets up. Once one tablet is paired, the server **denies by default**: an unknown browser sees only the pairing page.

**A lost last setup device** is replaced with a **setup code** that only the server's log shows. The server prints it at start while no tablet may set up, or when started with `--recover` (`DOMUSVOX_RECOVER=1`). Whoever reads the NAS's log owns the server anyway. The last tablet that may set up cannot be demoted or removed while others remain.

## Roles (#414)

| Role | May | Example |
| --- | --- | --- |
| **View** | see the house, rooms, states | tablet in the guest flat |
| **Switch** | view, and switch lights, blinds, heating | hallway tablet, kitchen |
| **Set up** | switch, and everything in the Workbench: homes, versions, smart home systems, tablets | Ben's laptop |

The **server** checks the role on every request; the pages only hide what is not allowed, so nobody meets a switch that does nothing. A tablet that may only view shows states without switches. A tablet without "Set up" shows no Workbench, unless it is unlocked with the PIN (#129).

| Request | Needs |
| --- | --- |
| Pages and the app itself, `/pair.html`, `/api/pair` | nothing |
| `GET /api/devices`, events, `GET /api/homes…`, map cache, `/plan/` (3D view) | View |
| `POST /api/devices/command` | Switch |
| `/api/sources`, changes under `/api/homes`, `/api/tablets`, every other `/api/` | Set up |

## The Workbench on the wall (#129)

The hallway tablet usually has the role "Switch". To set something up right there, **Workbench** asks for a PIN; the right PIN unlocks "Set up" on this tablet for 15 minutes. Five wrong tries lock the PIN for five minutes. The PIN is set, changed or switched off by any setup device, so a forgotten PIN is reset from there. The server keeps only a hash of it (scrypt).

## Start room (#415)

Each tablet has its own start: **home, floor, room and view** (plan, 3D, list). The hallway tablet opens on its floor in the plan, with the hallway marked "You are here". After a while without touch it returns there, as the calm screen does. The start is kept on the server, so a reinstalled tablet keeps it.

## Looking after tablets (#416, #417)

What a web page can do by itself, every tablet can do:

| In the Workbench | How |
| --- | --- |
| Online, last seen, version | the tablet's open event stream and its reports |
| Battery and charging | Battery Status API, only where the browser offers it (Chrome on Android) |
| **Reload** | message over the event stream, the page reloads itself |
| **Go to start**, **change start** | message over the event stream |
| **Wake** the calm screen | message over the event stream |

What only the tablet's own software can do, DomusVox offers **optionally through Fully Kiosk Browser** (#417): its REST API (Remote Admin, PLUS licence) restarts the app (`restartApp`), turns the screen on and off (`screenOn`, `screenOff`), sets the brightness and, on rooted or provisioned tablets, restarts the tablet (`rebootDevice`). Address and password are entered in the Workbench and kept on the server in the data folder, never in a browser, like Homey's key. Only the buttons the tablet really offers are shown.

## Threat model in short

| Who or what | Protection |
| --- | --- |
| A guest in the home network, another app on the network | deny by default once a tablet is paired; roles checked on the server |
| A web page in the same browser (CSRF) | `SameSite=Strict` cookie, changes only from DomusVox's own pages (same origin) |
| A visitor at the wall tablet | role "Switch" without Workbench; PIN with lockout |
| A stolen tablet | **Remove** in the list; the key stops working at once |
| A leaked database or backup | only hashes of keys and PIN |
| Guessing a pairing code | 8 characters, once, 10 minutes; after 10 wrong codes every open code is dropped |
| The setup code in the log | printed only while no tablet may set up, or on `--recover` |

Not covered yet: encryption on the way. In the home network DomusVox speaks plain HTTP like most home servers; whoever opens it to the internet puts a reverse proxy with TLS in front.
