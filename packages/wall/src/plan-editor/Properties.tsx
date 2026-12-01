import {
  addOpeningToWall,
  deleteOpening,
  MIN_OPENING,
  MIN_ROOM_SIDE,
  localize,
  type Room,
  MIN_WALL,
  openingPlace,
  openingSwing,
  OPENING_KINDS,
  placeOpeningInWall,
  setOpeningProperties,
  setWallLength,
  setWallProperties,
  wallLength,
  type House,
  type OpeningKind,
  type Wall,
} from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { endNames } from "./words.ts";

/** What the properties box is open for, and where on the plan box (in pixels). */
export interface PropertiesTarget {
  readonly kind: "wall" | "opening" | "room";
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

const KIND_KEY: Record<OpeningKind, MessageKey> = {
  door: "edit.door",
  window: "edit.window",
  opening: "edit.opening",
};

const parse = (value: string) => Number(value.replace(",", ".").trim());
/** An empty field means "leave as it is"; anything else must be a number. */
const optional = (value: string) => (value.trim() === "" ? undefined : parse(value));

/**
 * The properties of a wall or a door/window, right where it was pointed at:
 * by right click, a long press, or the context menu key on the wall list.
 * Escape or the close button shuts it; changes go in with one press.
 */
export function Properties(props: {
  house: House;
  target: PropertiesTarget;
  language: Language;
  wallName: (wall: Wall) => string;
  t: Translate;
  number: (n: number) => string;
  onChange: (next: House, said: string) => void;
  onSay: (said: string) => void;
  onSplit: () => void;
  onDeleteWall: () => void;
  onOpenOpening: (openingId: string) => void;
  onRoomSize: (roomId: string, width: number, depth: number) => void;
  onRoomMove: (roomId: string, by: { x: number; y: number }) => void;
  onClose: () => void;
}) {
  const { house, target, t, onClose } = props;
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.querySelector<HTMLElement>("input, select")?.focus();
  }, [target.kind, target.id]);

  // Escape closes the box, also from inside its fields.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const wall =
    target.kind === "wall"
      ? (house.apartment.walls ?? []).find((w) => w.id === target.id)
      : undefined;
  const place = target.kind === "opening" ? openingPlace(house, target.id) : undefined;
  const room =
    target.kind === "room" ? house.apartment.rooms.find((r) => r.id === target.id) : undefined;
  if (!wall && !place && !room) return null;

  return (
    <div
      ref={box}
      class="editor__properties"
      role="dialog"
      aria-labelledby="editor-properties-title"
      style={{
        // Beside the pointer, but never past the plan's right edge.
        left: `max(0.5rem, min(${target.x + 12}px, calc(100% - min(18rem, 100% - 1rem) - 0.5rem)))`,
        top: `${target.y + 12}px`,
      }}
    >
      {wall && <WallProperties key={wall.id} {...props} wall={wall} />}
      {place && <OpeningPropertiesForm key={target.id} {...props} />}
      {room && (
        <RoomProperties
          key={`${room.id}-${room.area.width}-${room.area.depth}`}
          {...props}
          room={room}
        />
      )}
      <button
        type="button"
        class="editor__properties-close"
        aria-label={t("edit.close")}
        onClick={onClose}
      >
        ×
      </button>
    </div>
  );
}

/** How far one press of a move button moves a room, in metres. */
const ROOM_STEP = 0.1;

function RoomProperties(props: Parameters<typeof Properties>[0] & { room: Room }) {
  const { room, t, number } = props;
  const [width, setWidth] = useState(number(room.area.width));
  const [depth, setDepth] = useState(number(room.area.depth));
  const w = parse(width);
  const d = parse(depth);
  const widthOk = Number.isFinite(w) && w >= MIN_ROOM_SIDE;
  const depthOk = Number.isFinite(d) && d >= MIN_ROOM_SIDE;
  const name = localize(room.name, props.language);
  return (
    <>
      <h3 id="editor-properties-title">{name}</h3>
      <p class="editor__properties-note">
        {t("edit.roomArea", {
          area: number(Math.round(room.area.width * room.area.depth * 10) / 10),
        })}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (widthOk && depthOk) props.onRoomSize(room.id, w, d);
        }}
      >
        <label>
          {t("edit.roomWidth")}
          <input
            inputMode="decimal"
            value={width}
            aria-invalid={!widthOk}
            aria-describedby="editor-properties-keep"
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
            aria-invalid={!depthOk}
            aria-describedby="editor-properties-keep"
            onInput={(event) => {
              setDepth(event.currentTarget.value);
            }}
          />
        </label>
        <p id="editor-properties-keep" class="editor__properties-note">
          {t("edit.roomKeepsCorner")}
        </p>
        <button type="submit" class="primary" disabled={!widthOk || !depthOk}>
          {t("edit.apply")}
        </button>
      </form>
      <div class="toolbar" role="group" aria-label={t("edit.moveRoom")}>
        {(
          [
            [{ x: 0, y: -ROOM_STEP }, "edit.north"],
            [{ x: -ROOM_STEP, y: 0 }, "edit.west"],
            [{ x: ROOM_STEP, y: 0 }, "edit.east"],
            [{ x: 0, y: ROOM_STEP }, "edit.south"],
          ] as const
        ).map(([by, key]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              props.onRoomMove(room.id, by);
            }}
          >
            {t("edit.moveRoomWay", { way: t(key) })}
          </button>
        ))}
      </div>
    </>
  );
}

