import {
  localize,
  openingSwing,
  roomMeasures,
  roomOutline,
  roomSides,
  sameMeasure,
  type House,
  type MeasureValue,
  type Opening,
  type Point,
  type RoomMeasure,
} from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { connectLaser, laserAvailable, type Laser } from "../laser/bosch.ts";

/** The compass word for a side facing `out`, or undefined for a slanted one. */
function compass(out: Point): MessageKey | undefined {
  if (out.y < -0.94) return "walk.north";
  if (out.x > 0.94) return "walk.east";
  if (out.y > 0.94) return "walk.south";
  if (out.x < -0.94) return "walk.west";
  return undefined;
}

/** Names for a room's walls and openings, as the person sees them. */
function namer(house: House, roomId: string, t: Translate) {
  const sides = roomSides(house, roomId);
  const wall = (index: number) => {
    const side = sides[index];
    const word = side && compass(side.out);
    const same = word ? sides.filter((s) => compass(s.out) === word) : [];
    // Two north walls (an L-shaped room): numbered.
    return word && same.length === 1
      ? t("walk.wallTo", { dir: t(word) })
      : t("walk.wallNumber", { n: index + 1 });
  };
  const counts = { door: 0, window: 0, opening: 0 };
  const names = new Map<string, string>();
  for (const side of sides) {
    for (const { opening } of side.openings) {
      if (names.has(opening.id)) continue;
      counts[opening.kind]++;
      const key: MessageKey =
        opening.kind === "door"
          ? "walk.doorN"
          : opening.kind === "window"
            ? "walk.windowN"
            : "walk.passageN";
      names.set(opening.id, t(key, { n: counts[opening.kind] }));
    }
  }
  const opening = (id: string) => names.get(id) ?? id;
  const label = (m: RoomMeasure): string => {
    switch (m.kind) {
      case "side":
        return t("walk.mSide", { wall: wall(m.side) });
      case "gap": {
        const list = sides[m.side]?.openings ?? [];
        const i = m.before ? list.findIndex((o) => o.opening.id === m.before) : list.length;
        const from = i > 0 ? opening(list[i - 1]?.opening.id ?? "") : t("walk.corner");
        const to = m.before ? opening(m.before) : t("walk.corner");
        return t("walk.mGap", { wall: wall(m.side), from, to });
      }
      case "width":
        return t("walk.mWidth", { opening: opening(m.opening) });
      case "height":
        return t("walk.mHeight", { opening: opening(m.opening) });
      case "sill":
        return t("walk.mSill", { opening: opening(m.opening) });
      case "roomHeight":
        return t("walk.mRoomHeight");
    }
  };
  return { label };
}

const parse = (value: string) => Number(value.replace(",", ".").trim());

export interface MeasureRoomProps {
  readonly house: House;
  readonly roomId: string;
  readonly selected: RoomMeasure | undefined;
  readonly t: Translate;
  readonly language: Language;
  readonly onSelect: (measure: RoomMeasure | undefined) => void;
  /** A new value for the selected measure; false if it did not fit. */
  readonly onSet: (measure: RoomMeasure, value: number) => boolean;
}

/**
 * Measuring one room (#270): a sketch of the room with its doors and windows,
 * every measure a button on it and in a list below; the one chosen opens a
 * field for the number, which a laser meter can fill.
 */
