import {
  buildingsOnParcels,
  compassOf,
  parcelsTouch,
  polygonArea,
  toLocalMetres,
  type GeoPoint,
  type RankedBuilding,
} from "@domusvox/core";
import { ChoiceList } from "../components/ChoiceList.tsx";
import { formatList, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import type { SetupState } from "./state.ts";

type Ring = readonly GeoPoint[];

/** The middle of a ring (average of its corners). */
function middle(ring: Ring): GeoPoint {
  const n = Math.max(ring.length, 1);
  return {
    lat: ring.reduce((sum, p) => sum + p.lat, 0) / n,
    lon: ring.reduce((sum, p) => sum + p.lon, 0) / n,
  };
}

/**
 * The parcels as a source gave them, the one with the house first and the
 * others by distance from it, so the letters on the map start next door.
 */
export function orderParcels(found: readonly Ring[]): Ring[] {
  const [own, ...rest] = found;
  if (!own) return [];
  const origin = middle(own);
  const distance = (ring: Ring) => {
    const [p] = toLocalMetres([middle(ring)], origin);
    return p ? Math.hypot(p.x, p.y) : Infinity;
  };
  return [own, ...[...rest].sort((a, b) => distance(a) - distance(b))];
}

/** The parcels' numbers from the land register in the order of `orderParcels` ("" where unknown). */
export function orderNumbers(
  found: readonly Ring[],
  numbers: readonly string[] | undefined,
): string[] | undefined {
  if (!numbers?.some(Boolean)) return undefined;
  const ordered = orderParcels(found);
  return ordered.map((ring) => numbers[found.indexOf(ring)] ?? "");
}

/**
 * The name of a parcel on the map and in the list: its number in the land
 * register (e.g. "123/4") where the source gives it, otherwise a letter.
 */
export function parcelLabel(
  parcels: { readonly numbers?: readonly string[] | undefined },
  index: number,
): string {
  const number = parcels.numbers?.[index];
  return number !== undefined && number !== "" ? number : parcelLetter(index);
}

/** A letter for a parcel: A, B, …, Z, AA, AB, … */
export function parcelLetter(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : parcelLetter(Math.floor(index / 26) - 1) + letter;
}

/** The parcels of the chosen building that belong to the plot, if known. */
export function chosenParcels(state: SetupState): Ring[] | undefined {
  const parcels = state.parcels;
  if (!parcels || parcels.buildingId !== state.chosenId) return undefined;
  return parcels.chosen.flatMap((i) => (parcels.all[i] ? [parcels.all[i]] : []));
}

/** The parcels to offer: the chosen ones and those bordering on them. */
export function offeredParcels(all: readonly Ring[], chosen: readonly number[]): number[] {
  return all.flatMap((ring, i) =>
    chosen.includes(i) ||
    chosen.some((c) => {
      const other = all[c];
      return other !== undefined && parcelsTouch(other, ring);
    })
      ? [i]
      : [],
  );
}

/**
 * The plot after the chosen parcels changed: buildings on a parcel that was
 * added are ticked, buildings that were only on a parcel that was taken away
 * are unticked; names already given stay.
 */
export function plotForParcels(
  state: SetupState,
  chosen: readonly number[],
  defaultName: (n: number) => string,
): Record<string, string> {
  const parcels = state.parcels;
  const buildings = state.buildings ?? [];
  if (!parcels) return { ...(state.plot ?? {}) };
  const candidates = buildings.map((b) => b.candidate);
  const rings = (indices: readonly number[]) =>
    indices.flatMap((i) => (parcels.all[i] ? [parcels.all[i]] : []));
  const before = new Set(buildingsOnParcels(candidates, rings(parcels.chosen)));
  const after = new Set(buildingsOnParcels(candidates, rings(chosen)));
  const plot = Object.fromEntries(
    Object.entries(state.plot ?? {}).filter(([id]) => after.has(id) || !before.has(id)),
  );
  for (const id of after) {
    if (before.has(id) || id === state.chosenId || id in plot) continue;
    plot[id] = defaultName(buildings.findIndex((b) => b.candidate.id === id) + 1);
  }
  return plot;
}

/**
 * Which parcels make up the plot (#77): the one with the house, and any
 * bordering parcel the person adds, by list or by tapping it on the map.
 */
export function ParcelChoices({
  t,
  language,
  state,
  onToggle,
}: {
  t: Translate;
  language: Language;
  state: SetupState;
  onToggle: (chosen: number[]) => void;
}) {
  const parcels = state.parcels;
  if (!parcels || parcels.buildingId !== state.chosenId) return null;
  const own = parcels.all[0];
  if (!own) return null;
  const origin = middle(own);
  const offered = offeredParcels(parcels.all, parcels.chosen);
  const describe = (i: number) => {
    const ring = parcels.all[i] ?? [];
    const area = Math.round(polygonArea(toLocalMetres(ring, origin)));
    const [p] = toLocalMetres([middle(ring)], origin);
    // x east, y south: the bearing from the own parcel, 0 = north.
    const bearing = p ? (Math.atan2(p.x, -p.y) * 180) / Math.PI : 0;
    const where =
      i === 0
        ? t("setup.parcelOwn")
        : t("setup.parcelNext", {
            direction: t(`compass.${compassOf(bearing)}` as MessageKey),
          });
    return t("setup.parcelName", {
      letter: parcelLabel(parcels, i),
      where,
      area: area.toLocaleString(language),
    });
  };
  const summary = formatList(
    language,
    parcels.chosen.map((i) => t("setup.parcelLetter", { letter: parcelLabel(parcels, i) })),
  );
  return (
    <section class="setup__plot" aria-describedby="setup-parcels-hint">
      <ChoiceList
        label={t("setup.parcelsQuestion")}
        name="setup-parcels"
        multiple
        summary={summary}
        choices={offered.map((i) => ({ value: String(i), label: describe(i) }))}
        selected={parcels.chosen.map(String)}
        onChange={(values) => {
          const chosen = values.map(Number).filter((i) => Number.isInteger(i));
          // The parcel with the house always belongs to the plot.
          onToggle(chosen.includes(0) ? chosen : [0, ...chosen]);
        }}
      />
      <p id="setup-parcels-hint" class="setup__hint">
        {t("setup.parcelsHint")}
      </p>
    </section>
  );
}

/** Buildings on the chosen parcels, other than the house itself. */
export function othersOnParcels(
  buildings: readonly RankedBuilding[],
  rings: readonly Ring[],
  houseId: string | undefined,
): string[] {
  return buildingsOnParcels(
    buildings.map((b) => b.candidate),
    rings,
  ).filter((id) => id !== houseId);
}