function WallProperties(props: Parameters<typeof Properties>[0] & { wall: Wall }) {
  const { house, wall, t, number, onChange, onSay } = props;
  const [length, setLength] = useState(number(wallLength(wall)));
  const [thickness, setThickness] = useState(wall.thickness ? number(wall.thickness) : "");
  const [height, setHeight] = useState(wall.height ? number(wall.height) : "");
  const [startName] = endNames(wall);
  const l = parse(length);
  const th = optional(thickness);
  const h = optional(height);
  const lengthOk = Number.isFinite(l) && l >= MIN_WALL;
  const thicknessOk = th === undefined || (Number.isFinite(th) && th > 0 && th < 2);
  const heightOk = h === undefined || (Number.isFinite(h) && h > 0 && h < 20);
  const ok = lengthOk && thicknessOk && heightOk;

  return (
    <>
      <h3 id="editor-properties-title">{props.wallName(wall)}</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!ok) return;
          let next = setWallProperties(house, wall.id, { thickness: th, height: h });
          if (Math.abs(l - wallLength(wall)) > 0.0005) {
            const longer = setWallLength(next, wall.id, l, "start");
            if (longer === next) {
              onSay(t("edit.saidCannotLength"));
              return;
            }
            next = longer;
          }
          if (next === house) onSay(t("edit.saidNoChange"));
          else onChange(next, t("edit.saidProperties"));
        }}
      >
        <label>
          {t("edit.length")}
          <input
            inputMode="decimal"
            value={length}
            aria-invalid={!lengthOk}
            aria-describedby="editor-properties-keep"
            onInput={(event) => {
              setLength(event.currentTarget.value);
            }}
          />
        </label>
        <p id="editor-properties-keep" class="editor__properties-note">
          {t("edit.keepsEnd", { end: t(startName) })}
        </p>
        <label>
          {t("edit.thickness")}
          <input
            inputMode="decimal"
            value={thickness}
            aria-invalid={!thicknessOk}
            onInput={(event) => {
              setThickness(event.currentTarget.value);
            }}
          />
        </label>
        <label>
          {t("edit.height")}
          <input
            inputMode="decimal"
            value={height}
            aria-invalid={!heightOk}
            onInput={(event) => {
              setHeight(event.currentTarget.value);
            }}
          />
        </label>
        <button type="submit" class="primary" disabled={!ok}>
          {t("edit.apply")}
        </button>
      </form>
      <div class="toolbar">
        {(["door", "window"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => {
              const { house: next, openingId } = addOpeningToWall(house, wall.id, kind);
              if (!openingId) {
                onSay(t("edit.saidWallTooShortForOpening"));
                return;
              }
              onChange(next, t("edit.saidOpeningAdded", { kind: t(KIND_KEY[kind]) }));
              props.onOpenOpening(openingId);
            }}
          >
            {t(kind === "door" ? "edit.addDoor" : "edit.addWindow")}
          </button>
        ))}
        <button type="button" onClick={props.onSplit}>
          {t("edit.split")}
        </button>
        <button type="button" class="editor__delete" onClick={props.onDeleteWall}>
          {t("edit.delete")}
        </button>
      </div>
    </>
  );
}

