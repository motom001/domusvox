# Ventilation and mould

Fans, humidity, where fresh air goes and where mould may grow. Guiding questions: Mara wants to know whether the bathroom fan helps and how long to open the window; Viktor, her landlord, wants to prevent mould in his flats without watching his tenants (#482–#486). Everything here is a rough estimate after standard rules, never a measurement or an expert opinion (D28), and every view says what it is based on.

## Elements and devices

| Part | In the plan | From the smart home |
| --- | --- | --- |
| Wall fan (option heat recovery), air valve (supply or extract), ventilation unit, outside air grille | registry `building_services`, category `ventilation` | device kind `fan` (Matter Fan Control: on, percent) |
| Dehumidifier | registry `appliances` | device kind `fan` |
| Humidity sensor | – | device kind `humidity` (Matter Relative Humidity Measurement) |
| Ventilation duct | service line of kind `ventilation` | – |

Ventilation is a trade of its own in the connections of [chapter 18](18-connections-routes.md) (`ventilation`).

## Now: fans and humidity

The room's humidity is the mean of its sensors. The last 24 hours are kept in memory only, one value a minute, nothing written anywhere. From 70 % a calm line says "air now"; with a fan running it says whether the humidity falls and how fast (#483).

## Air paths: tilted or wide open

Rooms are nodes, open doors join rooms, open outside windows and doors bring fresh air in; no flow simulation. Cross ventilation is two wide-open outside openings on opposite sides. Rough times for one air change, from the usual air change rates:

| Opening | Air changes per hour | One air change |
| --- | --- | --- |
| Tilted | 0.3–1.5 | 40–200 minutes |
| Wide open | 9–15 | 4–7 minutes |
| Cross ventilation | 15–40 | 2–4 minutes |

"Try out" sets windows and doors to closed, tilted or open without moving anything real; tried states are marked "tried, not real", openings without sensor "state unknown" (#484).

## Mould at cold outside walls

After DIN 4108-2 and EN ISO 13788, steady state: θsi = θi − Rsi / RT · (θi − θe) with RT = 1/U − 0.13 + Rsi; inner surface resistance Rsi 0.25 m²K/W at a free wall, 0.5 behind furniture with a small gap (up to 10 cm), 1.0 right behind it. The air keeps its water, so the humidity at the surface follows from the saturation pressures (Magnus formula). Mould needs about 80 % at the surface for several days (#485).

- **U-value**: the wall's own (`Wall.uValue`, IFC `ThermalTransmittance`, e.g. from the energy certificate), else assumed from the year of construction (`building.built`, IFC `Pset_BuildingCommon.YearOfConstruction`) after the German building typology, else no estimate.
- **Inside**: measured temperature and humidity; a humidity that lasts (mean over at least 12 hours) may give "mould risk", a short one only "watch the humidity", so one shower is no mould. Nothing measured: standard climate 20 °C / 50 %, and only real risks are shown.
- **Outside**: 0 °C as a typical cold day until a sensor or weather package knows better.
- **Levels**: nothing, "watch the humidity" (from 70 %), "mould risk" (from 80 %), with advice: move furniture away from the wall, air wide in the morning.

## Landlord and tenant

Knowledge flows from landlord to tenant, data does not flow back (#486, D66).

- Viktor writes what he knows into the building and the flat: year of construction, U-values, how to use the ventilation unit. It travels with the flat file (D26). Mara's DomusVox computes everything locally; Viktor sees none of it.
- Only if Mara switches it on: a weekly summary per flat (IfcZone), e.g. "Bedroom, behind the wardrobe: mould risk on 3 of 7 days". It holds only room, spot and counts of days, from a positive list checked before it leaves the house: no humidity or temperature values, no times of day, no opening times, no devices. Mara sees exactly what is sent and can switch it off at any time.
- Help, not evidence: the consent dialog and the help say so. Shared rooms (cellar, stairwell) Viktor may see without consent.
- Before the summary is sent anywhere, the security perspective checks GDPR and tenancy law. Until then only the local part exists: what a summary would hold and the check against the positive list.
