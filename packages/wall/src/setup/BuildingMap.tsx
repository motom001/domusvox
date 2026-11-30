import { toLocalMetres, type GeoPoint, type RankedBuilding } from "@domusvox/core";

/**
 * The buildings around the address as a simple drawing, north up, with the
 * chosen one highlighted and a number on each building that matches the list.
 * No map tiles: nothing else is loaded from the internet.
 */
export function BuildingMap({
  buildings,
  chosenId,
  plotIds = [],
  parcels = [],
  label,
  north,
}: {
  buildings: readonly RankedBuilding[];
  chosenId: string | undefined;
  /** Further buildings ticked as part of the same plot (#77). */
  plotIds?: readonly string[];
  /**
   * Parcels around the chosen building (#77): the chosen ones dashed, the
   * bordering ones faint; tapping one adds or removes it (the list does the same).
   */
  parcels?: readonly {
    ring: readonly GeoPoint[];
    letter: string;
    chosen: boolean;
    onTap: () => void;
  }[];
  label: string;
  /** The letter for north in the current language. */
  north: string;
}) {
  const first = buildings[0]?.candidate.outline[0];
  if (!first) return null;
  // Centre on the best guess so it is in the middle of the drawing.
  const origin: GeoPoint =
    buildings[0]?.candidate.outline.reduce(
      (sum, p, _i, all) => ({
        lat: sum.lat + p.lat / all.length,
        lon: sum.lon + p.lon / all.length,
      }),
      { lat: 0, lon: 0 },
    ) ?? first;
  const shapes = buildings.map((b) => toLocalMetres(b.candidate.outline, origin));
  const grounds = parcels
    .filter((p) => p.ring.length >= 3)
    .map((p) => ({ ...p, local: toLocalMetres(p.ring, origin) }));
  const all = [...shapes.flat(), ...grounds.filter((g) => g.chosen).flatMap((g) => g.local)];
  const extent = Math.max(20, ...all.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) + 4;
  const view = `${String(-extent)} ${String(-extent)} ${String(extent * 2)} ${String(extent * 2)}`;
  const fontSize = extent / 14;

  return (
    <svg class="setup__map" viewBox={view} role="img" aria-label={label}>
      {grounds.map((g) => {
        // The letter in the north-west corner, where buildings rarely are.
        const cx = Math.min(...g.local.map((p) => p.x)) + fontSize * 0.7;
        const cy = Math.min(...g.local.map((p) => p.y)) + fontSize * 0.8;
        return (
          <g
            key={g.letter}
            class={`setup__parcel${g.chosen ? " is-chosen" : ""}`}
            onClick={g.onTap}
          >
            <polygon
              points={g.local.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ")}
              stroke-width={fontSize * (g.chosen ? 0.15 : 0.08)}
              stroke-dasharray={`${String(fontSize * 0.6)} ${String(fontSize * 0.4)}`}
            />
            <text
              x={cx}
              y={cy}
              font-size={fontSize}
              text-anchor="middle"
              dominant-baseline="middle"
            >
              {g.letter}
            </text>
          </g>
        );
      })}
      {shapes.map((outline, i) => {
        const id = buildings[i]?.candidate.id;
        const chosen = id === chosenId;
        const onPlot = id !== undefined && !chosen && plotIds.includes(id);
        const cx = outline.reduce((s, p) => s + p.x, 0) / Math.max(outline.length, 1);
        const cy = outline.reduce((s, p) => s + p.y, 0) / Math.max(outline.length, 1);
        return (
          <g
            key={id}
            class={`setup__building${chosen ? " is-chosen" : ""}${onPlot ? " is-plot" : ""}`}
          >
            <polygon points={outline.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ")} />
            <text
              x={cx}
              y={cy}
              font-size={fontSize}
              text-anchor="middle"
              dominant-baseline="middle"
            >
              {i + 1}
            </text>
          </g>
        );
      })}
      <g
        class="setup__north"
        transform={`translate(${String(extent - fontSize * 1.5)} ${String(-extent + fontSize * 1.5)})`}
      >
        <path
          d={`M0 ${String(-fontSize)} L${String(fontSize / 2)} ${String(fontSize / 2)} L0 0 L${String(-fontSize / 2)} ${String(fontSize / 2)} Z`}
        />
        <text y={fontSize * 1.6} font-size={fontSize * 0.9} text-anchor="middle">
          {north}
        </text>
      </g>
    </svg>
  );
}
