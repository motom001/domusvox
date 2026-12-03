# @domusvox/nyc

Official data of New York City for "Start from the address" (#300): building
footprints with roof height from [NYC Open Data](https://opendata.cityofnewyork.us/)
and aerial photos of New York State from NYS ITS Geospatial Services.

The package covers the region `US-NY` within the box of the five boroughs. DomusVox
offers it after the address search found a house there, and loads it only after a yes
(D55). Where OpenStreetMap knows the same building, the official footprint wins.

## What is sent where

- The footprints feature service of the city (hosted by Esri, `services6.arcgis.com`)
  receives a box of ± 60 m around the position of the address. No address, no names.
- The orthoimagery WMS of New York State (`orthos.its.ny.gov`) receives the box of the
  small map, to draw the aerial photo behind it.

## Data used

| Field | Used for |
| --- | --- |
| outline (GeoJSON, WGS 84) | building outline (outer ring; the largest part of a multipolygon) |
| `HEIGHT_ROOF` | roof height above the ground, in feet, turned into metres (0 means not measured) |
| `BIN` | a stable id of the building |

## Licences

- Building footprints: NYC Open Data terms of use. Free to use, provided as is; the
  city is named as the source.
- Aerial photos: NYS ITS Geospatial Services, latest years (2022 to 2025).

Not yet covered: tax lots (MapPLUTO), which are offered as downloads, not as a feature
service with a query.
