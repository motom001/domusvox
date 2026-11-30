import { MIN_WALL, type Point } from "@domusvox/core";
import { useState } from "preact/hooks";
import type { MessageKey, Translate } from "../i18n/index.ts";

const DIRECTIONS: readonly (readonly [MessageKey, Point])[] = [
  ["edit.north", { x: 0, y: -1 }],
  ["edit.east", { x: 1, y: 0 }],
  ["edit.south", { x: 0, y: 1 }],
  ["edit.west", { x: -1, y: 0 }],
];

const parse = (value: string) => Number(value.replace(",", ".").trim());

/**
 * Draws a wall without pointing (#144): from a corner, in a compass direction,
 * with a length. The end of the new wall is offered as the next start, so a
 * room can be walked round wall by wall.
 */
export function WallByNumbers({
  corners,
  start,
  t,
  number,
  onStart,
  onAdd,
}: {
  /** Corners to start from, in the order shown. */
  corners: readonly Point[];
  /** The chosen start, by index in `corners`. */
  start: number;
  t: Translate;
  number: (n: number) => string;
  onStart: (index: number) => void;
  onAdd: (from: Point, to: Point) => void;
}) {
  const [direction, setDirection] = useState(1);
  const [length, setLength] = useState("");
  const value = parse(length);
  const valid = Number.isFinite(value) && value >= MIN_WALL;
  const origin = corners.reduce(
    (o, p) => ({ x: Math.min(o.x, p.x), y: Math.min(o.y, p.y) }),
    corners[0] ?? { x: 0, y: 0 },
  );
  const from = corners[start] ?? origin;

  return (
    <details class="editor__numbers">
      <summary>{t("edit.byNumbers")}</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const dir = DIRECTIONS[direction]?.[1];
          if (!valid || !dir) return;
          onAdd(from, { x: from.x + dir.x * value, y: from.y + dir.y * value });
          setLength("");
        }}
      >
        <label>
          {t("edit.fromCorner")}
          <select
            value={String(start)}
            onChange={(event) => {
              onStart(Number(event.currentTarget.value));
            }}
          >
            {corners.length === 0 && <option value="0">{t("edit.cornerOrigin")}</option>}
            {corners.map((p, i) => (
              <option key={`${p.x},${p.y}`} value={String(i)}>
                {t("edit.cornerName", {
                  n: i + 1,
                  east: number(p.x - origin.x),
                  south: number(p.y - origin.y),
                })}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("edit.direction")}
          <select
            value={String(direction)}
            onChange={(event) => {
              setDirection(Number(event.currentTarget.value));
            }}
          >
            {DIRECTIONS.map(([key], i) => (
              <option key={key} value={String(i)}>
                {t("edit.towards", { end: t(key) })}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("edit.length")}
          <input
            inputMode="decimal"
            value={length}
            aria-invalid={length !== "" && !valid}
            onInput={(event) => {
              setLength(event.currentTarget.value);
            }}
          />
        </label>
        <button type="submit" disabled={!valid}>
          {t("edit.addWall")}
        </button>
      </form>
    </details>
  );
}
