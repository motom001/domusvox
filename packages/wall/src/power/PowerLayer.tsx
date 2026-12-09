import {
  LINE_PHASES,
  electricalOf,
  phaseOff,
  moduleLabel,
  modulesOn,
  type BoardModule,
  type House,
  type ModuleKind,
} from "@domusvox/core";
import { partText } from "../fuse-box/CircuitsPanel.tsx";
import { Icon, type IconName } from "../components/Icon.tsx";
import type { Translate } from "../i18n/index.ts";
import { countByKind, type PointKind, type PowerPoint } from "./points.ts";
import type { Route } from "@domusvox/core";
import { isThreePhase } from "../fuse-box/PhaseFields.tsx";

const ICON: Record<PointKind, IconName> = {
  socket: "plug",
  light: "light",
  switch: "switch",
  appliance: "appliance",
  box: "fusebox",
};

/** Kinds of the box that can be switched off by hand in the simulation. */
const SWITCHABLE: ReadonlySet<ModuleKind> = new Set([
  "main_switch",
  "rcd",
  "rcbo",
  "mcb",
  "afdd",
  "fuse",
]);

/** The parts of every board that can be switched off, in the order of the box. */
export function switchableModules(house: House): BoardModule[] {
  return electricalOf(house).boards.flatMap((b) =>
    modulesOn(house, b.id).filter((m) => SWITCHABLE.has(m.kind)),
  );
}

/** "Socket 2 · Kitchen", for a point of the layer. */
export function pointText(point: PowerPoint, t: Translate): string {
  if (point.kind === "box")
    return point.name
      ? `${t("power.box", { n: point.number, room: point.roomName })} (${point.name})`
      : t("power.box", { n: point.number, room: point.roomName });
  return partText({ ...point, kind: point.kind }, t);
}

const percent = (value: number, total: number) => `${(value / total) * 100}%`;

/**
 * The electrical layer over the floor plan: every socket, light, switch and
 * appliance as a dot with the label of its breaker, the drawn electrical
 * lines as hatched bands where nobody should drill. In the simulation a tap
 * on a dot switches its breaker off; dots without power are struck through.
 */
