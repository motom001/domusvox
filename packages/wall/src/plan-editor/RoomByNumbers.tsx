import {
  MIN_ROOM_SIDE,
  ROOM_USES,
  TYPICAL_ROOM_SIZE,
  type Point,
  type RoomUse,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { MessageKey, Translate } from "../i18n/index.ts";

const parse = (value: string) => Number(value.replace(",", ".").trim());

/**
 * Adds a room without pointing: from a corner, so many metres to the east
 * and so many to the south. Rooms next to each other share their wall. A
 * field left empty takes the typical size for the room's use (#180).
 */
export function RoomByNumbers({
  corners,
  use,
  useKey,
  t,
  number,
  onUse,
  onAdd,
}: {
  corners: readonly Point[];
  use: RoomUse;
  useKey: Record<RoomUse, MessageKey>;
  t: Translate;
  number: (n: number) => string;
  onUse: (use: RoomUse) => void;
  onAdd: (from: Point, to: Point) => void;
}) {
  const [start, setStart] = useState(0);
  const [width, setWidth] = useState("");
  const [depth, setDepth] = useState("");
  const typical = TYPICAL_ROOM_SIZE[use];
  const w = width.trim() === "" ? typical.width : parse(width);
  const d = depth.trim() === "" ? typical.depth : parse(depth);
  const widthOk = Number.isFinite(w) && w >= MIN_ROOM_SIDE;
  const depthOk = Number.isFinite(d) && d >= MIN_ROOM_SIDE;
  const origin = corners.reduce(
    (o, p) => ({ x: Math.min(o.x, p.x), y: Math.min(o.y, p.y) }),
    corners[0] ?? { x: 0, y: 0 },
  );
  const from = corners[start] ?? origin;

  return (
    <details class="editor__numbers">
      <summary>{t("edit.roomByNumbers")}</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!widthOk || !depthOk) return;
          onAdd(from, { x: from.x + w, y: from.y + d });
          setWidth("");
          setDepth("");
        }}
      >
        <label>
          {t("edit.roomUse")}
          <select
            value={use}
            onChange={(event) => {
              onUse(event.currentTarget.value as RoomUse);
            }}
          >
            {ROOM_USES.map((u) => (
              <option key={u} value={u}>
                {t(useKey[u])}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("edit.roomCorner")}
          <select
            value={String(start)}
            onChange={(event) => {
              setStart(Number(event.currentTarget.value));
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
          {t("edit.roomWidth")}
          <input
            inputMode="decimal"
            value={width}
            placeholder={number(typical.width)}
            aria-invalid={width !== "" && !widthOk}
            onInput={(event) => {
              setWidth(event.currentTarget.value);
            }}
          />
        </label>
        <label>
          {t("edit.roomDepth")}
          <input
            inputMode="decimal"
            value={depth}
            placeholder={number(typical.depth)}
            aria-invalid={depth !== "" && !depthOk}
            onInput={(event) => {
              setDepth(event.currentTarget.value);
            }}
          />
        </label>
        <button type="submit" disabled={!widthOk || !depthOk}>
          {t("edit.addRoom")}
        </button>
      </form>
    </details>
  );
}
