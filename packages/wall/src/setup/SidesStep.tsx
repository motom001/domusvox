import {
  floorName,
  localize,
  spreadOpenings,
  type FacadeOpening,
  type FacadeOpeningKind,
  type FloorKind,
  type RoofShape,
  type Point,
  type SiteFacade,
} from "@domusvox/core";
import { useRef, useState } from "preact/hooks";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { PhotoSuggest } from "./PhotoSuggest.tsx";
import { SideMap } from "./SideMap.tsx";
import type { SetupState } from "./state.ts";

/** Height of one floor in the front view, in metres. */
const FLOOR = 3;
/** One press of a move button, in metres. */
const NUDGE = 0.25;
/** One press of "Wider" or "Narrower", in metres. */
const RESIZE = 0.1;
const MIN_WIDTH = 0.4;
const KINDS: readonly FacadeOpeningKind[] = ["window", "door", "balcony"];
const KIND_LABEL: Record<FacadeOpeningKind, MessageKey> = {
  window: "setup.kindWindow",
  door: "setup.kindDoor",
  balcony: "setup.kindBalcony",
};
const COUNT_LABEL: Record<FacadeOpeningKind, MessageKey> = {
  window: "setup.countWindows",
  door: "setup.countDoors",
  balcony: "setup.countBalconies",
};

/** The sides worth asking about: not shared with a neighbour, at least 2 m long. */
export function askedSides(facades: readonly SiteFacade[]): SiteFacade[] {
  return facades.filter((f) => f.kind !== "shared" && f.length >= 2);
}

/** Puts the openings of the state onto the sides of the house. */
export function withOpenings(
  facades: readonly SiteFacade[],
  openings: SetupState["openings"],
): SiteFacade[] {
  return facades.map((f) => {
    const list = openings?.[String(f.index)];
    return list && list.length > 0 ? { ...f, openings: list } : f;
  });
}

/** How many of the top floors sit under the roof. */
function roofLevels(kinds: readonly FloorKind[]): number {
  let n = 0;
  for (let i = kinds.length - 1; i >= 0 && kinds[i] !== "full"; i--) n++;
  return n;
}

/**
 * The roof as seen from the front of a side (y down; the wall starts at
 * `base`). End sides show the gable or hip; the other sides show the roof
 * slope. Undefined for a flat roof.
 */
export function roofOutline(
  shape: RoofShape,
  end: boolean,
  length: number,
  base: number,
  inRoof: number,
): string | undefined {
  if (shape === "flat") return undefined;
  const top = inRoof > 0 ? -0.6 : -1.5;
  const at = (f: number, y: number) => `${(length * f).toFixed(2)},${y.toFixed(2)}`;
  const mid = top + (base - top) * 0.45;
  const eaves = [
    `-0.3,${base.toFixed(2)}`,
    at(0, top),
    at(1, top),
    `${(length + 0.3).toFixed(2)},${base.toFixed(2)}`,
  ];
  let points: string[];
  switch (shape) {
    case "gabled":
      points = end ? [at(0, base), at(0.5, top), at(1, base)] : eaves;
      break;
    case "half-hipped":
      points = end
        ? [
            at(0, base),
            at(0.4, top + (base - top) * 0.2),
            at(0.5, top),
            at(0.6, top + (base - top) * 0.2),
            at(1, base),
          ]
        : [at(0, base), at(0.1, top), at(0.9, top), at(1, base)];
      break;
    case "hipped":
      points = end
        ? [at(0, base), at(0.5, top), at(1, base)]
        : [at(0, base), at(0.25, top), at(0.75, top), at(1, base)];
      break;
    case "pyramidal":
      points = [at(0, base), at(0.5, top), at(1, base)];
      break;
    case "skillion":
      points = end ? [at(0, base), at(0, top), at(1, base)] : eaves;
      break;
    case "mansard":
      points = end
        ? [at(0, base), at(0.1, mid), at(0.5, top), at(0.9, mid), at(1, base)]
        : [at(0, base), at(0.05, mid), at(0.08, top), at(0.92, top), at(0.95, mid), at(1, base)];
      break;
  }
  return points.join(" ");
}

/** Where an opening sits in the front view (y down, top floor first). */
function box(o: FacadeOpening, levels: number) {
  const floorTop = (levels - 1 - o.level) * FLOOR;
  const [bottom, height] =
    o.kind === "door" ? [0, 2.1] : o.kind === "balcony" ? [0, 1.1] : [0.9, 1.3];
  return {
    x: o.position - o.width / 2,
    y: floorTop + FLOOR - bottom - height,
    width: o.width,
    height,
  };
}

