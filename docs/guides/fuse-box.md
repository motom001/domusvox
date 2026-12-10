# Enter the fuse box

DomusVox shows your fuse box as it hangs on the wall and tells you which breaker switches off which socket or light. You enter it once in the Workbench; at Home everyone can look it up.

> This overview does not replace an electrician. Work on mains power only by qualified people.

## 1. Describe the box

Open **Workbench → Fuse box**. DomusVox asks:

- **Fuse box in the floor plan**: if you drew the box in the floor plan (**Electrical → Fuse box**) and gave it a name there, pick it here. Name and room then come from the plan, so the form no longer asks for them.
- **Name**, **Floor** and **Room**: only for a box that is not in the plan. Pick the floor first, then the room on it.
- **Rows**: how many rows of parts are in the box.
- **Places per row**: how many narrow places (module widths, "TE") fit in one row. Usual boxes have 12, wide ones 18 or 24. Rows may differ: untick "All rows have the same number of places".
- **Labels**: how the sticker counts, picked from a list. *Counted through* gives F1, F2, … across all rows (the letter can be changed, e.g. Q). *Row and place* gives 1.1, 1.2, … 2.1. *Only what I type* leaves labels to you.

A second box (meter cabinet, sub-board in the cellar) is added with **Add another box**.

**Show in the floor plan** opens the plan on the box's floor, selects it and centres it. The other way round, a box selected in the plan has a button under **Equipment** that opens this fuse box. The same goes for network devices, heat sources, heating manifolds and stopcocks drawn in the plan.

## 2. Put the parts in

Drag a part from the list into a row, with a finger or the mouse. Or tap the part and then a free place. A part that is already in the box can be dragged elsewhere; with a keyboard, choose it and use the arrow keys.

Even quicker: the yellow **+** after the last part of a row asks **What goes here?** and lists the parts in four groups (protection; switching, metering, control; supply and wiring; smart home bus) with what each does and how many places (TE) it takes. **Add a row** under the last rail adds a row as long as the one above. Beside a chosen part, the arrows move it one place or row, **Duplicate** puts a copy with all its values right beside it (for many equal breakers; label, meter number, notes and bus addresses stay with the original), **Blank to the right** closes the next place and **Add to the right** asks what goes there. **View** and **Edit** above the box switch between only looking (as on a hallway tablet) and changing; the choice stays on this device.

Tap a part to give its values: what it is for ("Kitchen sockets"), rated current, curve (B16), poles, residual current (30 mA) and the RCD it sits behind. Its own label always wins over the counted one.

Under **More about the part** every part can also take its phase (in a house with three phases), manufacturer and model, where it sits when it is not in this box (the main fuse in the meter cabinet in the cellar), tags and dated notes; a meter takes its meter number. Bus parts (actuator, bus power supply, bus gateway, input module) take their bus system (KNX, DALI, Modbus, Zigbee, Z-Wave, Matter), their physical address and their channels, each with function, group address and what it switches or reads. The filter over the box then offers the tags next to the rooms. Besides the usual parts there are voltage monitors, time switches, dimmers, DIN rail sockets, 12/24 V power supplies, transfer switches and UPS units.

The **main distribution block** (German *Hauptleitungsabzweigklemme*, HLAK) spreads the thick main line behind the main switch over the RCDs: grey terminal blocks with large screws, one per phase. It takes poles, cross-section (e.g. 25 mm²) and the outlets per pole. Hang it on the main switch and the RCDs on it; the single-line diagram then draws it between main switch and RCDs, and switching off the main switch in the simulation takes everything behind it. For a **terminal strip** (X1, X2 …) list under **Terminals** from left to right what each terminal carries: grey L1, L2, L3, blue N, green-yellow PE. The box then shows them in their colours. For a circuit, **Lands on terminals** says on which strip and terminals the wire from the breaker arrives, e.g. X5 and 1-3; breaker and strip then show "X5:1-3".

In a three-phase house the **phase** sits right next to the poles. A part with three or four poles (the four-pole RCD, a three-pole breaker) hangs on L1, L2 and L3; there is nothing to choose. A one-pole breaker or a two-pole RCD (1+N) takes one phase, a two-pole breaker two. When the breakers of a row sit on a **comb busbar**, set "Comb busbar in row …" to "From L1 in turn" at one of them: they then take L1, L2, L3 in turn from the left, one per pole, unless you enter a phase of your own. In the box each breaker carries its phase as a small mark (L1 brown, L2 black, L3 grey), the single-line diagram names it, and under Home the switch-off simulation lets a phase fail with **A phase fails**.

Above the box stand a few figures (circuits, RCDs, places taken, parts to check) and the colours of the parts: red main switch, blue RCD, violet RCBO, grey breakers, and so on. Point at a part with the mouse, or choose it, and everything that belongs to it lights up: an RCD with its breakers, a breaker with its RCD; the line under the box names the rooms it supplies. Tap a colour to light all parts of that family. The chosen part shows beside the box with its values, the load entered behind it, a small plan of the rooms it supplies, what it hangs on and what hangs on it.