export function MeasureRoom({
  house,
  roomId,
  selected,
  t,
  language,
  onSelect,
  onSet,
}: MeasureRoomProps) {
  const measures = roomMeasures(house, roomId);
  const { label } = namer(house, roomId, t);
  const number = new Intl.NumberFormat(language, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  });
  const metres = (n: number) => t("walk.metresValue", { value: number.format(n) });
  const current = selected && measures.find((m) => sameMeasure(m.measure, selected));
  // What is typed, for the measure it was typed for; another measure starts from its value.
  const key = `${roomId}:${selected ? JSON.stringify(selected) : ""}`;
  const [typed, setTyped] = useState<{ key: string; text: string; problem: string }>({
    key: "",
    text: "",
    problem: "",
  });
  const draft = typed.key === key ? typed.text : current ? number.format(current.value) : "";
  const problem = typed.key === key ? typed.problem : "";
  const setDraft = (text: string, forKey = key) => {
    setTyped({ key: forKey, text, problem: "" });
  };
  const setProblem = (message: string) => {
    setTyped({ key, text: draft, problem: message });
  };
  const [laser, setLaser] = useState<Laser | undefined>(undefined);
  const [laserNote, setLaserNote] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // The laser's handler reads the measure open now, not the one open when it connected.
  const open = useRef({ current, key });
  open.current = { current, key };

  // The field gets the focus when a measure opens.
  useEffect(() => {
    if (selected) input.current?.focus();
  }, [key]);

  useEffect(() => () => laser?.disconnect(), [laser]);

  const connect = async () => {
    setLaserNote(t("walk.laserConnecting"));
    try {
      const connected = await connectLaser({
        onValue: (value) => {
          if (value === "error") {
            setLaserNote(t("walk.laserError"));
            return;
          }
          if (!open.current.current) {
            setLaserNote(t("walk.laserPickFirst", { value: metres(value) }));
            return;
          }
          setDraft(number.format(value), open.current.key);
          setLaserNote(t("walk.laserGot", { value: metres(value) }));
        },
        onGone: () => {
          setLaser(undefined);
          setLaserNote(t("walk.laserGone"));
        },
      });
      setLaser(connected);
      setLaserNote(t("walk.laserReady", { name: connected.name }));
    } catch {
      setLaserNote(t("walk.laserFailed"));
    }
  };

  const take = () => {
    if (!current) return;
    const value = parse(draft);
    if (!Number.isFinite(value) || value < 0 || value > 50) {
      setProblem(t("walk.measureProblem"));
      return;
    }
    if (!onSet(current.measure, value)) setProblem(t("walk.measureRefused"));
  };

  const walls = measures.filter((m) => m.line);
  const heights = measures.filter((m) => !m.line);

  return (
    <div class="measure">
      <Sketch
        house={house}
        roomId={roomId}
        measures={measures}
        selected={current?.measure}
        label={label}
        metres={metres}
        onSelect={onSelect}
        t={t}
        language={language}
      />

      {current && (
        <form
          class="measure__edit"
          onSubmit={(event) => {
            event.preventDefault();
            take();
          }}
        >
          <label class="walk__field">
            {label(current.measure)}
            <input
              ref={input}
              inputMode="decimal"
              autoComplete="off"
              value={draft}
              aria-invalid={problem !== ""}
              aria-describedby="measure-problem measure-laser"
              onInput={(event) => {
                setDraft(event.currentTarget.value);
              }}
            />
          </label>
          <div class="walk__more">
            <button type="submit" class="primary">
              {t("walk.takeMeasure")}
            </button>
            {laser && (
              <button
                type="button"
                onClick={() => {
                  void laser.measure();
                }}
              >
                {t("walk.laserMeasure")}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onSelect(undefined);
              }}
            >
              {t("walk.closeMeasure")}
            </button>
          </div>
          {problem && (
            <p id="measure-problem" class="walk__problem" role="alert">
              {problem}
            </p>
          )}
        </form>
      )}

      <div class="measure__laser">
        {laserAvailable() ? (
          !laser && (
            <button
              type="button"
              class="measure__connect"
              onClick={() => {
                void connect();
              }}
            >
              {/* The laserlog mark: the same laser connection as in laserlog (#291). */}
              <img src="./laserlog-mark.svg" alt="" width={20} height={20} />
              {t("walk.laserConnect")}
            </button>
          )
        ) : (
          <p class="walk__hint">{t("walk.laserNone")}</p>
        )}
        <p id="measure-laser" class="walk__hint" role="status">
          {laserNote}
        </p>
      </div>

      <h3 class="measure__heading">{t("walk.wallsHeading")}</h3>
      <MeasureList
        items={walls}
        selected={current?.measure}
        label={label}
        metres={metres}
        onSelect={onSelect}
      />
      {heights.length > 0 && (
        <>
          <h3 class="measure__heading">{t("walk.heightsHeading")}</h3>
          <MeasureList
            items={heights}
            selected={current?.measure}
            label={label}
            metres={metres}
            onSelect={onSelect}
          />
        </>
      )}
    </div>
  );
}

