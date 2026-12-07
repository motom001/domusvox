/**
 * The maintenance proof of a flat (#411): one page with every maintenance,
 * when it was done and its proof, that Viktor hands to a tenant, an insurer
 * or the next owner. It is close to COBie's "Job" sheet that architects and
 * facility managers know.
 *
 * It leaves out everything private: notes, the notes written when something
 * was done, documents that are no proof, and everything of other flats. What
 * goes in: the maintenance of the flat's rooms and of what is in them, of the
 * shared parts (stairwell, cellar) and of the whole house (heating, gutters).
 */
import {
  WHOLE_HOUSE,
  maintenanceStatus,
  memoryOf,
  nextDue,
  partsInRoom,
  type DocumentTarget,
  type Maintenance,
  type MaintenanceStatus,
} from "./memory.ts";
import { localize, type House, type LocalizedName } from "./model.ts";
import { WHOLE_HOUSE_ZONE, zonesOf } from "./zones.ts";

/** One time it was done, without the note: only the day and the proof. */
export interface ProofDone {
  readonly date: string;
  readonly proof?: DocumentTarget;
}

export interface ProofRow {
  readonly id: string;
  readonly title: LocalizedName;
  /** The part it is about, as in the house memory ("house" for the whole house). */
  readonly about: string;
  /** Whose it is: the flat's own, shared by the flats, or the whole house's. */
  readonly scope: "flat" | "shared" | "house";
  readonly everyMonths: number;
  /** Newest first. */
  readonly done: readonly ProofDone[];
  /** Undefined: never done, so due now. */
  readonly next: string | undefined;
  readonly status: MaintenanceStatus;
}

export interface MaintenanceProof {
  /** The flat's zone id, or "house" for a house without flats. */
  readonly flatId: string;
  readonly flatName?: LocalizedName;
  /** The day the page was made. */
  readonly made: string;
  readonly rows: readonly ProofRow[];
}

/** The flats a proof can be made for; one entry "house" for a house without flats. */
export function proofFlats(
  house: House,
): readonly { readonly id: string; readonly name?: LocalizedName }[] {
  const flats = zonesOf(house).filter((z) => z.kind === "flat");
  return flats.length === 0
    ? [{ id: WHOLE_HOUSE_ZONE }]
    : flats.map((f) => ({ id: f.id, name: f.name }));
}

const SCOPE_RANK = { flat: 0, shared: 1, house: 2 } as const;

/**
 * The proof page of one flat. Rows: the flat's own first, then the shared
 * parts, then the whole house; within each, by title.
 */
export function maintenanceProof(house: House, flatId: string, today: string): MaintenanceProof {
  const zones = zonesOf(house);
  const flat = zones.find((z) => z.id === flatId && z.kind === "flat");
  const roomsOf = (roomIds: readonly string[]) => {
    const ids = new Set<string>();
    for (const roomId of roomIds) for (const id of partsInRoom(house, roomId)) ids.add(id);
    return ids;
  };
  const own = flat
    ? roomsOf(flat.roomIds)
    : flatId === WHOLE_HOUSE_ZONE
      ? roomsOf(house.apartment.rooms.map((r) => r.id))
      : new Set<string>();
  const shared = flat
    ? roomsOf(zones.filter((z) => z.kind === "shared").flatMap((z) => z.roomIds))
    : new Set<string>();
  // Floors belong to the building: a maintenance there is everyone's.
  const building = new Set<string>([WHOLE_HOUSE, ...house.building.floors.map((f) => f.id)]);

  const scopeOf = (about: string): ProofRow["scope"] | undefined =>
    own.has(about)
      ? "flat"
      : shared.has(about)
        ? "shared"
        : building.has(about) && (flat !== undefined || flatId === WHOLE_HOUSE_ZONE)
          ? "house"
          : undefined;

  const rows = memoryOf(house).flatMap((entry): ProofRow[] => {
    if (entry.kind !== "maintenance") return [];
    const scope = scopeOf(entry.about);
    if (!scope) return [];
    return [proofRow(entry, scope, today)];
  });
  const title = (row: ProofRow) => localize(row.title, "en");
  rows.sort(
    (a, b) => SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope] || title(a).localeCompare(title(b)),
  );
  return {
    flatId,
    ...(flat && { flatName: flat.name }),
    made: today,
    rows,
  };
}

function proofRow(entry: Maintenance, scope: ProofRow["scope"], today: string): ProofRow {
  const done = [...entry.done]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((d): ProofDone => ({ date: d.date, ...(d.proof && { proof: d.proof }) }));
  return {
    id: entry.id,
    title: entry.title,
    about: entry.about,
    scope,
    everyMonths: entry.everyMonths,
    done,
    next: nextDue(entry),
    status: maintenanceStatus(entry, today),
  };
}

/** A cell for a CSV file: quoted when needed, and never read as a formula by a spreadsheet. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