/**
 * Windows and doors on each side of the house (#67): tap them into a simple
 * front view, or type how many there are per floor. Runs locally, no AI.
 */
export function SidesStep({
  t,
  language,
  facades,
  roof,
  ends = [],
  kinds = [],
  outline,
  plot = [],
  levels,
  state,
  onChange,
}: {
  t: Translate;
  language: Language;
  facades: readonly SiteFacade[];
  /** The roof shape; the front view draws it on top of the wall. */
  roof: RoofShape;
  /** The end sides of the roof (gables, or the short sides of a hipped roof), by facade index. */
  ends?: readonly number[];
  /** What each floor above ground is, from the ground floor up. */
  kinds?: readonly FloorKind[];
  /** The house outline in metres, for the small map that shows which side is meant. */
  outline: readonly Point[];
  plot?: readonly (readonly Point[])[];
  levels: number;
  state: SetupState;
  onChange: (change: Partial<SetupState>) => void;
}) {
  const sides = askedSides(facades);
  // Earlier versions of each side, so every change can be undone instead of asked about.
  const [history, setHistory] = useState<{ key: string; openings: readonly FacadeOpening[] }[]>([]);
  /** The opening chosen for moving, resizing or deleting, by side and position in the list. */
  const [selected, setSelected] = useState<{ key: string; index: number }>();
  /** A finger or mouse moving the chosen opening; the version before it goes to the history once. */
  const drag = useRef<
    { index: number; offset: number; before: readonly FacadeOpening[] } | undefined
  >(undefined);
  const position = Math.min(state.sideIndex ?? 0, Math.max(sides.length - 1, 0));
  const side = sides[position];
  if (!side) return <p>{t("setup.noSides")}</p>;

  const key = String(side.index);
  const openings = state.openings?.[key] ?? [];
  const kind: FacadeOpeningKind = state.drawKind ?? "window";
  const height = levels * FLOOR;
  const direction = t(`compass.${side.facing}` as MessageKey);
  const metres = (n: number) => n.toLocaleString(language, { maximumFractionDigits: 1 });

  /** Changes the openings of this side; `remember` keeps the old ones for "Undo". */
  const setOpenings = (
    next: readonly FacadeOpening[],
    { remember = true, keepChoice = false } = {},
  ) => {
    // Other changes reorder the list, so the chosen opening would be another one.
    if (!keepChoice) setSelected(undefined);
    if (remember) setHistory((list) => [...list.slice(-49), { key, openings }]);
    onChange({ openings: { ...(state.openings ?? {}), [key]: next } });
  };
  const undo = () => {
    const last = [...history].reverse().find((h) => h.key === key);
    if (!last) return;
    setHistory((list) => list.filter((h) => h !== last));
    setSelected(undefined);
    onChange({ openings: { ...(state.openings ?? {}), [key]: last.openings } });
  };
  const canUndo = history.some((h) => h.key === key);
  const chosenIndex = selected?.key === key ? selected.index : undefined;
  const chosen = chosenIndex === undefined ? undefined : openings[chosenIndex];
  /** Keeps an opening inside the side. */
  const fit = (o: FacadeOpening): FacadeOpening => {
    const width = Math.min(Math.max(MIN_WIDTH, Math.round(o.width * 100) / 100), side.length);
    const middle = Math.round(o.position * 100) / 100;
    return {
      ...o,
      width,
      level: Math.min(levels - 1, Math.max(0, o.level)),
      position: Math.min(side.length - width / 2, Math.max(width / 2, middle)),
    };
  };
  const changeChosen = (change: (o: FacadeOpening) => FacadeOpening) => {
    if (chosenIndex === undefined || !chosen) return;
    setOpenings(
      openings.map((o, i) => (i === chosenIndex ? fit(change(o)) : o)),
      { keepChoice: true },
    );
  };
  const count = (k: FacadeOpeningKind, level: number) =>
    openings.filter((o) => o.kind === k && o.level === level).length;
  const setCount = (k: FacadeOpeningKind, level: number, n: number) => {
    setOpenings([
      ...openings.filter((o) => !(o.kind === k && o.level === level)),
      ...spreadOpenings(side.length, n, k, level),
    ]);
  };

  /** Where a pointer event is on the front view, in metres. */
  const at = (event: PointerEvent) => {
    const svg = event.currentTarget as SVGSVGElement;
    const matrix = svg.getScreenCTM();
    if (!matrix) return undefined;
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  };
  const levelAt = (y: number) =>
    Math.min(levels - 1, Math.max(0, levels - 1 - Math.floor(y / FLOOR)));

  /**
   * A tap on an opening chooses it (to move, resize or delete it); dragging
   * moves it. A tap on the empty wall adds an opening there and chooses it.
   */
  const pointerDown = (event: PointerEvent) => {
    const point = at(event);
    if (!point || point.x < 0 || point.x > side.length || point.y < 0 || point.y > height) return;
    const hit = openings.findIndex((o) => {
      const b = box(o, levels);
      return (
        point.x >= b.x && point.x <= b.x + b.width && point.y >= b.y && point.y <= b.y + b.height
      );
    });
    const target = event.currentTarget as SVGSVGElement;
    target.setPointerCapture(event.pointerId);
    const found = openings[hit];
    if (found) {
      setSelected({ key, index: hit });
      drag.current = { index: hit, offset: point.x - found.position, before: openings };
      return;
    }
    const level = levelAt(point.y);
    const width = Math.min(spreadOpenings(side.length, 1, kind, level)[0]?.width ?? 1, side.length);
    const added = fit({ kind, level, position: Math.round(point.x * 2) / 2, width });
    setOpenings([...openings, added]);
    setSelected({ key, index: openings.length });
  };
  const pointerMove = (event: PointerEvent) => {
    const moving = drag.current;
    if (!moving) return;
    const point = at(event);
    const o = openings[moving.index];
    if (!point || !o) return;
    const next = fit({ ...o, position: point.x - moving.offset, level: levelAt(point.y) });
    if (next.position === o.position && next.level === o.level) return;
    setOpenings(
      openings.map((x, i) => (i === moving.index ? next : x)),
      { remember: false, keepChoice: true },
    );
  };
  const pointerUp = () => {
    const moving = drag.current;
    drag.current = undefined;
    if (moving && moving.before !== openings) {
      setHistory((list) => [...list.slice(-49), { key, openings: moving.before }]);
    }
  };

  const floors = Array.from({ length: levels }, (_, i) => levels - 1 - i);
  // Floors under the roof sit inside its outline; the wall ends below them.
  const inRoof = roof === "flat" ? 0 : roofLevels(kinds);
  const wallTop = inRoof * FLOOR;
  const roofPoints = roofOutline(roof, ends.includes(side.index), side.length, wallTop, inRoof);
  const windows = openings.filter((o) => o.kind === "window").length;
  const doors = openings.filter((o) => o.kind === "door").length;
  const balconies = openings.filter((o) => o.kind === "balcony").length;

  return (
    <section class="setup__side" aria-labelledby="setup-side-heading">
      <h3 id="setup-side-heading">
        {t("setup.sideOf", { n: position + 1, total: sides.length })}{" "}
        {t("setup.side", { direction, length: metres(side.length) })}
        {side.kind === "street" && ` · ${t("setup.sideStreet")}`}
      </h3>
      <div class="setup__where">
        <SideMap
          outline={outline}
          plot={plot}
          side={side}
          label={t("setup.sideMapLabel", { direction })}
          north={t("setup.northShort")}
        />
        <p>{t("setup.sideStand", { direction })}</p>
      </div>
      <p class="setup__hint">{t("setup.sidesHint")}</p>

      <div class="segmented" role="group" aria-label={t("setup.drawKind")}>
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => {
              onChange({ drawKind: k });
            }}
          >
            {t(KIND_LABEL[k])}
          </button>
        ))}
      </div>

      {/* The number fields below do the same by keyboard and screen reader. */}
      <svg
        class="setup__front"
        viewBox={`-0.8 -2 ${String(side.length + 1.6)} ${String(height + 2.5)}`}
        role="img"
        aria-label={t("setup.frontLabel", { direction })}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={pointerUp}
      >
        {roofPoints && <polygon class="setup__front-roof" points={roofPoints} />}
        <rect
          class="setup__front-wall"
          x={0}
          y={wallTop}
          width={side.length}
          height={height - wallTop}
        />
        {floors
          .slice(1)
          .map((_, i) =>
            (i + 1) * FLOOR > wallTop ? (
              <line
                key={i}
                class="setup__front-floor"
                x1={0}
                x2={side.length}
                y1={(i + 1) * FLOOR}
                y2={(i + 1) * FLOOR}
              />
            ) : null,
          )}
        {openings.map((o, i) => {
          const b = box(o, levels);
          return (
            <rect
              key={i}
              class={`setup__front-${o.kind}${i === chosenIndex ? " is-chosen" : ""}`}
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
            />
          );
        })}
      </svg>
      <p role="status">
        {t("setup.sideCounts", { windows, doors, balconies })}
        {chosen &&
          ` ${t("setup.openingChosen", {
            kind: t(KIND_LABEL[chosen.kind]),
            floor: localize(floorName(chosen.level), language),
            from: metres(chosen.position - chosen.width / 2),
            width: metres(chosen.width),
          })}`}
      </p>

      {/* Everything a finger does on the drawing, also as buttons for keyboard and screen reader. */}
      <div class="setup__edit" role="group" aria-label={t("setup.openingEdit")}>
        <button
          type="button"
          class="toggle"
          disabled={!chosen}
          onClick={() => {
            changeChosen((o) => ({ ...o, position: o.position - NUDGE }));
          }}
        >
          {t("setup.moveLeft")}
        </button>
        <button
          type="button"
          class="toggle"
          disabled={!chosen}
          onClick={() => {
            changeChosen((o) => ({ ...o, position: o.position + NUDGE }));
          }}
        >
          {t("setup.moveRight")}
        </button>
        {levels > 1 && (
          <>
            <button
              type="button"
              class="toggle"
              disabled={!chosen || chosen.level >= levels - 1}
              onClick={() => {
                changeChosen((o) => ({ ...o, level: o.level + 1 }));
              }}
            >
              {t("setup.moveUp")}
            </button>
            <button
              type="button"
              class="toggle"
              disabled={!chosen || chosen.level <= 0}
              onClick={() => {
                changeChosen((o) => ({ ...o, level: o.level - 1 }));
              }}
            >
              {t("setup.moveDown")}
            </button>
          </>
        )}
        <button
          type="button"
          class="toggle"
          disabled={!chosen || chosen.width <= MIN_WIDTH}
          onClick={() => {
            changeChosen((o) => ({ ...o, width: o.width - RESIZE }));
          }}
        >
          {t("setup.narrower")}
        </button>
        <button
          type="button"
          class="toggle"
          disabled={!chosen || chosen.width >= side.length}
          onClick={() => {
            changeChosen((o) => ({ ...o, width: o.width + RESIZE }));
          }}
        >
          {t("setup.wider")}
        </button>
        <button
          type="button"
          class="toggle"
          disabled={!chosen}
          onClick={() => {
            if (chosenIndex === undefined) return;
            setOpenings(openings.filter((_, i) => i !== chosenIndex));
          }}
        >
          {t("setup.openingDelete")}
        </button>
        <button
          type="button"
          class="toggle"
          disabled={openings.length === 0}
          onClick={() => {
            const next = chosenIndex === undefined ? 0 : (chosenIndex + 1) % openings.length;
            setSelected({ key, index: next });
          }}
        >
          {t("setup.openingNext")}
        </button>
        <button type="button" class="toggle" disabled={!canUndo} onClick={undo}>
          {t("setup.undoChange")}
        </button>
      </div>

      <PhotoSuggest
        key={key}
        t={t}
        length={side.length}
        levels={levels}
        onSuggest={(found) => {
          setOpenings([...openings.filter((o) => o.kind === "balcony"), ...found]);
        }}
      />

      <table class="setup__counts">
        <caption class="visually-hidden">{t("setup.countsCaption", { direction })}</caption>
        <thead>
          <tr>
            <th scope="col">{t("setup.floor")}</th>
            {KINDS.map((k) => (
              <th key={k} scope="col">
                {t(COUNT_LABEL[k])}
              </th>
            ))}
            <th scope="col">
              <span class="visually-hidden">{t("setup.copyBelow")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {floors.map((level) => {
            const name = localize(floorName(level), language);
            return (
              <tr key={level}>
                <th scope="row">{name}</th>
                {KINDS.map((k) => (
                  <td key={k}>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      inputMode="numeric"
                      aria-label={`${t(COUNT_LABEL[k])}, ${name}`}
                      value={count(k, level)}
                      onInput={(event) => {
                        const n = Math.round(Number(event.currentTarget.value));
                        if (Number.isFinite(n) && n >= 0 && n <= 40) setCount(k, level, n);
                      }}
                    />
                  </td>
                ))}
                <td>
                  {level > 0 && (
                    <button
                      type="button"
                      class="toggle"
                      onClick={() => {
                        setOpenings([
                          ...openings.filter((o) => o.level !== level),
                          ...openings
                            .filter((o) => o.level === level - 1 && o.kind !== "door")
                            .map((o) => ({ ...o, level })),
                        ]);
                      }}
                    >
                      {t("setup.copyBelowShort", { floor: name })}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div class="setup__nav">
        {position > 0 && (
          <button
            type="button"
            class="toggle"
            onClick={() => {
              onChange({ sideIndex: position - 1 });
            }}
          >
            {t("setup.previousSide")}
          </button>
        )}
        {position < sides.length - 1 && (
          <button
            type="button"
            class="toggle"
            onClick={() => {
              onChange({ sideIndex: position + 1 });
            }}
          >
            {t("setup.nextSide")}
          </button>
        )}
      </div>
    </section>
  );
}
