import type { OpeningKind } from "@domusvox/core";
import type { NewOpening, RoomSide } from "@domusvox/roomplan";
import { useState } from "preact/hooks";
import type { MessageKey, Translate } from "../i18n/index.ts";

const KINDS: readonly { kind: OpeningKind; key: MessageKey }[] = [
  { kind: "window", key: "setup.rooms.kindWindow" },
  { kind: "door", key: "setup.rooms.kindDoor" },
  { kind: "opening", key: "setup.rooms.kindOpening" },
];
const SIDES: readonly { side: RoomSide; key: MessageKey }[] = [
  { side: "north", key: "setup.rooms.sideNorth" },
  { side: "east", key: "setup.rooms.sideEast" },
  { side: "south", key: "setup.rooms.sideSouth" },
  { side: "west", key: "setup.rooms.sideWest" },
];
/** Usual widths in metres, filled in when the kind is chosen. */
const WIDTH: Readonly<Record<OpeningKind, string>> = { window: "1.2", door: "0.9", opening: "1" };

const metres = (value: string): number | undefined => {
  const n = Number(value.replace(",", ".").trim());
  return value.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : undefined;
};

/**
 * A window, door or opening for a room, by side, width and distance from the
 * corner, so it needs no drawing (issue #11). The plan's north is up.
 */
export function AddOpening({
  t,
  room,
  onAdd,
}: {
  t: Translate;
  /** The room's name, for the labels. */
  room: string;
  onAdd: (input: NewOpening) => void;
}) {
  const [kind, setKind] = useState<OpeningKind>("window");
  const [side, setSide] = useState<RoomSide>("south");
  const [width, setWidth] = useState(WIDTH.window);
  const [offset, setOffset] = useState("");
  const w = metres(width);
  const o = metres(offset);
  return (
    <fieldset class="setup__choices">
      <legend>{t("setup.rooms.openingHeading", { room })}</legend>
      <label class="setup__field">
        <span>{t("setup.rooms.openingKind")}</span>
        <select
          value={kind}
          onChange={(event) => {
            const next = event.currentTarget.value as OpeningKind;
            setKind(next);
            setWidth(WIDTH[next]);
          }}
        >
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {t(k.key)}
            </option>
          ))}
        </select>
      </label>
      <label class="setup__field">
        <span>{t("setup.rooms.openingSide")}</span>
        <select
          value={side}
          onChange={(event) => {
            setSide(event.currentTarget.value as RoomSide);
          }}
        >
          {SIDES.map((s) => (
            <option key={s.side} value={s.side}>
              {t(s.key)}
            </option>
          ))}
        </select>
      </label>
      <label class="setup__field">
        <span>{t("setup.rooms.openingWidth")}</span>
        <input
          type="text"
          inputMode="decimal"
          value={width}
          onInput={(event) => {
            setWidth(event.currentTarget.value);
          }}
        />
      </label>
      <label class="setup__field setup__field--wide">
        <span>{t("setup.rooms.openingOffset")}</span>
        <input
          type="text"
          inputMode="decimal"
          value={offset}
          onInput={(event) => {
            setOffset(event.currentTarget.value);
          }}
        />
      </label>
      <p class="setup__actions">
        <button
          type="button"
          class="toggle"
          disabled={!w}
          onClick={() => {
            if (w) onAdd({ kind, side, width: w, ...(o !== undefined ? { offset: o } : {}) });
          }}
        >
          {t("setup.rooms.openingAdd")}
        </button>
      </p>
    </fieldset>
  );
}
