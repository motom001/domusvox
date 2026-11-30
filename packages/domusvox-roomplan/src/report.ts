/**
 * Reads the room report that scan apps put next to their floor plan export
 * (Polycam's "Floor Plan" export has a CSV with one block per room and one
 * for the whole scan). DomusVox takes only the compass direction and the
 * floor areas. The file also holds the address, latitude, longitude and
 * altitude: those are skipped while reading and never kept.
 */
import { unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import {
  openRing,
  roomOutline,
  roomsOnFloor,
  type House,
  localize,
  type LocalizedName,
  type Room,
} from "@domusvox/core";
import { polygonArea } from "./geometry.ts";
import { ROOM_LABEL_NAMES } from "./house.ts";

export interface ReportRoom {
  /** The name in the report, e.g. "Kitchen" or "Other 1". */
  readonly name: string;
  /** The room type, if the name is one DomusVox knows. */
  readonly label?: string;
  /** Floor area in square metres. */
  readonly area: number;
}

export interface ScanReport {
  /** Where the scan's x axis pointed, in degrees clockwise from north, and how sure the app was. */
  readonly compass?: { readonly degrees: number; readonly uncertainty?: number };
  readonly rooms: readonly ReportRoom[];
  /** The whole living area in square metres. */
  readonly total?: number;
}

export class ScanReportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScanReportError";
  }
}

/** Only these keys are read; everything else in the file is skipped. */
const AREA = /^floor area \[(m|ft)\^2\]$/i;
const TOTAL = /^total livable floor area \[(m|ft)\^2\]$/i;
const COMPASS = /^compass direction \[deg\]$/i;
const UNCERTAINTY = /^compass direction uncertainty\b.*\[deg\]$/i;
const SQUARE_FOOT = 0.09290304;

const LABELS: Readonly<Record<string, string>> = {
  "living room": "livingRoom",
  livingroom: "livingRoom",
  bedroom: "bedroom",
  office: "office",
  kitchen: "kitchen",
  bathroom: "bathroom",
  "dining room": "diningRoom",
  hallway: "hallway",
  hall: "hallway",
};

/** The fields of one CSV line, with quotes and doubled quotes handled. */
function fields(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line.charAt(i);
    if (quoted) {
      if (c === '"' && line.charAt(i + 1) === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      out.push(field.trim());
      field = "";
    } else {
      field += c;
    }
  }
  out.push(field.trim());
  return out;
}

const number = (text: string | undefined): number | undefined => {
  if (text === undefined || text === "") return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
};

/** Reads the report from its CSV text. */
export function parseScanReport(text: string): ScanReport {
  const areas = new Map<string, number>();
  let total: number | undefined;
  let degrees: number | undefined;
  let uncertainty: number | undefined;
  for (const line of text.split(/\r?\n/)) {
    const [section = "", key = "", ...rest] = fields(line);
    // The value is the first field after the key; long values are never looked at.
    const value = rest.find((v) => v !== "");
    const unit = (match: RegExpMatchArray) => (match[1]?.toLowerCase() === "ft" ? SQUARE_FOOT : 1);
    const area = AREA.exec(key);
    const whole = TOTAL.exec(key);
    if (area) {
      const v = number(value);
      if (v !== undefined && v > 0) areas.set(section, v * unit(area));
    } else if (whole) {
      const v = number(value);
      if (v !== undefined && v > 0) total = v * unit(whole);
    } else if (COMPASS.test(key)) {
      degrees = number(value);
    } else if (UNCERTAINTY.test(key)) {
      uncertainty = number(value);
    }
  }
  if (areas.size === 0 && total === undefined && degrees === undefined) {
    throw new ScanReportError("The file has no room areas and no compass direction.");
  }
  const rooms = [...areas].map(([name, area]): ReportRoom => {
    const label = LABELS[name.toLowerCase().replace(/\s*\d+$/, "")];
    return { name, ...(label ? { label } : {}), area: Math.round(area * 100) / 100 };
  });
  return {
    ...(degrees !== undefined
      ? {
          compass: {
            degrees: Math.round((((degrees % 360) + 360) % 360) * 10) / 10,
            ...(uncertainty !== undefined ? { uncertainty } : {}),
          },
        }
      : {}),
    rooms,
    ...(total !== undefined ? { total: Math.round(total * 100) / 100 } : {}),
  };
}

/** Reads the report from a CSV file or from the zip of a floor plan export. */
export function readScanReport(bytes: Uint8Array): ScanReport {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = unzipSync(bytes, { filter: (f) => /\.csv$/i.test(f.name) });
    const csv = Object.values(files)[0];
    if (!csv) throw new ScanReportError("The zip file contains no CSV report.");
    return parseScanReport(new TextDecoder().decode(csv));
  }
  return parseScanReport(new TextDecoder().decode(bytes));
}

