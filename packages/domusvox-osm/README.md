# @domusvox/osm

OpenStreetMap as a data source for "Start from the address": finds an address with
[Nominatim](https://nominatim.org) and the building outlines around it with the
[Overpass API](https://overpass-api.de). Covers the whole world (`regions: ["*"]`);
official state packages such as Saxony refine it where they exist.

```ts
import { candidateToSite, lookupBuildings } from "@domusvox/core";
import { createOsmSource } from "@domusvox/osm";

const osm = createOsmSource();
const [match] = await osm.searchAddress("Town hall, Example Square 1, Example Town");
const { buildings } = await lookupBuildings(match, [osm /*, state packages */]);
const site = candidateToSite(buildings[0].candidate); // outline in metres, floors, sources
```

## What is sent where

- **Nominatim** receives the address as typed, once, when you press "Find". There is
  no search-as-you-type: the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/)
  does not allow autocomplete on the public server.
- **Overpass** receives only the position of the address, rounded to about a metre,
  and the search radius (60 m by default, at most 200 m). The same request also returns
  the roads around it, to tell the street side of the house. If overpass-api.de does
  not answer within 25 seconds or refuses, the public servers of private.coffee and
  kumi.systems are asked in turn. When all fail, the error names each server and why,
  so it can be reported.
- At most one request per second goes to each server. Servers should set
  `userAgent`; browsers send their own and a Referer.
- You can point `nominatimUrl` and `overpassUrl` to your own servers.

The address is never stored. The house model keeps the outline, a position rounded to
about 100 m and the attribution.

## Licence of the data

Data © OpenStreetMap contributors, available under the
[Open Database License (ODbL)](https://www.openstreetmap.org/copyright). DomusVox shows
this attribution wherever the data appears.
