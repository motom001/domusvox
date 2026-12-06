import { localize, openRing, type House, type Point } from "@domusvox/core";
import {
  houseToOpenPlan,
  parcelRings,
  straighteningTurn,
  turnPoints,
  type PlanTurn,
} from "@domusvox/openplan3d";
import { formatList, type Language, type Translate } from "../i18n/index.ts";

/** Where the floor plan editor opens openPlan3D right away (#206). */
export const FRAME_NEXT = "./plan-editor.html?openplan3d";

/** Points turned as openPlan3D will show them. */
function turned(points: readonly Point[], turn: PlanTurn | undefined): Point[] {
  return turnPoints(
    points.map((p) => [p.x, p.y] as const),
    turn,
  ).map(([x, y]) => ({ x, y }));
}

const asPoints = (ring: readonly Point[]) =>
  ring.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");

/**
 * The floor plan frame (#206): the parcels, the house with its outer walls and
 * the further buildings on the plot, laid straight as openPlan3D will show
 * them, with an arrow to north. From here openPlan3D takes over (#207).
 */
export function FrameStep({
  t,
  language,
  house,
}: {
  t: Translate;
  language: Language;
  house: House;
}) {
  const site = house.building.site;
  const turn = straighteningTurn(houseToOpenPlan(house, { language, plot: true }));
  const outline = turned(openRing(site?.outline ?? []), turn);
  const plot = (site?.plot ?? []).map((b) => ({
    name: b.name,
    ring: turned(openRing(b.outline), turn),
  }));
  const parcels = parcelRings(house).map((ring) =>
    turnPoints(ring, turn).map(([x, y]) => ({ x, y })),
  );
  const own = house.apartment.floorIds;
  const floors = house.building.floors.filter((f) => !own || own.includes(f.id));
  const walled = floors.filter((f) =>
    (house.apartment.walls ?? []).some((w) => w.floorId === f.id),
  );
  // Other households' floors with the building's outer walls as a shell (#298).
  const shell = own
    ? house.building.floors.filter(
        (f) => !own.includes(f.id) && (house.apartment.walls ?? []).some((w) => w.floorId === f.id),
      )
    : [];

  const all = [...outline, ...plot.flatMap((b) => b.ring), ...parcels.flat()];
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const pad = 3;
  const minX = Math.min(0, ...xs) - pad;
  const minY = Math.min(0, ...ys) - pad;
  const fontSize = Math.max(Math.max(10, ...xs) - minX, Math.max(10, ...ys) - minY) / 22;
  // Room on the right for the arrow to north, outside the plan.
  const width = Math.max(10, ...xs) + pad + fontSize * 3 - minX;
  const height = Math.max(10, ...ys) + pad - minY;
  // North (0, -1) on the plan, turned like the plan: degrees clockwise from up.
  const north = turn ? (turn.angle * 180) / Math.PI : 0;

  return (
    <>
      <p>{t("setup.frameIntro")}</p>
      <svg
        class="setup__map setup__frame"
        viewBox={`${minX.toFixed(2)} ${minY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}`}
        role="img"
        aria-label={t("setup.frameMap")}
      >
        {parcels.map((ring, i) => (
          <polygon
            key={`parcel-${String(i)}`}
            class="setup__parcel is-chosen"
            points={asPoints(ring)}
            stroke-width={fontSize * 0.12}
            stroke-dasharray={`${String(fontSize * 0.6)} ${String(fontSize * 0.4)}`}
          />
        ))}
        {plot.map((b) => (
          <g key={b.name} class="setup__building is-plot">
            <polygon points={asPoints(b.ring)} />
          </g>
        ))}
        {outline.length >= 3 && (
          <g class="setup__building is-chosen">
            <polygon points={asPoints(outline)} />
          </g>
        )}
        <g
          class="setup__north"
          transform={`translate(${String(minX + width - fontSize * 1.5)} ${String(minY + fontSize * 1.8)})`}
        >
          <path
            transform={`rotate(${north.toFixed(1)})`}
            d={`M0 ${String(-fontSize)} L${String(fontSize / 2)} ${String(fontSize / 2)} L0 0 L${String(-fontSize / 2)} ${String(fontSize / 2)} Z`}
          />
          <text y={fontSize * 1.9} font-size={fontSize * 0.9} text-anchor="middle">
            {t("setup.northShort")}
          </text>
        </g>
      </svg>
      <ul class="setup__frame-list">
        {parcels.length > 0 && <li>{t("setup.frameParcels", { count: parcels.length })}</li>}
        <li>
          {walled.length > 0
            ? t("setup.frameWalls", {
                floors: formatList(
                  language,
                  walled.map((f) => localize(f.name, language)),
                ),
              })
            : t("setup.frameNoWalls")}
        </li>
        {shell.length > 0 && (
          <li>
            {t("setup.frameShell", {
              floors: formatList(
                language,
                shell.map((f) => localize(f.name, language)),
              ),
            })}
          </li>
        )}
        {plot.length > 0 && (
          <li>
            {t("setup.framePlot", {
              names: formatList(
                language,
                plot.map((b) => b.name),
              ),
            })}
          </li>
        )}
        {turn && <li>{t("setup.frameTurned")}</li>}
      </ul>
      <p>{t("setup.frameNext")}</p>
      <a class="primary" href={FRAME_NEXT}>
        {t("setup.frameGo")}
      </a>
    </>
  );
}
