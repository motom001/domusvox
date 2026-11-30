# @domusvox/open-meteo

Weather for DomusVox from [Open-Meteo](https://open-meteo.com): clouds, rain, snow and
temperature for today, hour by hour. Open-Meteo is free for non-commercial use, needs no
key and no account, and builds on open data from national weather services such as the
Deutscher Wetterdienst (DWD).

```ts
import { fetchWeather, sunShare, weatherAt } from "@domusvox/open-meteo";

const weather = await fetchWeather(site.location); // rounded position of the house
const now = weatherAt(weather, 14 * 60); // 14:00 local time
const light = sunShare(now); // 0.15 (overcast, rain) … 1 (clear)
```

## What is sent where

- **Only when switched on.** The 3D view asks for the weather only after the person
  switched "Weather" on; the choice is kept on the device.
- **Only a rounded position.** Open-Meteo receives latitude and longitude rounded to two
  decimals (about 1 km), never the address, and as with any web request your IP address.
- **Nothing is stored there.** The answer stays in the browser.

## Licence of the data

Weather data by Open-Meteo.com, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). DomusVox shows this attribution
wherever the weather is used.
