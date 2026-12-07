# Heating

The house knows what makes each room warm and how it hangs together: heat source, heating circuit, manifold and loop, down to the radiator or the heated floor. Guiding question: the bathroom stays cold, and Ben wants to find the right loop on the manifold without opening every valve; Mara only wants one sentence per room (#477, #478).

## What the house knows

| Part | Holds | IFC |
| --- | --- | --- |
| **Heat source** | kind, room, the element placed in the plan, heat output (kW); stoves and boilers: combustion air from the room or from outside; stoves: water jacket and what it feeds | `IfcBoiler` WATER, `IfcHeatExchanger` PLATE (district heating), `IfcUnitaryEquipment` (heat pump), `IfcSpaceHeater` (stove, fireplace) |
| **Circuit** | heat source, direct or mixed, design flow and return temperature, radiators it feeds without a manifold | `IfcDistributionCircuit` HEATING |
| **Manifold** | circuit, room, the element in the plan, numbered outlets: what each loop heats, its length, the valve actuator on it, later the set flow | `IfcPipeFitting` JUNCTION |
| **Heating surface** | room, floor, wall or ceiling, the heated part of the room (whole room when not drawn), pipe spacing | `IfcSpaceHeater` |
| **Chimney** | name, room, effective height (m), flue inside diameter (cm), number of flues; burning heat sources name the chimney they use (`chimneyId`) | `IfcChimney` |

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

## Rough hydraulic balancing

The heating view estimates what each room needs and what water each loop and radiator should get (#480), always headed "rough estimate". It is the simple method ("Verfahren A"): floor area × heat load per m² for the building's age or last refurbishment (before 1977 120, 1977–1994 90, 1995–2001 65, 2002–2015 50, from 2016 35, passive house 15 W/m² at 20 °C inside and −12 °C outside), scaled to the room temperature (bathroom 24 °C, hallway and storage 15 °C, laundry 18 °C, other rooms 20 °C) and the design outside temperature of the place. The house keeps only the two assumptions, in `heating.design`; while they are missing, defaults are used and the view says so.

- Heating surfaces take the room's load first, up to about 100 W/m² (floor), 120 (wall) and 70 (ceiling); radiators share the rest, an infrared panel takes its share without water. A room with only a surface that cannot cover it gets a calm hint.
- Loops of one surface share by length; flow in l/min = W ÷ (69.8 × spread), spread = flow − return of the circuit (7 K for surfaces, 10 K for radiators when not given).
- Radiators get l/h and the kv value at 10 kPa over the valve; the presetting number comes from the valve maker's table.
- The heat source is checked against the sum of its circuits; a stove in the room is not counted.
- "Write the flows to the manifold" stores the loop flows in `outlets[].flow`, as set on the flow meters.

A full heat load calculation (DIN EN 12831, "Verfahren B") stays the heating engineer's job.

## Chimneys

A chimney is kept with what is connected to it (#569), so Ben knows before the chimney sweep comes, and Viktor sees which flats share one. DomusVox does no chimney calculation (EN 13384: draft, flue gas temperature, condensation); that stays with the chimney sweep. It hints calmly when more stoves and boilers are connected than the chimney has flues (multiple connection, which only the sweep can approve) and, once the house knows any chimney, when a stove or fireplace does not say which chimney it uses. Sweep dates and approvals belong in the house memory.

## Thermostats and valve actuators

Thermostat heads and room thermostats are devices of kind `thermostat` (Matter Thermostat: LocalTemperature, the set temperature, PIHeatingDemand as demand); valve actuators on a manifold are devices of kind `valve` (Matter Water Valve: open or closed). Homey (`target_temperature`, class `valve`) and Home Assistant (`climate.*`, `valve.*`) map onto them. A thermostat sits on its radiator, an actuator on the manifold, and the outlet names its actuator (`actuatorId`). The hallway list sets a thermostat half a degree warmer or colder; temperatures and positions stay state and are never stored (#479).

## Later

Flow and return temperatures per circuit from temperature sensors on the pipes.

## IFCX layer

The layer `heating` holds heat sources and manifolds as children of their space, circuits as children of their heat source and heating surfaces in their room, each with DomusVox's own value in `domusvox::heating` and its links in `domusvox::feeds`, so it comes back unchanged. Chimneys are children of their space as `IfcChimney`.
