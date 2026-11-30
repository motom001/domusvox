import { describe, expect, it } from "vitest";
import {
  fetchWeather,
  parseWeather,
  skyOf,
  sunShare,
  weatherAt,
  weatherUrl,
} from "./open-meteo.ts";

// A made-up answer in Open-Meteo's format for a place in the middle of Germany.
const ANSWER = {
  latitude: 51,
  longitude: 10,
  hourly: {
    time: Array.from({ length: 24 }, (_, h) => `2026-11-30T${String(h).padStart(2, "0")}:00`),
    cloud_cover: Array.from({ length: 24 }, (_, h) => (h < 12 ? 10 : 95)),
    precipitation: Array.from({ length: 24 }, (_, h) => (h >= 18 ? 1.2 : 0)),
    temperature_2m: Array.from({ length: 24 }, () => 4.5),
    weather_code: Array.from({ length: 24 }, (_, h) => (h >= 18 ? 61 : h < 12 ? 1 : 3)),
  },
};

describe("weather from Open-Meteo (#114)", () => {
  it("sends only a position rounded to about 1 km", () => {
    const url = new URL(weatherUrl({ lat: 51.0437, lon: 10.2468 }));
    expect(url.host).toBe("api.open-meteo.com");
    expect(url.searchParams.get("latitude")).toBe("51.04");
    expect(url.searchParams.get("longitude")).toBe("10.25");
    expect(url.searchParams.get("forecast_days")).toBe("1");
  });

  it("reads the hours and finds the one for a time of day", () => {
    const weather = parseWeather(ANSWER, 0);
    expect(weather.hours).toHaveLength(24);
    expect(weatherAt(weather, 9 * 60 + 30)?.cloudCover).toBe(10);
    expect(weatherAt(weather, 14 * 60)?.cloudCover).toBe(95);
    expect(weather.attribution.licence).toBe("CC-BY-4.0");
  });

  it("names the sky and dims the sun under clouds and rain", () => {
    const weather = parseWeather(ANSWER, 0);
    const morning = weatherAt(weather, 9 * 60)!;
    const afternoon = weatherAt(weather, 14 * 60)!;
    const evening = weatherAt(weather, 19 * 60)!;
    expect(skyOf(morning)).toBe("clear");
    expect(skyOf(afternoon)).toBe("cloudy");
    expect(skyOf(evening)).toBe("rain");
    expect(sunShare(morning)).toBeGreaterThan(0.9);
    expect(sunShare(afternoon)).toBeLessThan(0.25);
    expect(sunShare(evening)).toBe(0.15);
  });

  it("leaves out hours with missing values and copes with a strange answer", () => {
    const broken = {
      hourly: { ...ANSWER.hourly, cloud_cover: [null, ...ANSWER.hourly.cloud_cover.slice(1)] },
    };
    expect(parseWeather(broken).hours).toHaveLength(23);
    expect(parseWeather(null).hours).toEqual([]);
  });

  it("asks the server once with a fake fetch", async () => {
    const urls: string[] = [];
    const weather = await fetchWeather(
      { lat: 51, lon: 10 },
      {
        fetch: (url) => {
          urls.push(url);
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(ANSWER),
            text: () => Promise.resolve(JSON.stringify(ANSWER)),
          } as never);
        },
      },
    );
    expect(urls).toHaveLength(1);
    expect(weather.hours).toHaveLength(24);
  });
});
