# Tablets: pairing, roles and start room

DomusVox runs on a server in the home network (the NAS) and is shown on tablets: on the wall in the hallway, in the kitchen, in a guest flat. This page describes how a tablet joins the server, what it may do there, where it opens and how it is looked after from the Workbench. Guiding question: Ben pairs a tablet in one minute without typing a password on it, and Mara finds her way from the hallway without choosing anything.

Person accounts (people with passkeys, passwords and two factors, roles per person) come in [Person accounts](24-accounts.md) (#683, D73). Tablets stay as they are: **the tablet is the unit on the wall**: a tablet has a name, a role and a start.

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

## Every tablet belongs to one home

A tablet hangs in one home, so it belongs to that home. When paired it belongs to the home open in the Workbench; in the list it can be given to another home. The server keeps it in its home: other homes, their devices, smart home systems, exports and network readers answer "not found", and a request without `?home=` is for its home. This holds for every role and also while the Workbench is unlocked with the PIN. A tablet of one home that sets up sees and pairs only the tablets of that home. A tablet with rights per flat belongs to the home of its flats; moving it to another home takes its flats away and leaves it able to view only.

Only a device that sets up may belong to **every home**, to manage them (chosen on purpose when pairing; always the first device). Tablets paired before belong to every home until one is chosen. AI keys and packages stay with the whole server; so only a device for every home manages AI keys.

## The Workbench on the wall (#129)

The hallway tablet usually has the role "Switch". To set something up right there, **Workbench** asks for a PIN; the right PIN unlocks "Set up" on this tablet for 15 minutes. Five wrong tries lock the PIN for five minutes. The PIN is set, changed or switched off by any setup device, so a forgotten PIN is reset from there. The server keeps only a hash of it (scrypt).

## Start room (#415)

Each tablet has its own start: **home, floor, room and view** (at a glance, plan, 3D, list). The hallway tablet opens on its floor at a glance; in the plan the hallway is marked "You are here". After a while without touch it returns there, as the calm screen does. The start is kept on the server, so a reinstalled tablet keeps it.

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

## Flats and rights per flat (#499, #500)

A house with several flats (Viktor's rental house, a two-generation house) groups its rooms into **zones** (IfcZone), also across floors:

| Kind | What | Example |
| --- | --- | --- |
| **Flat** | one home in the house | "Ground floor flat" |
| **Shared** | what the flats use together | stairwell, cellar, laundry, garden |
| **Other** | a small extra group, an exception | the guest room on its own |

A room is in at most one flat or shared zone; an "other" zone may overlap them. In the Workbench, **Flats** lists each zone with its rooms by floor, and the rooms that are in no flat yet. **A detached house needs none of this**: without zones the whole house is one zone, and nobody sees the word.

A tablet gets its rights **per zone** instead of for the whole house: Mara's hallway tablet may switch in "Ground floor flat" and in "Shared", and sees nothing of the flat above. The rule is an **allow list**: a tablet sees only what is in one of its zones. A new room, or a device that is in no room of its zones, stays invisible until someone puts it into a zone; nothing new leaks by accident. A block list ("everything but the upstairs flat") would show every new room to everybody and is therefore not offered. Single rooms are not given one by one; where one is needed, it gets a small zone of its own.

The **server** checks the zones on every request, like the roles:

| Request | With rights per zone |
| --- | --- |
| `GET /api/homes` | only the tablet's home |
| `GET /api/homes/<home>/versions/<id>` | the house cut down to the zones' rooms: their walls, doors, windows, furniture, devices and notes. Fuse box, network, notes about the whole house and the names of other flats stay out |
| other homes, `export.ifcx` | refused |
| `GET /api/devices`, events | only devices placed in the zones' rooms |
| commands, camera pictures | only devices in a zone the tablet may switch in |

"Whole house" stays the default: every tablet paired before keeps working as before. A tablet with rights per zone may view or switch, and in a flat also **set up** (next section). Later the same rights go to people (#14).

## Setting up a flat from its own tablet (#506)

In a flat, a tablet may also get **Set up the flat**: Mara places her own sofa and her own lamps from her hallway tablet, without asking Viktor for every lamp, and Viktor's plan of the house stays as he made it.

| Who | May change |
| --- | --- |
| The flat's tablet | furniture, devices and notes in the rooms of its flat |
| A tablet for the whole house | everything else: walls, doors, windows, rooms, flats, tablets, smart home systems, fuse box, network |

Such a tablet opens the Workbench at the floor plan and the smart home, and sees no other view of it. It still counts as a tablet that switches: it cannot pair tablets, change settings, or be the last tablet that sets up. In the shared zone there is nothing to set up from a flat; there "set up" is not offered.

The tablet only ever has its own flat, so what it saves is the house cut down to its zones. The **server merges** it into the whole house: it takes furniture, devices and notes in the flat's rooms from it and keeps everything else as the whole house has it. A save that changes anything else, a wall, a room, a zone, a lamp in the shared hallway, or that reuses the id of something outside the flat, is **refused as a whole** with a calm message ("Not saved: from this tablet only furniture, devices and notes in the rooms of your flat can be changed"). Each version is **named after the tablet** by the server, never by what the page says, so Viktor sees in the versions which flat changed what.

## Threat model in short

| Who or what | Protection |
| --- | --- |
| A guest in the home network, another app on the network | deny by default once a tablet is paired; roles checked on the server |
| A web page in the same browser (CSRF) | `SameSite=Strict` cookie, changes only from DomusVox's own pages (same origin) |
| A visitor at the wall tablet | role "Switch" without Workbench; PIN with lockout |
| The tablet of another home | belongs to one home; the server refuses every other home, also with the PIN |
| A stolen tablet | **Remove** in the list; the key stops working at once |
| A leaked database or backup | only hashes of keys and PIN |
| Guessing a pairing code | 8 characters, once, 10 minutes; after 10 wrong codes every open code is dropped |
| The setup code in the log | printed only while no tablet may set up, or on `--recover` |
| The tablet of another flat | rights per zone as an allow list, checked on the server; the house it gets holds only its zones |
| The tablet of a flat that sets it up | the server takes only furniture, devices and notes in that flat's rooms and refuses any other change as a whole; versions carry the tablet's name |

Not covered yet: encryption on the way. In the home network DomusVox speaks plain HTTP like most home servers; whoever opens it to the internet puts a reverse proxy with TLS in front.
