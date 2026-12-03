# @domusvox/usgs

The height of the ground in the United States for "Start from the address" (#302),
from the [Elevation Point Query Service](https://epqs.nationalmap.gov/v1/docs) of the
U.S. Geological Survey (3D Elevation Program, mostly 1 m grid).

The package covers the region `US`. DomusVox offers it after the address search found a
house in the United States, and loads it only after a yes (D55). It then asks for the
height at the middle of the house and 15 m to the north, east, south and west, and says
how high the house stands and which way the ground falls.

## What is sent where

The point query service of the USGS receives five positions, one per request, a little
apart. No address, no names.

## Licence

USGS data is in the U.S. public domain. Credit: U.S. Geological Survey, 3D Elevation
Program.
