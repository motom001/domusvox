import {
  cableText,
  circuitsOf,
  electricalOf,
  linePhasesOf,
  localize,
  moduleLabel,
  terminalRangeText,
  roomOutline,
  roomsOnFloor,
  upstreamOf,
  type BoardModule,
  type House,
  type Point,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { partHints, partProblems } from "./checks.ts";
import { below, kindGroup, placeIn, pointsSupplied, roomsSupplied } from "./group.ts";
import { kindName, moduleText } from "./texts.ts";

/** Volts of a household circuit, to turn a load in watts into amperes. */
const VOLTS = 230;

const centre = (points: readonly Point[]): Point => ({
  x: points.reduce((n, p) => n + p.x, 0) / Math.max(1, points.length),
  y: points.reduce((n, p) => n + p.y, 0) / Math.max(1, points.length),
});

/**
 * The floors with rooms a part supplies, drawn small (#654): every room of
 * the floor as an outline, the supplied ones tinted in the part's colour,
 * the sockets, lights and appliances it feeds as dots.
 */
function MiniPlan({
  house,
  module,
  language,
  t,
}: {
  readonly house: House;
  readonly module: BoardModule;
  readonly language: Language;
  readonly t: Translate;
}) {
  const rooms = new Set(roomsSupplied(house, module.id, language));
  if (rooms.size === 0) return null;
  const points = pointsSupplied(house, module.id);
  const spots: Point[] = [
    ...(house.apartment.furniture ?? [])
      .filter((f) => points.has(f.id) && f.footprint.length > 0)
      .map((f) => centre(f.footprint)),
    ...house.household.devices.flatMap((d) => (points.has(d.id) && d.position ? [d.position] : [])),
  ];
  const floors = house.building.floors.filter((f) =>
    roomsOnFloor(house, f.id).some((r) => rooms.has(r.id)),
  );
  return (
    <div class="part-card__plans">
      {floors.map((floor) => {
        const all = roomsOnFloor(house, floor.id);
        const corners = all.flatMap((r) => roomOutline(r));
        const minX = Math.min(...corners.map((p) => p.x));
        const minY = Math.min(...corners.map((p) => p.y));
        const width = Math.max(...corners.map((p) => p.x)) - minX;
        const depth = Math.max(...corners.map((p) => p.y)) - minY;
        const pad = Math.max(width, depth) * 0.03;
        const fed = all.filter((r) => rooms.has(r.id));
        const floorName = localize(floor.name, language);
        return (
          <figure key={floor.id} class="part-card__plan">
            <svg
              viewBox={`${String(minX - pad)} ${String(minY - pad)} ${String(width + 2 * pad)} ${String(depth + 2 * pad)}`}
              role="img"
              aria-label={t("fuse.card.planLabel", {
                floor: floorName,
                rooms: fed.map((r) => localize(r.name, language)).join(", "),
              })}
            >
              {all.map((room) => (
                <polygon
                  key={room.id}
                  points={roomOutline(room)
                    .map((p) => `${String(p.x)},${String(p.y)}`)
                    .join(" ")}
                  class={
                    rooms.has(room.id) ? "part-card__room part-card__room--fed" : "part-card__room"
                  }
                  vector-effect="non-scaling-stroke"
                />
              ))}
              {fed.map((room) => {
                const c = centre(roomOutline(room));
                return (
                  <text
                    key={room.id}
                    x={c.x}
                    y={c.y}
                    class="part-card__room-name"
                    text-anchor="middle"
                    dominant-baseline="middle"
                    style={{ fontSize: `${String(Math.max(width, depth) / 28)}px` }}
                  >
                    {localize(room.name, language)}
                  </text>
                );
              })}
              {spots.map((p, i) => (
                <circle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={Math.max(width, depth) / 70}
                  class="part-card__point"
                />
              ))}
            </svg>
            <figcaption>{floorName}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}

/**
 * The head of the chosen part beside the box (#654), for the Workbench and
 * for Home: what it is and where it sits, its values, the load behind it, a
 * small plan of what it supplies, what it hangs on and what hangs on it.
 */
export function PartCard({
  house,
  module,
  language,
  t,
  headingId,
  onClose,
  onOutage,
  onSelect,
}: {
  readonly house: House;
  readonly module: BoardModule;
  readonly language: Language;
  readonly t: Translate;
  readonly headingId: string;
  readonly onClose?: () => void;
  /** Shows in the box what goes dark with this part. */
  readonly onOutage?: () => void;
  /** Chooses another part, e.g. the RCD it hangs on. */
  readonly onSelect?: (id: string) => void;
}) {
  const problems = partProblems(house, module);
  const hints = partHints(house, module);
  const board = electricalOf(house).boards.find((b) => b.id === module.boardId);
  const place = board ? placeIn(board, module) : undefined;
  const label = moduleLabel(house, module);
  const up = upstreamOf(house, module.id);
  const down = below(house, module.id);
  const circuits = [module, ...down].flatMap((m) => circuitsOf(house, m.id));
  const cables = [
    ...new Set(
      circuitsOf(house, module.id).flatMap((c) => (c.cable ? [cableText(c.cable, language)] : [])),
    ),
  ];
  const watts = circuits.reduce((n, c) => n + (c.load ?? 0), 0);
  const amps = watts / VOLTS;
  const share =
    module.ratedCurrent && watts > 0 ? Math.min(1, amps / module.ratedCurrent) : undefined;
  const values: [string, string][] = [];
  if (module.ratedCurrent !== undefined)
    values.push([
      t("fuse.card.rated"),
      `${module.characteristic ?? ""}${String(module.ratedCurrent)} A`,
    ]);
  if (module.poles !== undefined) values.push([t("fuse.card.poles"), String(module.poles)]);
  if (module.crossSection !== undefined)
    values.push([t("fuse.crossSection"), t("fuse.mm2", { value: module.crossSection })]);
  if (module.clamps && module.clamps.length > 0)
    values.push([t("fuse.clamps"), module.clamps.join(" ")]);
  // On a terminal strip: which breaker lands on which terminals, e.g. "1-3 F5 Herd".
  if (module.kind === "terminals") {
    const all = electricalOf(house);
    for (const c of all.circuits) {
      if (c.terminals?.strip !== module.id) continue;
      const breaker = all.modules.find((m) => m.id === c.protectedBy);
      values.push([
        `${moduleLabel(house, module)}:${terminalRangeText(c.terminals)}`,
        [breaker ? moduleLabel(house, breaker) : "", localize(c.name, language)]
          .filter(Boolean)
          .join(" "),
      ]);
    }
  }
  if (module.outlets !== undefined) values.push([t("fuse.outlets"), String(module.outlets)]);
  if (module.residualCurrent !== undefined)
    values.push([
      t("fuse.card.residual"),
      [
        `${String(module.residualCurrent)} mA`,
        module.rcdType && t("fuse.card.type", { type: module.rcdType }),
      ]
        .filter(Boolean)
        .join(" · "),
    ]);
  if (cables.length > 0) values.push([t("fuse.card.cable"), cables.join(", ")]);
  // Where the wires from this breaker land in the box, e.g. "X5:1-3".
  const landing = circuitsOf(house, module.id).flatMap((c) => {
    const range = c.terminals;
    if (!range) return [];
    const strip = electricalOf(house).modules.find((m) => m.id === range.strip);
    return strip ? [`${moduleLabel(house, strip)}:${terminalRangeText(range)}`] : [];
  });
  if (landing.length > 0) values.push([t("fuse.landsOn"), landing.join(", ")]);
  if (circuits.length > 0) values.push([t("fuse.card.circuits"), String(circuits.length)]);
  const phases = linePhasesOf(house, module);
  if (phases) values.push([t("fuse.more.phase"), phases.phases.join(", ")]);
  const made = [module.manufacturer, module.model].filter(Boolean).join(" ");
  if (made) values.push([t("fuse.card.made"), made]);
  if (module.serial) values.push([t("fuse.more.serial"), module.serial]);
  if (module.location) values.push([t("fuse.card.location"), module.location]);
  if (module.bus)
    values.push([
      t("fuse.bus.title"),
      [
        t(`fuse.bus.system.${module.bus.system}`),
        module.bus.address,
        module.bus.channels?.length &&
          t("fuse.card.channels", { count: module.bus.channels.length }),
      ]
        .filter(Boolean)
        .join(" · "),
    ]);
  if (module.tags?.length) values.push([t("fuse.more.tags"), module.tags.join(", ")]);
  const lastNote = module.notes?.at(-1);
  if (lastNote)
    values.push([
      t("fuse.card.lastNote"),
      `${new Date(lastNote.date).toLocaleDateString(language)}: ${lastNote.text}`,
    ]);

  const chip = (m: BoardModule) => (
    <li key={m.id}>
      <button
        type="button"
        class="part-card__chip"
        data-group={kindGroup(m.kind)}
        onClick={() => onSelect?.(m.id)}
        disabled={!onSelect}
        aria-label={moduleText(house, m, t, language)}
        title={moduleText(house, m, t, language)}
      >
        <span class="part-card__dot" aria-hidden="true" />
        {moduleLabel(house, m) || kindName(m.kind, t)}
      </button>
    </li>
  );

  return (
    <div class="part-card" data-group={kindGroup(module.kind)}>
      <div class="part-card__top">
        <span class="part-card__badge">
          <span class="part-card__dot" aria-hidden="true" />
          {label || "–"}
        </span>
        <span class="part-card__kind">{kindName(module.kind, t)}</span>
        {onClose && (
          <button type="button" class="part-card__close" onClick={onClose}>
            {t("fuse.close")}
          </button>
        )}
      </div>
      <h2 id={headingId} class="part-card__title">
        {moduleText(house, module, t, language)}
      </h2>
      {place && (
        <p class="part-card__place">
          {place.fields > 1
            ? t("fuse.card.placeField", place)
            : t("fuse.card.place", { row: place.row, slot: place.slot })}
        </p>
      )}
      {onOutage && (circuits.length > 0 || down.length > 0) && (
        <div class="part-card__actions">
          <button type="button" onClick={onOutage}>
            {t("fuse.menu.outage")}
          </button>
        </div>
      )}

      {problems.length > 0 && (
        <ul class="fuse-box__problems" aria-label={t("fuse.checkThis")}>
          {problems.map((p) => (
            <li key={p}>{t(`fuse.problem.${p}`)}</li>
          ))}
        </ul>
      )}
      {hints.map((h) => (
        <p key={h} class="part-card__hint">
          {t(`fuse.note.${h}`)}
        </p>
      ))}

      {values.length > 0 && (
        <>
          <h3 class="part-card__heading">{t("fuse.card.values")}</h3>
          <dl class="part-card__values">
            {values.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </>
      )}

      {watts > 0 && (
        <>
          <h3 class="part-card__heading">{t("fuse.card.load")}</h3>
          <div class="part-card__load">
            <p>
              <strong>{amps.toLocaleString(language, { maximumFractionDigits: 1 })}</strong>
              {module.ratedCurrent ? ` / ${String(module.ratedCurrent)} A` : " A"}
              {share !== undefined && <span>{Math.round(share * 100)} %</span>}
            </p>
            {share !== undefined && (
              <meter
                min={0}
                max={1}
                low={0.6}
                high={0.85}
                optimum={0.3}
                value={share}
                aria-label={t("fuse.card.load")}
              />
            )}
            <p class="part-card__note">
              {t("fuse.card.loadText", {
                watts: watts.toLocaleString(language),
              })}
            </p>
          </div>
        </>
      )}

      {roomsSupplied(house, module.id, language).length > 0 && (
        <>
          <h3 class="part-card__heading">{t("fuse.card.supplies")}</h3>
          <MiniPlan house={house} module={module} language={language} t={t} />
        </>
      )}

      {up.length > 0 && (
        <>
          <h3 class="part-card__heading">{t("fuse.card.fedBy")}</h3>
          <ul class="part-card__chips">{up.map(chip)}</ul>
        </>
      )}
      {down.length > 0 && (
        <>
          <h3 class="part-card__heading">{t("fuse.card.feeds")}</h3>
          <ul class="part-card__chips">{down.map(chip)}</ul>
        </>
      )}
    </div>
  );
}
