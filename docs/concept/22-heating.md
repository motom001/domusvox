# Heating

The house knows what makes each room warm and how it hangs together: heat source, heating circuit, manifold and loop, down to the radiator or the heated floor. Guiding question: the bathroom stays cold, and Ben wants to find the right loop on the manifold without opening every valve; Mara only wants one sentence per room (#477, #478).

## What the house knows

| Part | Holds | IFC |
| --- | --- | --- |
| **Heat source** | kind, room, the element placed in the plan, heat output (kW); stoves and boilers: combustion air from the room or from outside; stoves: water jacket and what it feeds | `IfcBoiler` WATER, `IfcHeatExchanger` PLATE (district heating), `IfcUnitaryEquipment` (heat pump), `IfcSpaceHeater` (stove, fireplace) |
| **Circuit** | heat source, direct or mixed, design flow and return temperature, radiators it feeds without a manifold | `IfcDistributionCircuit` HEATING |
| **Manifold** | circuit, room, the element in the plan, numbered outlets: what each loop heats, its length, the valve actuator on it, later the set flow | `IfcPipeFitting` JUNCTION |
| **Heating surface** | room, floor, wall or ceiling, the heated part of the room (whole room when not drawn), pipe spacing | `IfcSpaceHeater` |

| Heat source | In German |
| --- | --- |
| gas boiler | Gastherme |
| oil boiler, pellet boiler | Ölkessel, Pelletkessel |
| heat pump (air, ground) | Wärmepumpe (Luft, Erde) |
| district heating | Fernwärme |
| wood stove, fireplace | Kaminofen, Kamin |
| electric | elektrisch |

Radiators, towel radiators and infrared panels are elements placed in the plan (registry `building_services`); the heating only links to them. A profiled and a plain radiator are the same element with an optional *plain front*; the smart thermostat on a radiator is an optional part too, not an element of its own. Underfloor, wall and ceiling heating are not elements but an area of a room.

## Connection and route

The heating's links are the connection stage of [chapter 18](18-connections-routes.md), all of kind `feeds` (Brick): heat source → circuit → manifold → loop target, a circuit straight to its radiators, a stove's water jacket to the heat source it feeds. The outlet number is the port on the manifold, so a loop reads "Manifold ground floor · 3 → Kitchen". Where the pipes run is the route stage: service lines of kind `heating` in the plan.

## Kept apart: what changes by the minute

Room and flow temperatures, set points and valve positions are state from the smart home and are never stored. Thermostats and valve actuators are devices of the smart home in Matter's words (Thermostat, Water Valve, Heat Pump, #479); an outlet only names its actuator. Room temperature and humidity are shared with the ventilation topic.

## Ventilation

A stove that takes its combustion air from the room is a calm hint in the heating view; together with an extract hood or fan in the same air space it is a warning that belongs to the ventilation topic, which reads `combustionAir`. The duct and the grille for outside air are elements of the ventilation topic; the stove's optional part *combustion air from outside* shows it in 3D.

## Later

Flow and return temperatures per circuit from the smart home (#479) and a rough hydraulic balancing with set flow per outlet and presetting per radiator valve (#480), always marked as an estimate.

## IFCX layer

The layer `heating` holds heat sources and manifolds as children of their space, circuits as children of their heat source and heating surfaces in their room, each with DomusVox's own value in `domusvox::heating` and its links in `domusvox::feeds`, so it comes back unchanged.
