# The fuse box

The fuse box is drawn as it hangs on the wall, and edited there: residual current devices, circuit breakers and the other modules are dragged into its rows, named and given what they feed. Guiding question: Mara stands in front of the open box because the kitchen has no power, and finds the right breaker without a manual; Ben enters his box once in a quarter of an hour (#440, builds on #202).

## What the box knows

| Part | Holds | IFC |
| --- | --- | --- |
| **Board** | name, room, the fuse box placed in the plan, rows of DIN rail with their module widths (TE), how labels are counted, the module that feeds it (meter cabinet → sub-board) | `IfcElectricDistributionBoard` (`DISTRIBUTIONBOARD`) |
| **Module** | row, slot, width, kind, label, what it is for, rated current, tripping curve, poles, residual current and RCD type, the module upstream | `IfcProtectiveDevice`, `IfcSwitchingDevice`, … see below |
| **Circuit** | name, the breaker that protects it, the cable (cores × cross-section, type, length) and what it feeds | `IfcDistributionCircuit` (`ELECTRICAL`) |
| **Switch → lights** | which lights a switch switches | Brick `controls` |

Rated current is written as the standard property `NominalCurrent`. The rest stays in DomusVox's own attribute until the IFC property sets for it (`Pset_ProtectiveDeviceTypeCircuitBreaker`, `…ResidualCurrentCircuitBreaker`) are settled in IFCX.

| Kind | In German | IFC class and predefined type |
| --- | --- | --- |
| main switch | Hauptschalter | `IfcSwitchingDevice` `SWITCHDISCONNECTOR` |
| RCD | FI-Schutzschalter | `IfcProtectiveDevice` `RESIDUALCURRENTSWITCH` |
| circuit breaker | LS-Schalter | `IfcProtectiveDevice` `CIRCUITBREAKER` |
| RCBO | FI/LS-Schalter | `IfcProtectiveDevice` `RESIDUALCURRENTCIRCUITBREAKER` |
| arc fault device | Brandschutzschalter (AFDD) | `IfcProtectiveDevice` `ANTI_ARCING_DEVICE` |
| surge protection | Überspannungsschutz | `IfcProtectiveDevice` `VARISTOR` |
| fuse | Schmelzsicherung | `IfcProtectiveDevice` `FUSEDISCONNECTOR` |
| impulse relay, staircase timer | Stromstoßschalter, Treppenlichtautomat | `IfcSwitchingDevice` `USERDEFINED` |
| contactor | Schütz | `IfcSwitchingDevice` `CONTACTOR` |
| bell transformer | Klingeltrafo | `IfcTransformer` `VOLTAGE` |
| meter | Zähler | `IfcFlowMeter` `ENERGYMETER` |
| actuator (KNX, Shelly …) | Aktor | `IfcActuator` `ELECTRICACTUATOR` |
| blank | Blindabdeckung | `IfcDiscreteAccessory` |

## Labels

Most boxes have a sticker. DomusVox counts the labels the way the sticker does, chosen once per board:

- **continuous**: F1, F2, … across all rows, from the top left (prefix changeable, e.g. Q);
- **per row**: 1.1, 1.2, … 2.1;
- **free**: only what is typed.

A module's own label always wins. Blanks get no number.

## Links

The links are named after Brick and ASHRAE 223P: **feeds** runs from a board's feed to the RCD, from the RCD to its breakers, from a breaker to its circuit and from the circuit to rooms, sockets, lights and devices; **controls** runs from a switch to its lights. A circuit may feed a whole room ("kitchen sockets") when the sockets are not drawn; a part named directly wins over its room.

Sockets, switches and lights are what the plan already has: the electrical package and the openPlan3D symbols (`electrical:socket`, `electrical:light_switch`, …), the fuse box itself is `building_services:fuse_box`. Nothing new is invented for the box.

**Nothing is guessed.** An unknown assignment stays empty. Links to parts that are gone (a device read in again) are skipped and cleaned up, never shown as an error.

## Storage

The box is part of the house model (`House.electrical`) and versioned as an IFCX layer of its own, `electrical` (D57): the board hangs in its space, modules and circuits in the board. Photos of the box and test reports (E-Check) are entries of the house memory at the board (D60), not a second store.

## Editing

The editor shows the rows as DIN rail with module widths. A module is dragged from the palette into a row, or moved within the box; with a finger (wall tablet, phone), a mouse or without dragging at all: tap a module, tap a free place, or use the keyboard. Where it does not fit, the place stays calm and says why.

On a wide screen the editor has three columns: the boxes of the home and the parts on the left, the box in the middle, the chosen part with its values on the right, right beside it; narrower, the chosen part comes straight under the box. A part **hangs on** another one nearer the feed (main switch, then RCD, then breaker); this is set at the part, or the other way round at the RCD or breaker under "What hangs on it?", and the box outlines what belongs together. N/PE terminals hang only on an RCD, because the neutral runs through it; a blank cover hangs on nothing.

A right click, a long press or the context-menu key opens a menu right at the part: edit, move, duplicate, choose what hangs on it, what goes dark, take out. "What goes dark?" names the circuits that lose power when the part is off and outlines every part that goes off with it. "Choose what hangs on it" turns the box into a picker: every tap hangs a part on the RCD or breaker or takes it off again, and the answer appears next to the box. A part that looks wrong carries a small "!" in the box, and its panel says why: a breaker without RCD in front, an RCD behind another RCD, a cable that looks too thin for the breaker, or a high voltage drop. These are hints to check, not a verdict.

Every hint about the installation says plainly: this does not replace an electrician; work on mains power only by qualified people.

## Later

- cable runs drawn in the editor (service lines, openPlan3D fork #83) linked to their circuit, see [Connections and routes](18-connections-routes.md);
- "breaker 7 may have tripped" when all devices of one circuit go offline together (#202);
- planning changes as a variant with hints (#330).
