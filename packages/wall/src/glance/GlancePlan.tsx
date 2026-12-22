import {
  localize,
  devicePosition,
  roomClimate,
  roomOutline,
  roomsOnFloor,
  HUMID,
  type DeviceStates,
  type House,
  type Point,
  type Rect,
  type Room,
} from "@domusvox/core";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { nameSpot } from "../components/room-shape.ts";
import type { Language, Translate } from "../i18n/index.ts";
import {
  airStreams,
  beside,
  openToOutside,
  roomLights,
  roomWarmth,
  spills,
  type Theme,
} from "./facts.ts";
import {
  at,
  betterTurned,
  curvePath,
  drawnFurniture,
  frameOf,
  furniturePaths,
  houseBounds,
  linePath,
  middleOf,
  outwards,
  roomMiddle,
  segmentsPath,
  wallLines,
  type Frame,
} from "./shapes.ts";

/** Room around the plan for the "open" tags, in metres. */
const PAD = 0.8;

const degrees = (language: Language, celsius: number, digits = 0) =>
  `${new Intl.NumberFormat(language, { maximumFractionDigits: digits }).format(celsius)}°`;

/** The size of an element in pixels, followed while it is on the page. */
function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      setSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);
  return { ref, size };
}

/** A line with its soft glow. */
function Glow({ d, name }: { readonly d: string; readonly name: string }) {
  return (
    <>
      <path class={`glance-halo ${name}`} d={d} />
      <path class={name} d={d} />
    </>
  );
}

const percent = (value: number, total: number) => `${String((value / total) * 100)}%`;

/** Where a point of the plan lies on the picture, for buttons and words over it. */
function spotStyle(p: Point, { box, place }: Frame) {
  const q = place(p);
  return { left: percent(q.x - box.x, box.width), top: percent(q.y - box.y, box.depth) };
}

function areaStyle(area: Rect, { box, place }: Frame) {
  const a = place({ x: area.x, y: area.y });
  const b = place({ x: area.x + area.width, y: area.y + area.depth });
  return {
    left: percent(Math.min(a.x, b.x) - box.x, box.width),
    top: percent(Math.min(a.y, b.y) - box.y, box.depth),
    width: percent(Math.abs(a.x - b.x), box.width),
    height: percent(Math.abs(a.y - b.y), box.depth),
  };
}

/** The lamp sign: a disc with rays when on, a grey ring when off, so colour is not needed. */
function Lamp({ p }: { readonly p: Point }) {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const ray = (r: number) => at({ x: p.x + r * Math.cos(a), y: p.y + r * Math.sin(a) });
    return `M${ray(0.27)}L${ray(0.4)}`;
  }).join("");
  return (
    <g class="glance-lamp">
      <circle cx={p.x} cy={p.y} r=".17" />
      <path d={rays} />
    </g>
  );
}

/** How strongly a room glows with warmth: nothing at 15 °C, fully at 24 °C. */
const warmthOf = (celsius: number | undefined) =>
  celsius === undefined ? 0 : Math.min(0.55, Math.max(0.05, ((celsius - 15) / 9) * 0.55));

export interface GlancePlanProps {
  readonly house: House;
  readonly floorId: string;
  readonly states: DeviceStates;
  readonly theme: Theme;
  readonly language: Language;
  readonly t: Translate;
  /** Devices that are switching now. */
  readonly pending: ReadonlyMap<string, unknown>;
  /** False for a tablet that may only look. */
  readonly maySwitch: boolean;
  /** Shows only this room, large, with a button for every lamp. */
  readonly only?: Room | undefined;
  readonly onRoomLights: (room: Room) => void;
  readonly onLamp: (deviceId: string) => void;
  readonly onOpenRoom: (room: Room) => void;
  readonly onHeating: (room: Room) => void;
  readonly onOpening: (openingId: string) => void;
}

/**
 * One floor from above as a few glowing lines (#850). Light is yellow and off
 * is grey, air is blue, warmth is orange; an open window is red in all three.
 * Every state is also there as a word or a shape, never as a colour alone.
 */
