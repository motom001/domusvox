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

## Condensation inside a wall

Before insulating an outside wall, Ben enters its layers from inside to outside in the heating view (#570): plaster, brick, insulation, vapour retarder and so on, each with its thickness. The layers live on a drawn wall (`wall.layers`) or, for all outside walls without their own, on the building (`building.outsideWallLayers`), so a house without drawn walls can say it too; the mould estimate above then takes the U-value from the layers when no U-value is entered. Material values (λ, μ) are rounded design values of DIN 4108-4 and EN ISO 10456; foils are given by their usual sd value.

The check is the Glaser method of DIN 4108-3 / EN ISO 13788 in the standard winter climate (20 °C and 50 % inside, −5 °C and 80 % outside, Rsi 0.25, Rse 0.04 m²K/W): temperature and vapour pressure through each layer, and each layer where the vapour pressure would rise above saturation is named. It says whether and where water may condense, not how much or whether it dries out in summer; a hygrothermal simulation (WUFI) stays the expert's job (D28).

## Landlord and tenant

Knowledge flows from landlord to tenant, data does not flow back (#486, D66).

- Viktor writes what he knows into the building and the flat: year of construction, U-values, how to use the ventilation unit. It travels with the flat file (D26). Mara's DomusVox computes everything locally; Viktor sees none of it.
- Only if Mara switches it on: a weekly summary per flat (IfcZone), e.g. "Bedroom, outside wall facing north: mould likely on 3 of 7 days". She sends it herself (D70).
- Help, not evidence: the consent text and the summary itself say so. Shared rooms (cellar, stairwell) are not part of a tenant's summary: what Viktor measures there with his own sensors is his own data.

### Privacy check (D70)

Who is who: Mara's DomusVox runs in her household; what stays there falls under the household exemption of the GDPR (Art. 2(2)(c)). As soon as anything reaches Viktor, he is the controller for it and needs a legal basis.

- **Personal data even without values.** A summary is about one flat, so about the people living there. Humidity, temperature and opening times show when someone is home, sleeps, showers or is away. They are also about the inside of a home, which German law protects especially (Art. 13 Basic Law).
- **Only consent, and it must be free.** A landlord's legitimate interest (Art. 6(1)(f)) does not outweigh a continuous look into a home, and the tenancy does not need the data (Art. 6(1)(b)). That leaves consent (Art. 6(1)(a)). Between landlord and tenant it is free only if leaving it off costs nothing (Art. 7(4), recital 43): off by default, never a condition of the tenancy or the flat file, revocable at any time with the data deleted.
- **Tenancy law cuts both ways.** In a mould dispute the question is whether the building or the use is to blame (BGH, 5 December 2018, VIII ZR 271/17 and VIII ZR 67/18: thermal bridges that met the standards of their time are no defect). Raw values or "behind the wardrobe" would be evidence about how Mara lives and furnishes, not about the building. The summary therefore names only what belongs to Viktor anyway, the room and the wall, and says that it is a rough estimate.
- **Data minimisation, as built.** The positive list holds four things: room, compass side of the outside wall, number of days with mould risk (1 to 7), length of the week. Furniture is out (where the bed stands is the household's), "watch the humidity" days are out (they follow showers, cooking and laundry), room names are out (they may hold a child's name: the summary says "Bedroom" or "Room 4"). A week without risk sends nothing, so a quiet week does not reveal a holiday.
- **Storage limitation.** Nothing is noted while sharing is off. On: one entry per day, room and wall, kept on the tenant's device and forgotten after seven days. Switching off deletes it.
- **No channel of our own.** DomusVox does not send the summary and keeps no address of the landlord. It shows the exact words and copies them; Mara sends them herself the way she already writes to Viktor. So there is no new recipient, no processor, no transfer abroad and no automatic flow that could quietly keep running.

What is left for later: an automatic weekly send to Viktor's DomusVox would make DomusVox a channel and needs its own check (written consent per flat, a processing record on Viktor's side, deletion periods there). Until then only the manual way exists.