export function PowerOverlay(props: {
  readonly points: readonly PowerPoint[];
  readonly lines: readonly Route[];
  readonly extent: { x: number; y: number; width: number; depth: number };
  readonly simulate: boolean;
  readonly dead: ReadonlySet<string>;
  readonly t: Translate;
  readonly onTap: (pointId: string) => void;
}) {
  const { points, lines, extent, simulate, dead, t, onTap } = props;
  return (
    <div class={`power${simulate ? " power--simulate" : ""}`}>
      {lines.length > 0 && (
        <svg
          class="power__lines"
          viewBox={`${extent.x} ${extent.y} ${extent.width} ${extent.depth}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <pattern
              id="power-hatch"
              patternUnits="userSpaceOnUse"
              width="0.12"
              height="0.12"
              patternTransform="rotate(45)"
            >
              <rect width="0.05" height="0.12" class="power__hatch" />
            </pattern>
          </defs>
          {lines.map((line) => {
            const d = line.points.map((p) => `${p.x},${p.y}`).join(" ");
            return (
              <g key={line.id}>
                <polyline points={d} class="power__zone" />
                <polyline points={d} class="power__line" />
              </g>
            );
          })}
        </svg>
      )}
      {points.map((point) => {
        const off = dead.has(point.id);
        const words = pointText(point, t);
        const breaker = point.breakers.join(", ");
        const label = breaker
          ? t(off ? "power.pointOff" : "power.pointOn", { point: words, breaker })
          : t("power.pointNoBreaker", { point: words });
        const body = (
          <>
            <span class={`power__dot power__dot--${point.kind}`}>
              <Icon name={ICON[point.kind]} />
            </span>
            {breaker && <span class="power__label">{breaker}</span>}
          </>
        );
        const style = {
          left: percent(point.at.x - extent.x, extent.width),
          top: percent(point.at.y - extent.y, extent.depth),
        };
        const cls = `power__point${off ? " power__point--off" : ""}${breaker ? "" : " power__point--unknown"}`;
        return simulate && breaker ? (
          <button
            key={point.id}
            type="button"
            class={cls}
            style={style}
            data-point={point.id}
            aria-pressed={off}
            aria-label={label}
            title={label}
            onClick={() => {
              onTap(point.id);
            }}
          >
            {body}
          </button>
        ) : (
          <span
            key={point.id}
            class={cls}
            style={style}
            role="img"
            aria-label={label}
            title={label}
          >
            {body}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Above the plan while the electrical layer is on: the simulation switch,
 * what is off and how many points have no power, every breaker to switch by
 * hand, "Switch everything on", and the legend with the number of points.
 */
export function PowerPanel(props: {
  readonly house: House;
  /** The points on the floor shown, for the legend. */
  readonly points: readonly PowerPoint[];
  readonly hasLines: boolean;
  readonly simulate: boolean;
  readonly off: ReadonlySet<string>;
  /** Points without power in the whole house. */
  readonly deadCount: number;
  readonly t: Translate;
  readonly onSimulate: (on: boolean) => void;
  readonly onModule: (moduleId: string) => void;
  readonly onAllOn: () => void;
}) {
  const { house, points, simulate, off, deadCount, t } = props;
  const modules = switchableModules(house);
  const offModules = modules.filter((m) => off.has(m.id));
  return (
    <section class="power-panel" aria-label={t("power.heading")}>
      <div class="power-panel__top">
        <button
          type="button"
          class="power-panel__simulate"
          aria-pressed={simulate}
          onClick={() => {
            props.onSimulate(!simulate);
          }}
        >
          <Icon name="power" />
          {t(simulate ? "power.simulateOn" : "power.simulateOff")}
        </button>
        {simulate && (
          <button
            type="button"
            class="power-panel__all-on"
            disabled={off.size === 0}
            onClick={props.onAllOn}
          >
            {t("power.allOn")}
          </button>
        )}
      </div>
      {simulate ? (
        <>
          <p class="power-panel__status" role="status">
            {offModules.length === 0 && !LINE_PHASES.some((p) => off.has(phaseOff(p)))
              ? t("power.allLive")
              : t("power.status", {
                  n: deadCount,
                  off: [
                    ...LINE_PHASES.filter((p) => off.has(phaseOff(p))).map((p) =>
                      t("power.phaseOff", { phase: p }),
                    ),
                    ...offModules.map((m) => moduleLabel(house, m)),
                  ].join(", "),
                })}
          </p>
          <p class="power-panel__hint">{t("power.hint")}</p>
          {isThreePhase(house) && (
            <div class="power-panel__modules" role="group" aria-label={t("power.phases")}>
              {LINE_PHASES.map((p) => (
                <button
                  key={p}
                  type="button"
                  class="power-panel__module"
                  aria-pressed={off.has(phaseOff(p))}
                  onClick={() => {
                    props.onModule(phaseOff(p));
                  }}
                >
                  <span>{p}</span>{" "}
                  <span class="power-panel__mark">
                    {t(off.has(phaseOff(p)) ? "power.off" : "power.on")}
                  </span>
                  <span class="visually-hidden">
                    {t(off.has(phaseOff(p)) ? "power.switchOn" : "power.switchOff")}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div class="power-panel__modules" role="group" aria-label={t("power.breakers")}>
            {modules.map((m) => {
              const label = moduleLabel(house, m);
              return (
                <button
                  key={m.id}
                  type="button"
                  class="power-panel__module"
                  aria-pressed={off.has(m.id)}
                  onClick={() => {
                    props.onModule(m.id);
                  }}
                >
                  <span>{label}</span>{" "}
                  <span class="power-panel__mark">
                    {t(off.has(m.id) ? "power.off" : "power.on")}
                  </span>
                  <span class="visually-hidden">
                    {t(off.has(m.id) ? "power.switchOn" : "power.switchOff")}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <p class="power-panel__hint">{t("power.intro")}</p>
      )}
      <ul class="power-panel__legend" aria-label={t("power.legend")}>
        {countByKind(points).map(([kind, n]) => (
          <li key={kind}>
            <span class={`power__dot power__dot--${kind}`} aria-hidden="true">
              <Icon name={ICON[kind]} />
            </span>
            <span>{t(`power.kind.${kind}`)}</span>
            <span class="power-panel__count">{n}</span>
          </li>
        ))}
        {props.hasLines && (
          <li>
            <span class="power-panel__zone" aria-hidden="true" />
            <span>{t("power.lines")}</span>
          </li>
        )}
      </ul>
    </section>
  );
}
