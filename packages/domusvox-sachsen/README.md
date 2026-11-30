# @domusvox/sachsen

Official data of the Free State of Saxony for "Start from the address": building
outlines, floors and parcels from the land register (ALKIS, simplified schema), read
from the open [ALKIS web feature service of GeoSN](https://www.landesvermessung.sachsen.de/geo-online/WFS_ALKIS_Anwendungsbeschreibung.pdf).

The package covers the region `DE-SN`. DomusVox asks it only when the address search
says the house is in Saxony, together with OpenStreetMap. Where both know a building,
the official outline wins and OpenStreetMap adds what the land register lacks (house
number, roof shape). If the state service does not answer, OpenStreetMap still does.

```ts
import { lookupBuildings } from "@domusvox/core";
import { createOsmSource } from "@domusvox/osm";
import { createSachsenSource } from "@domusvox/sachsen";

const sources = [createOsmSource(), createSachsenSource()];
const { buildings } = await lookupBuildings(match, sources); // match from the address search
const parcel = await sources[1].parcel(match.location); // the plot as positions
```

## What is sent where

GeoSN receives only a small box around the position of the address (± 60 m for
buildings, ± 10 m for the parcel) and the feature type. No address, no names. Owner
data is not part of the simplified ALKIS schema.

## Data used

| Feature type | Used for |
| --- | --- |
| `ave:GebaeudeBauwerk` | building outline (outer ring), floors above ground (`ave:anzahlgs`, if present) |
| `ave:Flurstueck` | parcel outline |
| `ave:Nutzung` | road areas (land use "Straßenverkehr", "Weg" or "Platz"), to tell the street side without OpenStreetMap |

The service answers in GML 3.2; positions are requested in ETRS89
(`urn:ogc:def:crs:EPSG::4258`, latitude first), which equals GPS at house scale.

Not yet covered: building height and roof shape from the LoD2 3D models of GeoSN, which
are offered as downloads, not as a feature service.

## Licence of the data

Free of charge with the source named: © Staatsbetrieb Geobasisinformation und
Vermessung Sachsen (GeoSN), [dl-de/by-2.0](https://www.govdata.de/dl-de/by-2-0).
DomusVox shows this attribution wherever the data appears.