function MeasureList({
  items,
  selected,
  label,
  metres,
  onSelect,
}: {
  items: readonly MeasureValue[];
  selected: RoomMeasure | undefined;
  label: (m: RoomMeasure) => string;
  metres: (n: number) => string;
  onSelect: (m: RoomMeasure) => void;
}) {
  return (
    <ul class="measure__list">
      {items.map((m) => (
        <li key={JSON.stringify(m.measure)}>
          <button
            type="button"
            aria-pressed={selected ? sameMeasure(selected, m.measure) : false}
            onClick={() => {
              onSelect(m.measure);
            }}
          >
            <span>{label(m.measure)}</span>
            <span class="measure__value">{metres(m.value)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The room alone, north up, its walls as thick as they are, the measures as chips on it. */
function Sketch({
  house,
  roomId,
  measures,
  selected,
  label,
  metres,
  onSelect,
  t,
  language,
}: {
  house: House;
  roomId: string;
  measures: readonly MeasureValue[];
  selected: RoomMeasure | undefined;
  label: (m: RoomMeasure) => string;
  metres: (n: number) => string;
  onSelect: (m: RoomMeasure) => void;
  t: Translate;
  language: Language;
}) {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  if (!room) return null;
  const sides = roomSides(house, roomId);
  const outline = roomOutline(room);
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1);
  const margin = size * 0.12;
  const x = Math.min(...xs) - margin;
  const y = Math.min(...ys) - margin;
  const width = Math.max(...xs) + margin - x;
  const depth = Math.max(...ys) + margin - y;
  const font = size / 26;
  const walls = new Map(sides.flatMap((s) => s.walls.map((w) => [w.id, w])));
  const openings: Opening[] = [
    ...new Map(sides.flatMap((s) => s.openings.map((o) => [o.opening.id, o.opening]))).values(),
  ];
  return (
    <svg
      class="measure__sketch"
      viewBox={`${x} ${y} ${width} ${depth}`}
      role="group"
      aria-label={t("walk.sketch", { room: localize(room.name, language) })}
    >
      <polygon class="measure__room" points={outline.map((p) => `${p.x},${p.y}`).join(" ")} />
      {[...walls.values()].map((w) => (
        <line
          key={w.id}
          class="measure__wall"
          x1={w.start.x}
          y1={w.start.y}
          x2={w.end.x}
          y2={w.end.y}
          stroke-width={w.thickness ?? 0.12}
        />
      ))}
      {openings.map((o) => {
        const wall = o.wallId ? walls.get(o.wallId) : undefined;
        const swing = openingSwing(o);
        return (
          <g key={o.id} class={`measure__opening measure__opening--${o.kind}`}>
            <line
              x1={o.start.x}
              y1={o.start.y}
              x2={o.end.x}
              y2={o.end.y}
              stroke-width={(wall?.thickness ?? 0.12) * 0.9}
            />
            {o.kind === "window" && (
              <line
                class="measure__glass"
                x1={o.start.x}
                y1={o.start.y}
                x2={o.end.x}
                y2={o.end.y}
              />
            )}
            {swing && (
              <path
                class="measure__swing"
                d={`M ${swing.hinge.x} ${swing.hinge.y} L ${swing.open.x} ${swing.open.y} A ${Math.hypot(swing.open.x - swing.hinge.x, swing.open.y - swing.hinge.y)} ${Math.hypot(swing.open.x - swing.hinge.x, swing.open.y - swing.hinge.y)} 0 0 ${(swing.open.x - swing.hinge.x) * (swing.closed.y - swing.hinge.y) - (swing.open.y - swing.hinge.y) * (swing.closed.x - swing.hinge.x) > 0 ? 1 : 0} ${swing.closed.x} ${swing.closed.y}`}
              />
            )}
          </g>
        );
      })}
      {measures.map((m) => {
        if (!m.line) return null;
        const { a, b, out } = m.line;
        const text = metres(m.value);
        const chipWidth = font * (text.length * 0.6 + 1);
        const chipHeight = font * 1.7;
        // The steps along a side close to the wall, its whole length further in if it has steps.
        const stepped = measures.some(
          (n) =>
            n.measure.kind === "gap" && "side" in m.measure && n.measure.side === m.measure.side,
        );
        const row = m.measure.kind === "side" && stepped ? 1 : 0;
        const inward = 0.12 + font * 0.3 + chipHeight / 2 + row * (chipHeight + font * 0.3);
        const shift = (p: Point) => ({ x: p.x - out.x * inward, y: p.y - out.y * inward });
        const p = shift(a);
        const q = shift(b);
        const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        // The chip runs along its wall, its text upright.
        let angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
        if (angle >= 90) angle -= 180;
        if (angle < -90) angle += 180;
        const active = selected ? sameMeasure(selected, m.measure) : false;
        const pick = () => {
          onSelect(m.measure);
        };
        const tick = font * 0.5;
        return (
          <g
            key={JSON.stringify(m.measure)}
            class={`measure__chip${active ? " measure__chip--active" : ""}`}
            role="button"
            tabIndex={0}
            aria-label={`${label(m.measure)}: ${text}`}
            aria-pressed={active}
            onClick={pick}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                pick();
              }
            }}
          >
            {active && (
              <g class="measure__dimension">
                <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
                {[p, q].map((e, i) => (
                  <line
                    key={i}
                    x1={e.x + out.x * tick}
                    y1={e.y + out.y * tick}
                    x2={e.x - out.x * tick}
                    y2={e.y - out.y * tick}
                  />
                ))}
              </g>
            )}
            <g transform={`rotate(${String(angle)} ${String(mid.x)} ${String(mid.y)})`}>
              <rect
                x={mid.x - chipWidth / 2}
                y={mid.y - chipHeight / 2}
                width={chipWidth}
                height={chipHeight}
                rx={chipHeight / 2}
              />
              <text x={mid.x} y={mid.y} font-size={font}>
                {text}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