/** Room areas that differ from the report by more than this share are listed. */
const AREA_TOLERANCE = 0.07;
/** A compass less sure than this (degrees) is not used. */
const COMPASS_DOUBT = 20;
/** The compass agrees with the plan within this many degrees. */
const COMPASS_AGREES = 30;

export interface AreaDifference {
  readonly room: string;
  readonly plan: number;
  readonly report: number;
}

export interface ReportComparison {
  /** Rooms whose area differs noticeably, with the room's name in the plan. */
  readonly differences: readonly AreaDifference[];
  /** Rooms in the report that no room in the plan matches. */
  readonly missing: readonly ReportRoom[];
  readonly planTotal: number;
  readonly reportTotal?: number;
  /**
   * The compass, compared with the plan: how many degrees the scan's north is
   * off from the plan's north (positive clockwise). Missing if there is no
   * compass, no scanned room or no house outline that says where north is.
   */
  readonly compass?:
    | { readonly state: "unsure"; readonly uncertainty: number }
    | { readonly state: "no-scan" }
    | { readonly state: "no-outline" }
    | { readonly state: "agrees" | "turned"; readonly off: number };
}

const roomArea = (room: Room) => polygonArea(openRing(roomOutline(room)));

/** True if a room's name (in any language) is the name of a room type, perhaps numbered. */
const isOfType = (name: LocalizedName, label: string) => {
  const known = ROOM_LABEL_NAMES[label];
  if (!known) return false;
  const names = typeof name === "string" ? [name] : Object.values(name);
  const plain = (n: string) =>
    n
      .trim()
      .replace(/\s*\d+$/, "")
      .toLowerCase();
  return names.some((n) => [known.en, known.de].some((k) => plain(n) === k.toLowerCase()));
};

/** Compares a floor of the house with the report of its scan. */
export function compareWithReport(
  house: House,
  floorId: string,
  report: ScanReport,
  language: string,
): ReportComparison {
  const rooms = roomsOnFloor(house, floorId);
  const free = new Set(rooms);
  const pairs: { room: Room; entry: ReportRoom }[] = [];
  const missing: ReportRoom[] = [];
  // Rooms of a known type first, by type; the largest pair up with the largest.
  const byArea = (a: { area: number }, b: { area: number }) => b.area - a.area;
  const typed = [...report.rooms].filter((r) => r.label).sort(byArea);
  const others = [...report.rooms].filter((r) => !r.label).sort(byArea);
  for (const entry of typed) {
    const candidates = [...free]
      .filter((r) => entry.label && isOfType(r.name, entry.label))
      .sort((a, b) => roomArea(b) - roomArea(a));
    const room = candidates[0];
    if (room) {
      free.delete(room);
      pairs.push({ room, entry });
    } else {
      others.push(entry);
    }
  }
  // Other rooms go to the remaining room with the closest area, if it is close at all.
  for (const entry of others) {
    const room = [...free]
      .map((r) => ({ r, gap: Math.abs(roomArea(r) - entry.area) / entry.area }))
      .sort((a, b) => a.gap - b.gap)[0];
    if (room && room.gap <= 0.25) {
      free.delete(room.r);
      pairs.push({ room: room.r, entry });
    } else {
      missing.push(entry);
    }
  }
  const differences = pairs
    .map(({ room, entry }) => ({
      room: localize(room.name, language),
      plan: Math.round(roomArea(room) * 10) / 10,
      report: Math.round(entry.area * 10) / 10,
    }))
    .filter((d) => Math.abs(d.plan - d.report) > AREA_TOLERANCE * Math.max(d.plan, d.report));
  const planTotal = Math.round(rooms.reduce((s, r) => s + roomArea(r), 0) * 10) / 10;
  const compass = compareCompass(house, rooms, report);
  return {
    differences,
    missing,
    planTotal,
    ...(report.total !== undefined ? { reportTotal: Math.round(report.total * 10) / 10 } : {}),
    ...(compass ? { compass } : {}),
  };
}

function compareCompass(
  house: House,
  rooms: readonly Room[],
  report: ScanReport,
): ReportComparison["compass"] {
  const compass = report.compass;
  if (!compass) return undefined;
  if ((compass.uncertainty ?? 0) > COMPASS_DOUBT) {
    return { state: "unsure", uncertainty: Math.round(compass.uncertainty ?? 0) };
  }
  const turn = rooms.find((r) => r.scanTurn !== undefined)?.scanTurn;
  if (turn === undefined) return { state: "no-scan" };
  if (!house.building.site || openRing(house.building.site.outline).length < 3) {
    return { state: "no-outline" };
  }
  return { ...compassOffset(turn, compass.degrees) };
}

