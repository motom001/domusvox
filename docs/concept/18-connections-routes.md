# Connections and routes

Every installation in the house is recorded in two stages, the same way for electrical, water, heating, gas, network and whatever comes later (#464). Guiding question: Ben knows for sure what hangs on what and enters that in minutes, without drawing; where a cable or pipe really runs he adds later, where he needs it: before drilling, for a plan to show the electrician, or to see it in the room (#466).

## The two stages

| Stage | Word (EN / DE) | Says | Example |
| --- | --- | --- | --- |
| 1 | **connection** / **Verbindung** | A is connected to B, whatever way the line takes | fuse box → breaker F1.3 → switch → bathroom light; main valve → kitchen tap; switch port 3 → access point |
| 2 | **route** / **Verlauf** | where that connection runs: in the floor, the ceiling, a wall, the ground or on the surface, drawn as a line on the plan | the cable leaves the box at terminal X1, goes up into the ceiling, over the bathroom door and down to the switch |

A connection is enough on its own. A route always tells which connection it carries; a line drawn without one stays allowed (a pipe is known to run there, but not where to) and is shown as "not assigned yet".

## Connection

| Field | Meaning |
| --- | --- |
| from, to | elements of the house: board, module, room, socket, switch, light, valve, tap, radiator, router, device …; each end may name a **port or terminal** (switch port 3, terminal X1) |
| kind | how the link is meant, after Brick / ASHRAE 223P: `feeds` (supplies), `controls` (switches), `connectsTo` (plain link, e.g. a network cable) |
| trade | electrical, water, heating, gas, network, … (the word for this grouping is still open, see the switcher in the Workbench) |
| what | optional: the cable or pipe, e.g. 3 × 1.5 mm² NYM-J, PE 20 mm, Cat 7; the medium for network (cable, mesh, powerline) |

**Nothing twice.** Where a trade already keeps its links, those are its connections, read through one common view `connectionsOf(house)`; there is no second store:

- electrical: the circuits of the fuse box (`circuits.feeds`, `controls` switch → lights, `fedBy` board → RCD → breaker, cable per circuit; D62). A circuit that feeds several parts gives several connections with the same cable. Its stable id is the circuit id (or the switch id) plus the target;
- network: the links between router, switches and access points (`network.links`, kind `connectsTo`);
- water and gas (#557): `water` and `gas` each keep fittings (house entry, meter, shut-off valves, filter, pressure reducer, check valve, water heater, outlets) and pipes from one end to the other (cold, hot, circulation; material, DN). An end may be a fitting or a part of the plan: sink, WC, washing machine. Each pipe is one connection of kind `feeds`, named after the pipe. From that DomusVox answers "where is the main stopcock?" and "what do I close so the kitchen sink is dry?" (every valve on the way back, the nearest first). IFC 4.3 words: `IfcPipeFitting` ENTRY, `IfcFlowMeter`, `IfcValve` (ISOLATING, GASCOCK, PRESSUREREDUCING, CHECK, FAUCET, GASTAP), `IfcFilter`, `IfcTank`, `IfcPipeSegment`; IFCX layers `water` and `gas`;
- heating: heat sources, manifolds and loops in its own model (#477), read the same way.

## Route

The route is the service line drawn in the plan editor (openPlan3D fork #83): a line from point to point with a trade, a height above the floor, a diameter, junction boxes and breaks. Its **run** (German „Verlauf“, the word the editor already uses) says where it lies: wall, floor, ceiling, ground, surface. A route gets a link to its connection; from a socket or a tap the plan shows its route, from a line what it connects.

The house keeps its routes in `routes` (#555), in metres in the house's own coordinates, each on its floor with the id of the connection it carries. The editor hands its lines over on every save and gets them back on the next load, on any device; in IFCX they form the layer `routes`: `IfcCableSegment`, `IfcPipeSegment`, `IfcDuctSegment` or `IfcCableCarrierSegment` in the storey, with `domusvox::carries` naming the connection.

**Suggested routes** (#465): DomusVox proposes a rough route for a connection and Ben corrects it by dragging. The suggestion follows the building, not a straight line: in the floor through the door openings, in the ceiling above the doors, in a wall the shortest sensible way inside the installation zones of DIN 18015-3. The same rules check routes that were drawn by hand: a cable in a wall at 60 cm crossing a door would be visible, so the plan says so calmly and names what would fit (above the door, or in the floor within the door width). A suggested route looks different from a confirmed or measured one until Ben confirms it.

## Standard words

| DomusVox | IFC | Brick / 223P |
| --- | --- | --- |
| trade, a group of connections | `IfcDistributionSystem` (`ELECTRICAL`, `DOMESTICCOLDWATER`, `HEATING`, `GAS`, `DATA`, …) | — |
| electrical circuit | `IfcDistributionCircuit` | — |
| end with port or terminal | `IfcDistributionPort` | `connectionPoint` |
| connection | `IfcRelConnectsPorts` | `feeds`, `connectsTo`; `controls` for switch → light |
| route | `IfcCableSegment`, `IfcPipeSegment`, `IfcCableCarrierSegment` (conduit), placed in the storey | — |

## Honest about accuracy

The plan is only as good as what was entered. Every view of routes, in the plan and in AR, says so plainly and keeps suggested, confirmed and measured apart (D59). It does not replace a cable or pipe detector before drilling; work on mains power, gas and water only by qualified people.

## Calm by default

A new house shows none of this. Ben switches a trade on in the Workbench when he wants to work on it; Mara and Renate see the plan without lines.