function OpeningPropertiesForm(props: Parameters<typeof Properties>[0]) {
  const { house, target, t, number, onChange, onSay, onClose } = props;
  const opening = (house.apartment.openings ?? []).find((o) => o.id === target.id);
  const place = openingPlace(house, target.id);
  const [kind, setKind] = useState<OpeningKind>(opening?.kind ?? "door");
  const [width, setWidth] = useState(number(place?.width ?? 0));
  const [offset, setOffset] = useState(number(place?.offset ?? 0));
  const [height, setHeight] = useState(opening?.height ? number(opening.height) : "");
  const [sill, setSill] = useState(
    opening?.sillHeight !== undefined ? number(opening.sillHeight) : "",
  );
  if (!opening || !place) return null;
  const [startName, endName] = endNames(place.wall);
  const swing = openingSwing(opening);
  const compass = (v: { x: number; y: number }): MessageKey =>
    Math.abs(v.x) > Math.abs(v.y)
      ? v.x > 0
        ? "edit.east"
        : "edit.west"
      : v.y > 0
        ? "edit.south"
        : "edit.north";
  const total = wallLength(place.wall);
  const w = parse(width);
  const o = parse(offset);
  const h = optional(height);
  const s = optional(sill);
  const widthOk = Number.isFinite(w) && w >= MIN_OPENING && w <= total;
  const offsetOk = Number.isFinite(o) && o >= 0 && o + (widthOk ? w : place.width) <= total + 0.001;
  const heightOk = h === undefined || (Number.isFinite(h) && h > 0 && h < 10);
  const sillOk = kind !== "window" || s === undefined || (Number.isFinite(s) && s >= 0 && s < 5);
  const ok = widthOk && offsetOk && heightOk && sillOk;

  return (
    <>
      <h3 id="editor-properties-title">
        {t("edit.openingTitle", {
          kind: t(KIND_KEY[opening.kind]),
          width: t("edit.metres", { value: number(place.width) }),
        })}
      </h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!ok) return;
          let next = setOpeningProperties(house, opening.id, {
            kind,
            height: h,
            sillHeight: s,
          });
          if (Math.abs(w - place.width) > 0.0005 || Math.abs(o - place.offset) > 0.0005) {
            const moved = placeOpeningInWall(next, opening.id, { offset: o, width: w });
            if (moved === next) {
              onSay(t("edit.saidOpeningTooWide"));
              return;
            }
            next = moved;
          }
          if (next === house) onSay(t("edit.saidNoChange"));
          else onChange(next, t("edit.saidProperties"));
        }}
      >
        <label>
          {t("edit.openingKind")}
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.currentTarget.value as OpeningKind);
            }}
          >
            {OPENING_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(KIND_KEY[k])}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("edit.openingWidth")}
          <input
            inputMode="decimal"
            value={width}
            aria-invalid={!widthOk}
            onInput={(event) => {
              setWidth(event.currentTarget.value);
            }}
          />
        </label>
        <label>
          {t("edit.openingOffset", { end: t(startName) })}
          <input
            inputMode="decimal"
            value={offset}
            aria-invalid={!offsetOk}
            onInput={(event) => {
              setOffset(event.currentTarget.value);
            }}
          />
        </label>
        <label>
          {t("edit.height")}
          <input
            inputMode="decimal"
            value={height}
            aria-invalid={!heightOk}
            onInput={(event) => {
              setHeight(event.currentTarget.value);
            }}
          />
        </label>
        {kind === "window" && (
          <label>
            {t("edit.sillHeight")}
            <input
              inputMode="decimal"
              value={sill}
              aria-invalid={!sillOk}
              onInput={(event) => {
                setSill(event.currentTarget.value);
              }}
            />
          </label>
        )}
        <button type="submit" class="primary" disabled={!ok}>
          {t("edit.apply")}
        </button>
      </form>
      {swing && (
        <div class="editor__swing-choice" role="group" aria-label={t("edit.swingGroup")}>
          <p class="editor__properties-note">
            {t("edit.swingSays", {
              hinge: t(opening.hinge === "end" ? endName : startName),
              side: t(compass(swing.side)),
            })}
          </p>
          <div class="toolbar">
            <button
              type="button"
              onClick={() => {
                onChange(
                  setOpeningProperties(house, opening.id, {
                    hinge: opening.hinge === "end" ? "start" : "end",
                  }),
                  t("edit.saidHinge"),
                );
              }}
            >
              {t("edit.flipHinge")}
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(
                  setOpeningProperties(house, opening.id, {
                    swing: opening.swing === "right" ? "left" : "right",
                  }),
                  t("edit.saidSwing"),
                );
              }}
            >
              {t("edit.flipSwing")}
            </button>
          </div>
        </div>
      )}
      <div class="toolbar">
        <button
          type="button"
          class="editor__delete"
          onClick={() => {
            onChange(deleteOpening(house, opening.id), t("edit.saidOpeningDeleted"));
            onClose();
          }}
        >
          {t(opening.kind === "door" ? "edit.deleteDoor" : "edit.deleteWindow")}
        </button>
      </div>
    </>
  );
}
