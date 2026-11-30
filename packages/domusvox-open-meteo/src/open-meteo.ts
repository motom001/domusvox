/**
 * Weather from Open-Meteo (issue #114): free, no key, no account, open data
 * from national weather services such as the DWD. Asked only when the person
 * switched weather on, and only with the position rounded to two decimals
 * (about 1 km), never the address.
 */

import { requestJson, type Attribution, type GeoPoint, type SourceOptions } from "@domusvox/core";

export const OPEN_METEO_ATTRIBUTION: Attribution = {
  source: "Open-Meteo",
  licence: "CC-BY-4.0",
  text: "Weather data by Open-Meteo.com",
  url: "https://open-meteo.com/",
};

const API = "https://api.open-meteo.com/v1/forecast";

/** What the sky does at one hour. */
export interface WeatherHour {
  /** Start of the hour, local time of the place, e.g. "2026-11-30T14:00". */
  readonly time: string;
  /** Share of the sky covered by clouds, 0 to 100. */
  readonly cloudCover: number;
  /** Rain or snow in millimetres during the hour. */
  readonly precipitation: number;
  /** Air temperature in °C. */
  readonly temperature: number;
  /** WMO weather code (0 clear, 1–3 cloudy, 45/48 fog, 51–67 rain, 71–77 snow, 80–99 showers and storms). */
  readonly code: number;
}

export interface Weather {
  /** Today's hours, local time of the place. */
  readonly hours: readonly WeatherHour[];
  /** When the weather was fetched (ms since 1970), to know when to ask again. */
  readonly fetchedAt: number;
  readonly attribution: Attribution;
}

/** Rounds a position to two decimals (about 1 km): enough for weather, too coarse for a house. */
export function weatherPlace(place: GeoPoint): GeoPoint {
  return { lat: Math.round(place.lat * 100) / 100, lon: Math.round(place.lon * 100) / 100 };
}

/** The request for today's hourly weather; the only thing that leaves the device. */
export function weatherUrl(place: GeoPoint): string {
  const { lat, lon } = weatherPlace(place);
  const params = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    hourly: "cloud_cover,precipitation,temperature_2m,weather_code",
    forecast_days: "1",
    timezone: "auto",
  });
  return `${API}?${params.toString()}`;
}

const numbers = (value: unknown): number[] =>
  Array.isArray(value) ? value.map((v) => (typeof v === "number" ? v : NaN)) : [];

/** Reads Open-Meteo's answer; hours with missing values are left out. */
export function parseWeather(body: unknown, fetchedAt = Date.now()): Weather {
  const hourly = (body as { hourly?: Record<string, unknown> } | null)?.hourly ?? {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const clouds = numbers(hourly.cloud_cover);
  const rain = numbers(hourly.precipitation);
  const temps = numbers(hourly.temperature_2m);
  const codes = numbers(hourly.weather_code);
  const hours: WeatherHour[] = [];
  times.forEach((time, i) => {
    const hour = {
      time: String(time),
      cloudCover: clouds[i] ?? NaN,
      precipitation: rain[i] ?? NaN,
      temperature: temps[i] ?? NaN,
      code: codes[i] ?? NaN,
    };
    if ([hour.cloudCover, hour.precipitation, hour.temperature, hour.code].every(Number.isFinite)) {
      hours.push(hour);
    }
  });
  return { hours, fetchedAt, attribution: OPEN_METEO_ATTRIBUTION };
}

/** Today's weather at the (rounded) place. */
export async function fetchWeather(place: GeoPoint, options: SourceOptions = {}): Promise<Weather> {
  const body = await requestJson(
    "open-meteo",
    weatherUrl(place),
    { headers: { Accept: "application/json" } },
    options,
  );
  return parseWeather(body);
}

/** The hour at this many minutes after local midnight, or the nearest one there is. */
export function weatherAt(weather: Weather, minutes: number): WeatherHour | undefined {
  const hour = Math.min(23, Math.max(0, Math.floor(minutes / 60)));
  return (
    weather.hours.find((h) => Number(h.time.slice(11, 13)) === hour) ??
    weather.hours[Math.min(hour, weather.hours.length - 1)]
  );
}

export type Sky = "clear" | "partly" | "cloudy" | "fog" | "rain" | "snow" | "storm";

/** The weather in one word, from the WMO code and the clouds. */
export function skyOf(hour: WeatherHour): Sky {
  const c = hour.code;
  if (c >= 95) return "storm";
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "snow";
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return "rain";
  if (c === 45 || c === 48) return "fog";
  if (hour.cloudCover >= 80) return "cloudy";
  if (hour.cloudCover >= 25) return "partly";
  return "clear";
}

/**
 * How much of the clear-sky sunlight gets through, from 0.15 (overcast, rain)
 * to 1 (clear). A simple rule for light and shadows, not a radiation model.
 */
export function sunShare(hour: WeatherHour): number {
  const sky = skyOf(hour);
  if (sky === "fog" || sky === "rain" || sky === "snow" || sky === "storm") return 0.15;
  return Math.max(0.15, 1 - (hour.cloudCover / 100) * 0.85);
}
