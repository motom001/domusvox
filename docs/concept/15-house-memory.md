# The house memory

A 3D floor plan shows what the house looks like and what is switched on. The house memory adds what the house should **remember**: when the heating was last serviced, where the manual of the washing machine is, that the water pipe runs behind the socket. The knowledge hangs right where the thing is: at a room, a device, a window, a wall or the whole house. Guiding question: Renate taps the hallway on the tablet and sees calmly that the smoke alarms are due, says "done" after checking them, and never needs a manual for it.

## What the house remembers

| Kind | Example | What is kept |
| --- | --- | --- |
| Maintenance | Check the smoke alarms, every 12 months | title, interval in months, every time it was done (day, optional note, optional proof) |
| Document | Manual of the heating, warranty of the dishwasher, photo of the type plate | title, kind (manual, data sheet, warranty, invoice, contract, photo, other) and where it is: a web address or a folder in Ablago |
| Note | "Fuse box behind the coat rack, top left" | title, text, day |
| Device details | Washing machine: Acme W 100, put in on 3 March 2024, warranty until 2 March 2027 | title, maker, model, day it was bought or put in, last day of the warranty (all optional) |

**Device life story:** a device or appliance with its details shows its life folded underneath: when it was put in, every maintenance done (with its note), every note and the end of the warranty, newest first. Shortly before the warranty ends (30 days), the room says so calmly; the status line stays quiet, because a warranty is no task. An Ablago deadline on the last day of the warranty is not shown again (#412).

The next date of a maintenance follows from the last time it was done. Never done counts as due, so a newly added maintenance asks for a first "done" instead of guessing a date. **Due** means the day has come; **soon** means within 30 days. Due maintenance appears in the status line and on the calm screen, soon-due only in the room. Nothing blinks or sounds; once it is done it is gone.

When someone adds a maintenance, DomusVox offers what is common for that part (smoke alarms yearly as in DIN 14676, backwashing the water filter every six months as in DIN EN 806-5, oiling window fittings yearly, pressing the RCD test button every six months on a fuse box with an RCD …), with the reason in one line. A suggestion is only an offer, never set on its own.

## Documents stay in Ablago

[Ablago](https://ablago.app/) is the self-hosted filing system for documents: folders, full-text search, deadlines, phone photos. DomusVox stores **no documents**, only links to them ([Architecture](05-architecture.md#house-memory-with-ablago)).

- **Ablago's interface** (`/api/v1`, checked on 2026-12-06): API keys with the level "read" (`Authorization: Bearer dms_…`), folders by search or view, one folder with its documents, reminders and tasks; the description is under `/api/openapi.json` of every installation.
- **The key stays on the server.** Like Homey, the Ablago address and key are entered once in the Workbench (or as environment variables) and live on the DomusVox server at home. Tablets ask the DomusVox server, which asks Ablago. Ablago does not allow pages of other addresses to call it directly, which fits this.
- **A link, not a copy:** the entry keeps the folder id, optionally one document id, and the title seen when linking. Tapping it opens the folder in Ablago in a new tab, where Ablago's own sign-in and rights apply.
- **Proof:** a maintenance's "done" can carry a document as proof, for example the heating engineer's invoice. Viktor can show every maintenance with its proof.
- **Without Ablago** everything works with web addresses; nothing in the house memory needs Ablago.
- **Photos at home (#410):** the one exception to "no copies" is a photo taken right at the room (the type plate, the pipe behind the wall). Where DomusVox runs on its own server, a document of the kind "photo" can be taken or chosen on the tablet. The page draws it anew at most 1600 pixels wide, as a JPEG, so what the camera wrote into the file (place, device) stays on the tablet, and sends it to the DomusVox server, which keeps it in the data folder next to the house versions (`photos/<home>/`), named by the SHA-256 of its bytes. The house keeps only that name; the photo never goes to another server. Only JPEG, PNG and WebP up to 8 MB are taken, recognised by their first bytes. The online demo has no server and offers only links.

Ablago also knows deadlines (end of warranty, notice periods). They show at the device that links the folder (#412), under "Deadlines in Ablago": planned reminders that are not paused and open tasks with a date, only those ahead, soonest first. One rule: **the same thing never reminds twice.** Ablago reminds of its deadlines, so they never enter the status line or the calm screen; and a deadline on the day a maintenance of the same part is due belongs to that maintenance and is not shown again. Any tablet that sees the house memory may see them (`GET /api/ablago/folders/<id>/deadlines`); searching Ablago still needs the setup right.

## Stored as a layer of its own

The house memory is part of the house and is versioned with it (D57, #52), but kept apart from building and apartment so that handing over a plan does not hand over private notes. In IFCX it is the layer **memory**:

- maintenance is an `IfcTask`, a document link an `IfcDocumentReference` with `Location`, a note has no class;
- each entry is a child of the part it is about (space, device, furniture, wall, opening, storey; the building for the whole house);
- the entry as DomusVox keeps it travels in `domusvox::memory`, so nothing gets lost on the way back.

This is close to what architects and facility managers already use: COBie hands over maintenance jobs and documents per component in the same way. The **maintenance proof** of a flat (#411) works like COBie's job sheet: one page per flat with every maintenance, the days it was done (newest first) and where each proof is. It takes the flat's own rooms and what is in them, the shared parts and the whole house, never another flat. Notes, the notes written at "done" and documents that are no proof stay out, and the page says so. It is printed or saved as a table (CSV) from the house memory; the days in the table stay YYYY-MM-DD so every spreadsheet sorts them.

## Who it is for

| Persona | Wish |
| --- | --- |
| Renate | sees calmly what is due in a room and says "done" right away |
| Mara | notices a due maintenance in passing in the status line |
| Viktor | links invoices and contracts from Ablago and can prove every maintenance |
| Ben | connects Ablago once on the server, with a read-only key |

## Stages

**First stage** (#405): the memory in the core with its layer (#406), in the room panel (#407), due maintenance in the status line (#408), links from Ablago (#409).

**Second stage:** the maintenance proof per flat (#411), Ablago's own deadlines at the device (#412), photos kept at home (#410) and the device life story.
