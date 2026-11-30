import {
  floorName,
  localize,
  spreadOpenings,
  type FacadeOpening,
  type FacadeOpeningKind,
  type SiteFacade,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { PhotoSuggest } from "./PhotoSuggest.tsx";
import type { SetupState } from "./state.ts";

/** Height of one floor in the front view, in metres. */
const FLOOR = 3;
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
  levels,
  state,
  onChange,
}: {
  t: Translate;
  language: Language;
  facades: readonly SiteFacade[];
  levels: number;
  state: SetupState;
  onChange: (change: Partial<SetupState>) => void;
}) {
  const sides = askedSides(facades);
  // What a photo suggestion replaced, so it can be undone.
  const [before, setBefore] = useState<{ key: string; openings: readonly FacadeOpening[] }>();
  const position = Math.min(state.sideIndex ?? 0, Math.max(sides.length - 1, 0));
  const side = sides[position];
  if (!side) return <p>{t("setup.noSides")}</p>;

  const key = String(side.index);
  const openings = state.openings?.[key] ?? [];
  const kind: FacadeOpeningKind = state.drawKind ?? "window";
  const height = levels * FLOOR;
  const direction = t(`compass.${side.facing}` as MessageKey);
  const metres = (n: number) => n.toLocaleString(language, { maximumFractionDigits: 1 });

  const setOpenings = (next: readonly FacadeOpening[]) => {
    onChange({ openings: { ...(state.openings ?? {}), [key]: next } });
  };
  const count = (k: FacadeOpeningKind, level: number) =>
    openings.filter((o) => o.kind === k && o.level === level).length;
  const setCount = (k: FacadeOpeningKind, level: number, n: number) => {
    setOpenings([
      ...openings.filter((o) => !(o.kind === k && o.level === level)),
      ...spreadOpenings(side.length, n, k, level),
    ]);
  };

  /** A tap on the front view adds an opening there, or removes the one that was tapped. */
  const tap = (event: MouseEvent) => {
    const svg = event.currentTarget as SVGSVGElement;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (point.x < 0 || point.x > side.length || point.y < 0 || point.y > height) return;
    const hit = openings.find((o) => {
      const b = box(o, levels);
      return (
        point.x >= b.x && point.x <= b.x + b.width && point.y >= b.y && point.y <= b.y + b.height
      );
    });
    if (hit) {
      setOpenings(openings.filter((o) => o !== hit));
      return;
    }
    const level = Math.min(levels - 1, Math.max(0, levels - 1 - Math.floor(point.y / FLOOR)));
    const width = Math.min(spreadOpenings(side.length, 1, kind, level)[0]?.width ?? 1, side.length);
    const middle = Math.round(point.x * 2) / 2;
    const clamped = Math.min(side.length - width / 2, Math.max(width / 2, middle));
    setOpenings([...openings, { kind, level, position: clamped, width }]);
  };

  const floors = Array.from({ length: levels }, (_, i) => levels - 1 - i);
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
        viewBox={`-0.5 -1.5 ${String(side.length + 1)} ${String(height + 2)}`}
        role="img"
        aria-label={t("setup.frontLabel", { direction })}
        onClick={tap}
      >
        <polygon
          class="setup__front-roof"
          points={`0,0 ${String(side.length / 2)},-1.2 ${String(side.length)},0`}
        />
        <rect class="setup__front-wall" x={0} y={0} width={side.length} height={height} />
        {floors.slice(1).map((_, i) => (
          <line
            key={i}
            class="setup__front-floor"
            x1={0}
            x2={side.length}
            y1={(i + 1) * FLOOR}
            y2={(i + 1) * FLOOR}
          />
        ))}
        {openings.map((o, i) => {
          const b = box(o, levels);
          return (
            <rect
              key={i}
              class={`setup__front-${o.kind}`}
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
            />
          );
        })}
      </svg>
      <p role="status">{t("setup.sideCounts", { windows, doors, balconies })}</p>

      <PhotoSuggest
        key={key}
        t={t}
        length={side.length}
        levels={levels}
        onSuggest={(found) => {
          setBefore({ key, openings });
          setOpenings([...openings.filter((o) => o.kind === "balcony"), ...found]);
        }}
      />
      {before?.key === key && (
        <button
          type="button"
          class="toggle"
          onClick={() => {
            setOpenings(before.openings);
            setBefore(undefined);
          }}
        >
          {t("setup.photoUndo")}
        </button>
      )}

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
