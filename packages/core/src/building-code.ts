/**
 * Which building code a house falls under (#780): the state the house lies
 * in, kept on the site as an ISO 3166-2 code such as "DE-SN". Only the
 * state, never the address. Hints name the code of that state; without one
 * they speak of the state building code in general.
 *
 * Paragraph numbers move with each revision of a state's code, so the hints
 * name the code, not the paragraph.
 */
import type { House } from "./model.ts";

/** The German states, as ISO 3166-2 codes. */
export const GERMAN_STATES = [
  "DE-BW",
  "DE-BY",
  "DE-BE",
  "DE-BB",
  "DE-HB",
  "DE-HH",
  "DE-HE",
  "DE-MV",
  "DE-NI",
  "DE-NW",
  "DE-RP",
  "DE-SL",
  "DE-SN",
  "DE-ST",
  "DE-SH",
  "DE-TH",
] as const;
export type GermanState = (typeof GERMAN_STATES)[number];

/** A region code as ISO 3166-2 writes it: country, hyphen, one to three letters or digits. */
export const REGION_PATTERN = /^[A-Z]{2}-[A-Z0-9]{1,3}$/;

export function isGermanState(region: string | undefined): region is GermanState {
  return (GERMAN_STATES as readonly string[]).includes(region ?? "");
}

/** The state the house lies in, if known. */
export function houseRegion(house: House): string | undefined {
  return house.building.site?.region;
}

/**
 * Which rooms need a smoke alarm (#780). Most states ask for rooms people
 * sleep in and the hallways out of them; Berlin and Brandenburg for every
 * habitable room but the kitchen ("Aufenthaltsräume, ausgenommen Küchen",
 * BauO Bln and BbgBO § 48 (4)).
 */
export type SmokeAlarmRooms = "sleeping" | "habitable";

export function smokeAlarmRule(region: string | undefined): SmokeAlarmRooms {
  return region === "DE-BE" || region === "DE-BB" ? "habitable" : "sleeping";
}

/** Room uses that need a smoke alarm under each rule; hallways out of them come on top. */
export const SMOKE_ALARM_USES: Readonly<Record<SmokeAlarmRooms, ReadonlySet<string>>> = {
  sleeping: new Set(["bedroom", "children"]),
  habitable: new Set(["bedroom", "children", "living", "dining", "office"]),
};
