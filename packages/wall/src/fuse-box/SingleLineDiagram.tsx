import {
  cableText,
  linePlan,
  liveFlow,
  localize,
  linePhasesOf,
  moduleLabel,
  simulateDay,
  simulationSetup,
  solarPeak,
  sourcesOf,
  stepAt,
  STILL_WATTS,
  type DeviceStates,
  type DistributionBoard,
  type House,
  type LineNode,
  type PowerFlow,
  type PowerSource,
} from "@domusvox/core";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { formatPower, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { connectSmartHome } from "../smart-home/connection.ts";
import {
  durationOf,
  isStill,
  sourceWatts,
  strokeOf,
  wireFlow,
  type FlowColour,
} from "./flow-look.ts";
import { arrowOf, BOX_H, BOX_W, lineLayout, type Box, type Wire } from "./line-layout.ts";
import { kindGroup } from "./group.ts";
import { SourcesForm } from "./SourcesForm.tsx";
import { kindName, moduleText, ratingText } from "./texts.ts";

/** Live states from the smart home, connected only when a source names a measuring device. */
function useLiveStates(wanted: boolean): DeviceStates {
  const [states, setStates] = useState<DeviceStates>(() => new Map());
  useEffect(() => {
    if (!wanted) return;
    let stop: (() => void) | undefined;
    let gone = false;
    void connectSmartHome()
      .then((link) => {
        if (!link || gone) {
          link?.stop();
          return;
        }
        setStates(link.states());
        const unsubscribe = link.subscribe(setStates);
        stop = () => {
          unsubscribe();
          link.stop();
        };
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      stop?.();
    };
  }, [wanted]);
  return states;
}

const minuteNow = () => {
  const now = new Date();
  return Math.floor((now.getHours() * 60 + now.getMinutes()) / 15) * 15;
};

const clockText = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Cuts a box's text to what fits; the whole text is in its title. */
const fit = (text: string, chars = 26) =>
  text.length > chars ? `${text.slice(0, chars - 1).trimEnd()}…` : text;

/**
 * The single-line diagram of a board (#658), built from what was entered in
 * the fuse box: the feed from the grid through meter and main switch onto the
 * busbar, the residual current devices with their breakers behind it, and
 * the solar system and battery joining it. The lines move the way the power
 * flows: measured by the smart home where a source names its meter, else
 * simulated over a day, which the view says. With reduced motion the lines
 * stand still and the arrows say the direction.
 */
export function SingleLineDiagram({
  house,
  board,
  language,
  t,
  onHouse,
}: {
  readonly house: House;
  readonly board: DistributionBoard;
  readonly language: Language;
  readonly t: Translate;
  /** In the Workbench: grid, solar and battery can be entered under the drawing. */
  readonly onHouse?: (house: House) => void;
}) {
  const plan = useMemo(() => linePlan(house, board.id), [house, board.id]);
  const measured = sourcesOf(house).some((s) => s.measuredBy !== undefined);
  const states = useLiveStates(measured);
  const live = useMemo(() => liveFlow(house, states), [house, states]);
  const [mode, setMode] = useState<"live" | "simulation">("live");
  const simulated = mode === "simulation" || !live;
  const [minute, setMinute] = useState(minuteNow);
  const [playing, setPlaying] = useState(false);
  const steps = useMemo(() => simulateDay(simulationSetup(house), new Date()), [house]);

  useEffect(() => {
    if (!playing || !simulated) return;
    const timer = window.setInterval(() => {
      setMinute((m) => (m + 15) % 1440);
    }, 450);
    return () => {
      window.clearInterval(timer);
    };
  }, [playing, simulated]);

  // The space beside the navigation decides how many columns fit.
  const holder = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1100);
  useEffect(() => {
    const element = holder.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setWidth(Math.floor(w));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  if (!plan) return null;
  const flow: PowerFlow = simulated ? (stepAt(steps, minute) ?? {}) : live;
  const perSource = sourceWatts(house, flow, states, simulated);
  const layout = lineLayout(plan, width);
  const power = (watts: number) => formatPower(language, watts);
  const solar = sourcesOf(house, "solar");
  const batteries = sourcesOf(house, "battery");

  const sourceTitle = (source: PowerSource) =>
    source.name ? localize(source.name, language) : t(`fuse.flow.source.${source.kind}`);
  const sourceDetail = (source: PowerSource) => {
    if (source.kind === "solar") {
      const peak = solarPeak(house, source);
      return peak ? t("fuse.flow.peak", { kwp: (peak / 1000).toLocaleString(language) }) : "";
    }
    if (source.kind === "battery") {
      const parts = [
        source.capacity
          ? t("fuse.flow.capacity", { kwh: (source.capacity / 1000).toLocaleString(language) })
          : "",
        flow.charge !== undefined
          ? t("fuse.flow.charged", { percent: Math.round(flow.charge) })
          : "",
      ];
      return parts.filter(Boolean).join(" · ");
    }
    return "";
  };
  const groupText = (node: LineNode | undefined) =>
    node?.circuits.map((c) => localize(c.name, language)).join(", ") ?? "";

  const boxText = (box: Box): { title: string; detail: string; colour: string } => {
    const part = box.part;
    if (part.type === "grid") {
      const meter = t("fuse.flow.gridDetail");
      return { title: t("fuse.flow.source.grid"), detail: meter, colour: "grid" };
    }
    if (part.type === "fed") {
      return {
        title: t("fuse.flow.fedFrom"),
        detail: part.module ? moduleLabel(house, part.module) : "",
        colour: "breaker",
      };
    }
    if (part.type === "source") {
      return {
        title: sourceTitle(part.source),
        detail: sourceDetail(part.source),
        colour: part.source.kind === "solar" ? "solar" : "battery",
      };
    }
    const m = part.module;
    const label = moduleLabel(house, m);
    const phaseText = (x: typeof m) => {
      const known = linePhasesOf(house, x);
      return known && known.phases.length < 3 ? known.phases.join("/") : "";
    };
    const name = m.name ? localize(m.name, language) : groupText(part.node);
    // The kind in full where it fits, else its short sign (FI, LS …).
    const long = [label, kindName(m.kind, t)].filter(Boolean).join(" · ");
    const short = [label, t(`fuse.short.${m.kind}` as MessageKey)].filter(Boolean).join(" · ");
    return {
      title: long.length <= 21 ? long : short,
      detail: [ratingText(m), phaseText(m), name].filter(Boolean).join(" · "),
      colour: kindGroup(m.kind) ?? "other",
    };
  };

  const wireLabel = (wire: Wire, watts: number): string | undefined => {
    if (isStill(watts)) return undefined;
    if (wire.key === "feed-bus" && wire.flow === "grid")
      return watts < 0
        ? t("fuse.flow.feedIn", { power: power(watts) })
        : t("fuse.flow.draw", { power: power(watts) });
    if (wire.flow.startsWith("source:")) {
      const id = wire.flow.slice("source:".length);
      const source = sourcesOf(house).find((s) => s.id === id);
      if (source?.kind === "battery")
        return watts < 0
          ? t("fuse.flow.charging", { power: power(watts) })
          : t("fuse.flow.discharging", { power: power(watts) });
      return power(watts);
    }
    return undefined;
  };

  const chips: { colour: FlowColour | "home"; text: string }[] = [];
  if (solar.length > 0 && flow.solar !== undefined)
    chips.push({ colour: "solar", text: t("fuse.flow.chip.solar", { power: power(flow.solar) }) });
  if (flow.home !== undefined)
    chips.push({ colour: "home", text: t("fuse.flow.chip.home", { power: power(flow.home) }) });
  if (batteries.length > 0 && flow.battery !== undefined) {
    const key = isStill(flow.battery)
      ? "fuse.flow.chip.batteryIdle"
      : flow.battery < 0
        ? "fuse.flow.chip.charging"
        : "fuse.flow.chip.discharging";
    chips.push({
      colour: "battery",
      text:
        t(key, { power: power(flow.battery) }) +
        (flow.charge !== undefined ? ` · ${String(Math.round(flow.charge))} %` : ""),
    });
  }
  if (flow.grid !== undefined)
    chips.push({
      colour: flow.grid < -STILL_WATTS ? "solar" : "grid",
      text:
        flow.grid < -STILL_WATTS
          ? t("fuse.flow.chip.feedIn", { power: power(flow.grid) })
          : t("fuse.flow.chip.draw", { power: power(flow.grid) }),
    });

  const words = (nodes: readonly LineNode[]) => (
    <ul>
      {nodes.map((n) => (
        <li key={n.module.id}>
          {moduleText(house, n.module, t, language)}
          {(n.circuits.length > 0 || n.children.length > 0) && (
            <ul>
              {n.circuits.map((c) => (
                <li key={c.id}>
                  {[localize(c.name, language), c.cable ? cableText(c.cable, language) : ""]
                    .filter(Boolean)
                    .join(", ")}
                </li>
              ))}
              {n.children.length > 0 && <li>{words(n.children)}</li>}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <section class="line-diagram" aria-labelledby="line-diagram-title">
      <div class="line-diagram__head">
        <div>
          <h2 id="line-diagram-title">{t("fuse.flow.title")}</h2>
          <p class="note">{t("fuse.flow.intro")}</p>
        </div>
        {live && (
          <div class="segmented line-diagram__mode" role="group" aria-label={t("fuse.flow.mode")}>
            <button
              type="button"
              aria-pressed={mode === "live"}
              onClick={() => {
                setMode("live");
                setPlaying(false);
              }}
            >
              {t("fuse.flow.live")}
            </button>
            <button
              type="button"
              aria-pressed={mode === "simulation"}
              onClick={() => {
                setMode("simulation");
              }}
            >
              {t("fuse.flow.simulation")}
            </button>
          </div>
        )}
      </div>

      <div class="line-diagram__bar">
        <ul class="line-diagram__chips" aria-live="polite">
          {chips.map((c) => (
            <li
              key={c.colour + c.text}
              class={`line-diagram__chip line-diagram__chip--${c.colour}`}
            >
              {c.text}
            </li>
          ))}
        </ul>
        {simulated && (
          <div class="line-diagram__time">
            <label class="line-diagram__clock">
              {t("fuse.flow.time")}
              <input
                type="range"
                min={0}
                max={1425}
                step={15}
                value={minute}
                aria-valuetext={clockText(minute)}
                onInput={(e) => {
                  setMinute(Number(e.currentTarget.value));
                }}
              />
              <output>{clockText(minute)}</output>
            </label>
            <button
              type="button"
              class="toggle"
              aria-pressed={playing}
              onClick={() => {
                setPlaying((p) => !p);
              }}
            >
              {playing ? t("fuse.flow.pause") : t("fuse.flow.play")}
            </button>
          </div>
        )}
      </div>
      <p class="form-hint line-diagram__source">
        {simulated
          ? measured && !live
            ? t("fuse.flow.simulatedNoValues")
            : t("fuse.flow.simulated")
          : t("fuse.flow.measured")}
      </p>

      <div class="line-diagram__canvas" ref={holder}>
        <svg
          class="line-diagram__svg"
          viewBox={`-6 -6 ${String(layout.width + 12)} ${String(layout.height + 12)}`}
          width={layout.width + 12}
          height={layout.height + 12}
          aria-hidden="true"
        >
          {layout.buses.map((bus) => (
            <line
              key={`bus-${String(bus.y)}`}
              class="line-diagram__bus"
              x1={bus.x1}
              x2={bus.x2}
              y1={bus.y}
              y2={bus.y}
            />
          ))}
          {layout.wires.map((wire) => {
            const f = wireFlow(wire.flow, flow, perSource, house);
            const still = isStill(f.watts);
            const d = wire.points
              .map(([x, y], i) => `${i ? "L" : "M"}${String(x)} ${String(y)}`)
              .join(" ");
            const arrow = still ? undefined : arrowOf(wire);
            const sign = f.watts < 0 ? -1 : 1;
            const label = wireLabel(wire, f.watts);
            const width = f.unmeasured ? 3 : strokeOf(f.watts);
            // A label at the right edge goes to the left of its line, so it is not cut off.
            const nearEnd = arrow !== undefined && arrow.x > layout.width - 140;
            return (
              <g
                key={wire.key}
                class={`line-diagram__wire line-diagram__wire--${still ? "idle" : f.colour}${f.watts < 0 ? " line-diagram__wire--back" : ""}`}
                style={`--flow-duration: ${String(f.unmeasured ? 1.6 : durationOf(f.watts))}s`}
              >
                <path class="line-diagram__base" d={d} />
                {!still && <path class="line-diagram__flow" d={d} stroke-width={width} />}
                {arrow && (
                  <path
                    class="line-diagram__arrow"
                    d="M -5 -4 L 3 0 L -5 4 z"
                    transform={`translate(${String(arrow.x)} ${String(arrow.y)}) rotate(${String((Math.atan2(arrow.dy * sign, arrow.dx * sign) * 180) / Math.PI)})`}
                  />
                )}
                {label && arrow && (
                  <text
                    class="line-diagram__label"
                    x={arrow.x + (Math.abs(arrow.dy) > 0.5 ? (nearEnd ? -10 : 10) : 0)}
                    y={arrow.y + (Math.abs(arrow.dy) > 0.5 ? 4 : -9)}
                    text-anchor={Math.abs(arrow.dy) > 0.5 ? (nearEnd ? "end" : "start") : "middle"}
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}
          {layout.boxes.map((box) => {
            const text = boxText(box);
            return (
              <g
                key={box.key}
                class="line-diagram__box"
                transform={`translate(${String(box.x)} ${String(box.y)})`}
              >
                <title>{[text.title, text.detail].filter(Boolean).join("\n")}</title>
                <rect width={BOX_W} height={BOX_H} rx={6} />
                <rect
                  class={`line-diagram__stripe line-diagram__stripe--${text.colour}`}
                  width={4}
                  height={BOX_H}
                  rx={2}
                />
                <text x={12} y={19} class="line-diagram__name">
                  {fit(text.title, 22)}
                </text>
                <text x={12} y={37} class="line-diagram__detail">
                  {fit(text.detail)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      {onHouse && <SourcesForm house={house} language={language} t={t} onHouse={onHouse} />}
      <div class="visually-hidden">
        <p>{t("fuse.docs.feed", { name: localize(board.name, language) })}</p>
        {words([
          ...plan.chain.map((module) => ({ module, children: [], circuits: [] })),
          ...plan.groups,
        ])}
      </div>
    </section>
  );
}
