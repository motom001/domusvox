# @domusvox/new-orleans

Official data of New Orleans for "Start from the address" (#301): the building
footprints of the City of New Orleans, from its map server
(`maps.nola.gov`, also published as [data.nola.gov prh5-qsuf](https://data.nola.gov/d/prh5-qsuf)).

The package covers the region `US-LA` within the box of Orleans Parish. DomusVox offers
it after the address search found a house there, and loads it only after a yes (D55).
Where OpenStreetMap knows the same building, the official footprint wins and
OpenStreetMap adds house number, floors and roof shape.

## What is sent where

The map server of the city receives a box of ± 60 m around the position of the
address. No address, no names.

## Data used

| Field | Used for |
| --- | --- |
| outline (GeoJSON, WGS 84) | building outline (outer ring) |
| `ActiveStatus` | only standing buildings (1); torn down ones (2) are left out |
| `StructureID` | a stable id of the building |

## Licence

Public domain, U.S. government works (licence `USGOV_WORKS` on data.nola.gov). Credit:
City of New Orleans, eGIS Team.

Not yet covered: parcels. The assessor's parcel service of the city did not answer when
checked (December 2026), and its licence is not stated.