/**
 * The axis of the scan whose direction the scan app's compass gives, as a
 * bearing on the scan's own plan (0 = up, 90 = right, clockwise). Polycam gives
 * the direction of the scan's x axis (right on its plan); checked with a real
 * export of a home whose orientation is known.
 */
const COMPASS_AXIS = 90;

/**
 * How far the scan's north is off from the plan's north, in degrees clockwise
 * (positive: the plan has to turn anticlockwise). The room was turned by
 * `scanTurn` from the scan's own frame.
 */
export function compassOffset(
  scanTurn: number,
  degrees: number,
): { state: "agrees" | "turned"; off: number } {
  const off = Math.round(((((scanTurn + COMPASS_AXIS - degrees) % 360) + 540) % 360) - 180) + 0;
  return {
    state: Math.abs(off) <= COMPASS_AGREES ? "agrees" : "turned",
    off: off === -180 ? 180 : off,
  };
}

const WORDS = {
  en: {
    differs: (room: string, plan: string, report: string) =>
      `${room}: ${plan} m² in the plan, ${report} m² in the scan app.`,
    missing: (room: string, area: string) =>
      `The scan app lists ${room} (${area} m²), which the plan does not have.`,
    matches: "The room areas match the scan app.",
    total: (plan: string, report: string) =>
      `All rooms: ${plan} m² in the plan, ${report} m² living area in the scan app. The plan measures to the middle of the walls.`,
    unsure: (n: number) =>
      `The scan app's compass was unsure (±${n}°), so DomusVox does not use it.`,
    noScan:
      "The rooms on this floor do not come from a scan import, so the compass cannot be checked. Import the scan again to use it.",
    noOutline:
      "The compass is only checked once the house outline is there (Start from the address).",
    agrees: (n: number) => `The compass of the scan app agrees with the plan (off by ${n}°).`,
    turned: (n: number) => `By the compass of the scan app, the plan is turned by about ${n}°.`,
  },
  de: {
    differs: (room: string, plan: string, report: string) =>
      `${room}: ${plan} m² im Plan, ${report} m² laut Scan-App.`,
    missing: (room: string, area: string) =>
      `Die Scan-App nennt ${room} (${area} m²), das fehlt im Plan.`,
    matches: "Die Raumflächen passen zur Scan-App.",
    total: (plan: string, report: string) =>
      `Alle Räume: ${plan} m² im Plan, ${report} m² Wohnfläche laut Scan-App. Der Plan misst bis zur Wandmitte.`,
    unsure: (n: number) =>
      `Der Kompass der Scan-App war unsicher (±${n}°), DomusVox nutzt ihn nicht.`,
    noScan:
      "Die Räume auf diesem Stockwerk stammen nicht aus einem Scan-Import, darum lässt sich der Kompass nicht prüfen. Importiere den Scan noch einmal, um ihn zu nutzen.",
    noOutline:
      "Der Kompass wird geprüft, sobald der Hausumriss da ist (Einstieg über die Adresse).",
    agrees: (n: number) => `Der Kompass der Scan-App passt zum Plan (Abweichung ${n}°).`,
    turned: (n: number) => `Laut Kompass der Scan-App ist der Plan um etwa ${n}° gedreht.`,
  },
} as const;

/** The comparison as short sentences (English and German; others fall back to English). */
export function describeReport(comparison: ReportComparison, language: string): string[] {
  const lang = language.toLowerCase().startsWith("de") ? "de" : "en";
  const words = WORDS[lang];
  const numbers = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const format = (n: number) => numbers.format(n);
  const lines: string[] = [];
  const c = comparison.compass;
  if (c?.state === "unsure") lines.push(words.unsure(c.uncertainty));
  if (c?.state === "no-scan") lines.push(words.noScan);
  if (c?.state === "no-outline") lines.push(words.noOutline);
  if (c?.state === "agrees") lines.push(words.agrees(Math.abs(c.off)));
  if (c?.state === "turned") lines.push(words.turned(Math.abs(c.off)));
  for (const d of comparison.differences) {
    lines.push(words.differs(d.room, format(d.plan), format(d.report)));
  }
  for (const m of comparison.missing) lines.push(words.missing(m.name, format(m.area)));
  if (comparison.differences.length === 0 && comparison.missing.length === 0) {
    lines.push(words.matches);
  }
  if (comparison.reportTotal !== undefined) {
    lines.push(words.total(format(comparison.planTotal), format(comparison.reportTotal)));
  }
  return lines;
}
