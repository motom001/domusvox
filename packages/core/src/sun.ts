/**
 * Where the sun stands, computed on the device from a position and a time
 * (issue #113). No service is asked. Accurate to about a degree, which is
 * plenty for light in rooms; based on the NOAA solar position equations.
 */

import type { GeoPoint } from "./site.ts";

export interface SunPosition {
  /** Compass direction of the sun in degrees: 0 north, 90 east, 180 south, 270 west. */
  readonly azimuth: number;
  /** Height above the horizon in degrees; negative at night. */
  readonly altitude: number;
}

const RAD = Math.PI / 180;

/** The sun's position for a place and a moment. */
export function sunPosition(place: GeoPoint, time: Date): SunPosition {
  const days = time.getTime() / 86_400_000 + 2_440_587.5 - 2_451_545; // days since J2000
  const centuries = days / 36_525;

  const meanLongitude = (280.46646 + centuries * (36_000.76983 + centuries * 0.0003032)) % 360;
  const meanAnomaly = 357.52911 + centuries * (35_999.05029 - 0.0001537 * centuries);
  const eccentricity = 0.016708634 - centuries * (0.000042037 + 0.0000001267 * centuries);
  const m = meanAnomaly * RAD;
  const centre =
    Math.sin(m) * (1.914602 - centuries * (0.004817 + 0.000014 * centuries)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * centuries) +
    Math.sin(3 * m) * 0.000289;
  const trueLongitude = meanLongitude + centre;
  const omega = 125.04 - 1934.136 * centuries;
  const apparentLongitude = trueLongitude - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const meanObliquity =
    23 +
    (26 + (21.448 - centuries * (46.815 + centuries * (0.00059 - centuries * 0.001813))) / 60) / 60;
  const obliquity = meanObliquity + 0.00256 * Math.cos(omega * RAD);
  const declination = Math.asin(Math.sin(obliquity * RAD) * Math.sin(apparentLongitude * RAD));

  // Equation of time in minutes.
  const y = Math.tan((obliquity / 2) * RAD) ** 2;
  const l0 = meanLongitude * RAD;
  const equation =
    (4 *
      (y * Math.sin(2 * l0) -
        2 * eccentricity * Math.sin(m) +
        4 * eccentricity * y * Math.sin(m) * Math.cos(2 * l0) -
        0.5 * y * y * Math.sin(4 * l0) -
        1.25 * eccentricity * eccentricity * Math.sin(2 * m))) /
    RAD;

  const utcMinutes = time.getUTCHours() * 60 + time.getUTCMinutes() + time.getUTCSeconds() / 60;
  const solarMinutes = (((utcMinutes + equation + 4 * place.lon) % 1440) + 1440) % 1440;
  const hourAngle = (solarMinutes / 4 - 180) * RAD;

  const lat = place.lat * RAD;
  const cosZenith =
    Math.sin(lat) * Math.sin(declination) +
    Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZenith)));
  const azimuth =
    Math.atan2(
      Math.sin(hourAngle),
      Math.cos(hourAngle) * Math.sin(lat) - Math.tan(declination) * Math.cos(lat),
    ) /
      RAD +
    180;

  return {
    azimuth: ((azimuth % 360) + 360) % 360,
    altitude: 90 - zenith / RAD,
  };
}

/**
 * The direction the sunlight comes from, as a unit vector in plan coordinates
 * (x east, y south) plus height (z up). Useful for lights in 3D.
 */
export function sunDirection(sun: SunPosition): { x: number; y: number; z: number } {
  const az = sun.azimuth * RAD;
  const alt = sun.altitude * RAD;
  return {
    x: Math.sin(az) * Math.cos(alt),
    y: -Math.cos(az) * Math.cos(alt),
    z: Math.sin(alt),
  };
}