export function GlancePlan(props: GlancePlanProps) {
  const { house, floorId, states, theme, language, t, only, pending, maySwitch } = props;
  const { ref, size } = useSize();
  const bounds = useMemo(() => only?.area ?? houseBounds(house), [house, only]);
  // Decided by the screen, not by the space left: the plan must not turn when a list opens.
  const upright = window.innerHeight >= window.innerWidth;
  const turned = betterTurned(
    bounds,
    window.innerWidth * (upright ? 1 : 0.78),
    window.innerHeight * (upright ? 0.65 : 1),
  );
  const pad = only ? 0.4 : PAD;
  const frame = useMemo(() => frameOf(bounds, pad, turned), [bounds, pad, turned]);
  const { box, place } = frame;
  const lines = useMemo(() => wallLines(house, floorId), [house, floorId]);
  const rooms = useMemo(
    () => (only ? [only] : roomsOnFloor(house, floorId)),
    [house, floorId, only],
  );
  const furniture = useMemo(
    () =>
      new Map(
        rooms.map((r) => [
          r.id,
          drawnFurniture(house, r.id)
            .map((f) => furniturePaths(f, place))
            .join(""),
        ]),
      ),
    [house, rooms, place],
  );
  const scale = Math.min(size.width / box.width, size.height / box.depth);
  const open = openToOutside(house, states).filter(
    (o) => o.opening.floorId === floorId && (!only || o.opening.roomIds.includes(only.id)),
  );
  const openIds = new Set(open.map((o) => o.opening.id));
  const windows = (house.apartment.openings ?? []).filter(
    (o) =>
      o.floorId === floorId &&
      o.roomIds.length === 1 &&
      !openIds.has(o.id) &&
      (!only || o.roomIds.includes(only.id)),
  );
  const names = new Map(house.apartment.rooms.map((r) => [r.id, r]));

  return (
    <div class={`glance-stage glance-stage--${theme}`} ref={ref}>
      <div
        class={only ? "glance-plan glance-plan--room" : "glance-plan"}
        style={{
          width: `${String(Math.floor(box.width * scale))}px`,
          height: `${String(Math.floor(box.depth * scale))}px`,
        }}
      >
        <svg
          viewBox={[box.x, box.y, box.width, box.depth].join(" ")}
          aria-hidden="true"
          class="glance-lines"
        >
          {rooms.map((room, i) => {
            const outline = linePath(roomOutline(room), place, true);
            const middle = place(roomMiddle(room));
            const { lights, on } = roomLights(house, states, room.id);
            const lamps = lights.length > 0 ? lights.map((d) => devicePosition(house, d)) : [];
            const lamp = lamps.length === 1 && lamps[0] ? place(lamps[0]) : middle;
            const reach = Math.max(room.area.width, room.area.depth) * 0.75;
            const warmth = roomWarmth(house, states, room.id);
            return (
              <g key={room.id} class={`glance-room${on > 0 ? " glance-room--on" : ""}`}>
                <clipPath id={`glance-clip-${String(i)}`}>
                  <path d={outline} />
                </clipPath>
                {theme === "light" && (
                  <>
                    <radialGradient
                      id={`glance-pool-${String(i)}`}
                      gradientUnits="userSpaceOnUse"
                      cx={lamp.x}
                      cy={lamp.y}
                      r={reach}
                    >
                      <stop class="glance-pool-0" />
                      <stop offset=".5" class="glance-pool-1" />
                      <stop offset="1" class="glance-pool-2" />
                    </radialGradient>
                    <path
                      class="glance-pool"
                      d={outline}
                      style={{
                        fill: `url(#glance-pool-${String(i)})`,
                        // Two of five lamps glow less than all five.
                        opacity: on === 0 ? 0 : 0.45 + (0.55 * on) / lights.length,
                      }}
                    />
                  </>
                )}
                {theme === "warmth" && (
                  <path
                    class="glance-warm"
                    d={outline}
                    style={{ opacity: warmthOf(warmth.celsius) }}
                  />
                )}
                <Glow d={furniture.get(room.id) ?? ""} name="glance-stuff" />
                {theme === "light" && lights.length > 0 && !only && <Lamp p={lamp} />}
              </g>
            );
          })}
          {theme === "light" &&
            !only &&
            spills(house, states, floorId).map((s) => {
              const a = place(s.from);
              const b = place(s.end);
              const index = rooms.findIndex((r) => r.id === s.to.id);
              return (
                <g key={s.key} clip-path={`url(#glance-clip-${String(index)})`}>
                  <linearGradient
                    id={`glance-spill-${s.key}`}
                    gradientUnits="userSpaceOnUse"
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                  >
                    <stop class="glance-spill-0" />
                    <stop offset="1" class="glance-spill-1" />
                  </linearGradient>
                  <path
                    d={linePath(s.shape, place, true)}
                    style={{ fill: `url(#glance-spill-${s.key})`, stroke: "none" }}
                  />
                </g>
              );
            })}
          <Glow d={segmentsPath(lines.inner, place)} name="glance-inner" />
          <Glow d={segmentsPath(lines.outer, place)} name="glance-outer" />
          {windows.map((o) => {
            const room = names.get(o.roomIds[0] ?? "");
            const n = outwards(o, room);
            const off = (p: Point) => ({ x: p.x + n.x * 0.13, y: p.y + n.y * 0.13 });
            return o.kind === "window" ? (
              <g key={o.id}>
                <Glow d={linePath([o.start, o.end], place)} name="glance-outer" />
                <path class="glance-glass" d={linePath([off(o.start), off(o.end)], place)} />
              </g>
            ) : (
              <path key={o.id} class="glance-door" d={linePath([o.start, o.end], place)} />
            );
          })}
          {open.map(({ opening: o, tilted }) => {
            const n = outwards(o, names.get(o.roomIds[0] ?? ""));
            const length = Math.hypot(o.end.x - o.start.x, o.end.y - o.start.y) || 1;
            const along = { x: (o.end.x - o.start.x) / length, y: (o.end.y - o.start.y) / length };
            const from = (p: Point, a: number, b: number) => ({
              x: p.x + along.x * a - n.x * b,
              y: p.y + along.y * a - n.y * b,
            });
            const post = (p: Point) => linePath([from(p, 0, -0.2), from(p, 0, 0.2)], place);
            const half = length / 2;
            const sash = tilted
              ? // Tilted: the sash leans in, still along the wall.
                linePath([o.start, from(o.start, 0, 0.2), from(o.end, 0, 0.2), o.end], place)
              : linePath([o.start, from(o.start, half * 0.7, half * 0.85)], place) +
                linePath([o.end, from(o.end, -half * 0.7, half * 0.85)], place);
            return <Glow key={o.id} d={post(o.start) + post(o.end) + sash} name="glance-open" />;
          })}
          {theme === "air" &&
            open.flatMap(({ opening, tilted }) =>
              airStreams(house, states, opening).flatMap((way, w) =>
                (tilted ? [0] : [-0.3, 0, 0.3]).map((off, i) => (
                  <path
                    key={`${opening.id}-${String(w)}-${String(i)}`}
                    class="glance-stream"
                    style={{ animationDelay: `-${String(i * 0.9)}s` }}
                    d={curvePath(beside(way, off), place)}
                  />
                )),
              ),
            )}
        </svg>
        {rooms.map((room) => (
          <RoomCell
            key={room.id}
            room={room}
            frame={frame}
            {...props}
            aired={open.some((o) => o.opening.roomIds.includes(room.id))}
          />
        ))}
        {only &&
          roomLights(house, states, only.id).lights.map((d) => {
            const s = states.get(d.id);
            const on = s?.kind === "light" && s.on;
            const name = localize(d.name, language);
            return (
              <button
                key={d.id}
                type="button"
                class={`glance-bulb${on ? " glance-bulb--on" : ""}`}
                style={spotStyle(devicePosition(house, d), frame)}
                aria-pressed={on}
                disabled={!maySwitch || pending.has(d.id)}
                onClick={() => {
                  props.onLamp(d.id);
                }}
              >
                <span class="glance-bulb__dot" aria-hidden="true" />
                <span class="glance-bulb__name">
                  {name}
                  <small>{t(on ? "device.on" : "device.off")}</small>
                </span>
              </button>
            );
          })}
        {open.map(({ opening: o, tilted }) => {
          const room = names.get(o.roomIds[0] ?? "");
          const n = outwards(o, room);
          const m = middleOf(o);
          return (
            <button
              key={o.id}
              type="button"
              class="glance-tag"
              style={spotStyle({ x: m.x + n.x * 0.45, y: m.y + n.y * 0.45 }, frame)}
              onClick={() => {
                props.onOpening(o.id);
              }}
            >
              <span class="visually-hidden">
                {t(o.kind === "window" ? "air.window" : "air.door")},{" "}
                {room ? localize(room.name, language) : ""}:{" "}
              </span>
              <span class="glance-tag__word">{t(tilted ? "glance.tilted" : "glance.open")}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The words of one room, and what a tap does in the theme shown. */
function RoomCell({
  room,
  frame,
  aired,
  house,
  states,
  theme,
  language,
  t,
  only,
  pending,
  maySwitch,
  onRoomLights,
  onOpenRoom,
  onHeating,
}: GlancePlanProps & {
  readonly room: Room;
  readonly frame: Frame;
  /** A window of the room is open. */
  readonly aired: boolean;
}) {
  const name = localize(room.name, language);
  const { lights, on } = roomLights(house, states, room.id);
  const climate = roomClimate(house, states, room.id);
  const warmth = roomWarmth(house, states, room.id);
  const switching = lights.some((d) => pending.has(d.id));
  let words = "";
  if (theme === "light" && lights.length > 0) {
    const silent = lights.every((d) => states.get(d.id)?.kind !== "light");
    words = switching
      ? t("device.switching")
      : silent
        ? t("device.unavailable")
        : lights.length > 1 && on > 0
          ? t("glance.lightsOn", { on, all: lights.length })
          : t(on > 0 ? "glance.lightOn" : "glance.lightOff");
  } else if (theme === "air") {
    words =
      climate.humidity !== undefined
        ? t(climate.humidity >= HUMID ? "glance.damp" : "glance.airGood", {
            humidity: climate.humidity,
          })
        : aired
          ? t("glance.freshAir")
          : "";
  } else if (theme === "warmth" && warmth.celsius !== undefined) {
    words = t("glance.now", { temperature: degrees(language, warmth.celsius, 1) });
  }
  const damp = theme === "air" && (climate.humidity ?? 0) >= HUMID;
  const spot = nameSpot(room);
  const label: ComponentChildren = (
    <span class="glance-cell__words" style={spot && !only ? { left: spot.x, top: spot.y } : {}}>
      <b>{name}</b>
      {words && <span class="glance-cell__state">{words}</span>}
    </span>
  );
  const tap = theme === "light" && lights.length > 0 && maySwitch && !only;
  return (
    <div
      class={`glance-cell${theme === "light" && on > 0 ? " glance-cell--on" : ""}${damp ? " glance-cell--damp" : ""}`}
      style={areaStyle(room.area, frame)}
    >
      {tap ? (
        <button
          type="button"
          class="glance-cell__touch"
          aria-pressed={on > 0}
          disabled={switching}
          onClick={() => {
            onRoomLights(room);
          }}
        >
          {label}
        </button>
      ) : (
        <div class="glance-cell__touch">{label}</div>
      )}
      {tap && lights.length > 1 && (
        <button
          type="button"
          class="glance-cell__more"
          onClick={() => {
            onOpenRoom(room);
          }}
        >
          <span class="visually-hidden">{name}: </span>
          {t("glance.lamps", { count: lights.length })}
        </button>
      )}
      {theme === "warmth" && warmth.target !== undefined && !only && (
        <button
          type="button"
          class="glance-cell__degrees"
          disabled={!maySwitch || warmth.thermostats.some((d) => pending.has(d.id))}
          aria-label={t(warmth.heating ? "glance.setHeats" : "glance.setTo", {
            room: name,
            temperature: degrees(language, warmth.target, 1),
          })}
          onClick={() => {
            onHeating(room);
          }}
        >
          {warmth.heating && (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.5 1 2 1.7 2.2C10.5 8 11 5 12 3z" />
            </svg>
          )}
          {degrees(language, warmth.target, 1)}
        </button>
      )}
    </div>
  );
}