Not sure which part is which? Open **How do I tell the parts apart?** under the box. It shows each part as it looks from the front, with what to look for: the RCD has a test button marked T and says 30 mA, a circuit breaker is one place wide and says B16 or C16. For many parts there is also a photo of a real one, with a frame around where the rating is printed. The photos come from Wikimedia Commons under CC0 or CC BY; the source of each is linked under it.

## 3. Say what each circuit feeds

Choose a circuit breaker and **Add a circuit**. Under **Feeds** pick a whole room or the sockets, lights and appliances drawn in the floor plan, and smart lamps from Homey or Home Assistant. Give the **cable**: cores × cross-section (e.g. 3 × 1.5 mm² or 5 × 2.5 mm²), type and length if known.

With the length and the **Load at the end** (e.g. 11000 W for a wallbox) DomusVox works out roughly how much voltage and power the cable loses on the way. If the voltage drop is more than the usual 3 %, it names the next thicker cable that would do, e.g. 5 × 10 mm² instead of 5 × 6 mm² over 90 m for a 22 kW wallbox. This is a guide value for planning: a qualified electrician dimensions the cable.

Under **Switches and lights** each switch drawn in the plan gets the lights it switches and the cable to them.

What you do not know stays empty. Nothing is guessed.

## 4. Look it up and print it

At **Home → Fuse box** the box is only shown: tap a part to see what it switches off. **Print labels** prints the box and the list of labels for the box door, with a QR sticker: a phone in your home network that scans it opens this box at Home. The code holds only the address of DomusVox in your home network, so print it from that address (for example the NAS), not from `localhost`. **No power in a room?** walks you calmly through switching a tripped breaker or RCD back on, and says when to call an electrician instead.

Before you change a lamp, tap the room on the plan: **Switch off safely** names the breaker for the room and for each socket, light and appliance in it, and where it sits ("row 2, number 4 from the left"; with several fields also the field). A light switch or a smart switch never counts as off.

The **single-line diagram with power flow** is drawn from what you entered: the grid through meter and main switch onto the busbar, the RCDs with their breakers and circuits behind it. Its dashes run the way the power flows, thicker and faster with more power; arrows say the direction where motion is turned off.

Under **Enter grid, solar and battery** add the grid connection, a solar system (kWp; left empty, the solar modules in the floor plan add up) and a battery (kWh, kW), each with the breaker it hangs on. Choose a power meter from the smart home for each, and the diagram shows the real values: where the sun's power goes, whether the battery charges or discharges, and whether the house draws from the grid or feeds in. Home Assistant power sensors whose name says grid, solar, PV, inverter or battery count as power meters, in Homey solar panels, batteries and meter readers. Signs: the grid positive when drawing, solar positive when producing, the battery positive when discharging; tick "The meter counts the other way round" for a device that counts the other way. Without meters the diagram simulates a clear day where the house stands and a usual household, and says so; move the time or play the day.

**Documents for the electrician** follow from what you entered, with nothing to type twice: the cable list and the parts list. They print with the labels and the diagram.

When several devices behind one breaker stop answering at once while Homey or Home Assistant itself is reachable, the status line says so in one line: "Circuit breaker F6 in the Hallway board may have tripped: 4 devices do not answer in …". If everything behind an RCD is silent, it names the RCD. One silent device is never blamed on a breaker.

**Who to call** names the people for this home in a role: the grid operator's fault line, the electrician, the property management, the caretaker and others. A contact is kept once on this device and used by every home, so a changed number reaches every home that names it; each home keeps a copy of name and number, so the sticker shows them on any phone that has the house. Scanned at the box, **Who to call** comes first, each number one tap to dial.

Photos of the box and test reports (E-Check) belong in the house memory at the box.

## 5. Let it check the box

**Workbench → Checks** looks over the boxes against the basic German wiring rules (DIN VDE 0100): cable against breaker by how it is laid, cable length for tripping in time, voltage drop, load of each circuit, selectivity, RCD duty for sockets, lights, outside and the bathroom, RCD type (no type AC; wallbox type B or type A with 6 mA DC detection and an RCD of its own), unbalanced load, the load of the house against its connection, and recommendations for arc fault detection and surge protection. It counts errors, warnings and hints; the label on each finding opens the part in the box. **What is checked and how** explains every rule.

The checks need a few more entries: at the first board the **house connection** (main fuse, e.g. 3 × 35 A), at each circuit what it **supplies** (sockets, lights, cooker, wallbox …), whether it **leads outside**, and at the cable how it is **laid** (in an insulated wall, in conduit, in the wall, free in air). Without the last, "in the wall" is assumed and said.

The checks are simplified and never replace the design, the measurements or the inspection by a qualified electrician.
