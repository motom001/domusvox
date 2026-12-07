import {
  DEFAULT_ROW_MODULES,
  LABEL_SCHEMES,
  MAX_ROWS,
  MAX_ROW_MODULES,
  electricalOf,
  localize,
  modulesOn,
  newElectricalId,
  type DistributionBoard,
  type House,
  type LabelScheme,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";

export interface BoardFormProps {
  readonly house: House;
  /** The board to change; a new one when missing. */
  readonly board: DistributionBoard | undefined;
  readonly language: Language;
  readonly t: Translate;
  readonly onSave: (board: DistributionBoard) => void;
  readonly onRemove: (() => void) | undefined;
  readonly onCancel: (() => void) | undefined;
}

const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(n) ? Math.round(n) : min));

/**
 * How the box looks, asked once in plain words (#440): its name and room,
 * how many rows, how many module widths per row, and how the labels on the
 * sticker are counted. Rows can differ (a meter row is often shorter).
 */
export function BoardForm({
  house,
  board,
  language,
  t,
  onSave,
  onRemove,
  onCancel,
}: BoardFormProps) {
  const first = electricalOf(house).boards.length === 0;
  const [name, setName] = useState(board ? localize(board.name, language) : t("fuse.defaultName"));
  const [roomId, setRoomId] = useState(board?.roomId ?? "");
  const [rows, setRows] = useState<number[]>(
    board
      ? board.rows.map((r) => r.modules)
      : [DEFAULT_ROW_MODULES, DEFAULT_ROW_MODULES, DEFAULT_ROW_MODULES],
  );
  const [scheme, setScheme] = useState<LabelScheme>(board?.labels.scheme ?? "continuous");
  const [prefix, setPrefix] = useState(board?.labels.prefix ?? "F");
  const [sameWidth, setSameWidth] = useState(rows.every((r) => r === rows[0]));

  const lost = board
    ? modulesOn(house, board.id).filter((m) => {
        const row = rows[m.row];
        return row === undefined || m.slot + m.width > row;
      }).length
    : 0;

  const setCount = (count: number) => {
    const n = clamp(count, 1, MAX_ROWS);
    setRows((before) =>
      Array.from({ length: n }, (_, i) => before[i] ?? before.at(-1) ?? DEFAULT_ROW_MODULES),
    );
  };
  const setWidth = (i: number, modules: number) => {
    const m = clamp(modules, 1, MAX_ROW_MODULES);
    setRows((before) =>
      sameWidth ? before.map(() => m) : before.map((r, j) => (j === i ? m : r)),
    );
  };

  return (
    <form
      class="fuse-box__form"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = name.trim() || t("fuse.defaultName");
        onSave({
          id: board?.id ?? newElectricalId(house, "board"),
          name:
            board && localize(board.name, language) === trimmed
              ? board.name
              : { [language]: trimmed },
          ...(roomId && { roomId }),
          ...(board?.attachedTo && { attachedTo: board.attachedTo }),
          ...(board?.fedBy && { fedBy: board.fedBy }),
          rows: rows.map((modules) => ({ modules })),
          labels: {
            scheme,
            ...(scheme === "continuous" && prefix.trim() && { prefix: prefix.trim() }),
          },
        });
      }}
    >
      <h2>{board ? t("fuse.changeBoard") : first ? t("fuse.firstBoard") : t("fuse.addBoard")}</h2>
      {!board && <p>{t("fuse.formIntro")}</p>}

      <label class="fuse-box__field">
        {t("fuse.boardName")}
        <input
          value={name}
          onInput={(e) => {
            setName(e.currentTarget.value);
          }}
        />
      </label>

      <label class="fuse-box__field">
        {t("fuse.room")}
        <select
          value={roomId}
          onChange={(e) => {
            setRoomId(e.currentTarget.value);
          }}
        >
          <option value="">{t("fuse.roomUnknown")}</option>
          {house.apartment.rooms.map((room) => (
            <option key={room.id} value={room.id}>
              {localize(room.name, language)}
            </option>
          ))}
        </select>
      </label>

      <label class="fuse-box__field">
        {t("fuse.rows")}
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_ROWS}
          value={rows.length}
          onInput={(e) => {
            setCount(Number(e.currentTarget.value));
          }}
        />
      </label>

      <fieldset class="fuse-box__field">
        <legend>{t("fuse.widths")}</legend>
        <p class="note">{t("fuse.widthsHint")}</p>
        <label class="fuse-box__check">
          <input
            type="checkbox"
            checked={sameWidth}
            onChange={(e) => {
              setSameWidth(e.currentTarget.checked);
              if (e.currentTarget.checked)
                setRows((before) => before.map(() => before[0] ?? DEFAULT_ROW_MODULES));
            }}
          />
          {t("fuse.sameWidth")}
        </label>
        {(sameWidth ? rows.slice(0, 1) : rows).map((modules, i) => (
          <label key={i} class="fuse-box__inline">
            {sameWidth ? t("fuse.widthAll") : t("fuse.widthRow", { row: i + 1 })}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_ROW_MODULES}
              value={modules}
              onInput={(e) => {
                setWidth(i, Number(e.currentTarget.value));
              }}
            />
          </label>
        ))}
      </fieldset>

      <fieldset class="fuse-box__field">
        <legend>{t("fuse.labels")}</legend>
        {LABEL_SCHEMES.map((s) => (
          <label key={s} class="fuse-box__check">
            <input
              type="radio"
              name="scheme"
              checked={scheme === s}
              onChange={() => {
                setScheme(s);
              }}
            />
            {t(`fuse.scheme.${s}`, { prefix: prefix || "F" })}
          </label>
        ))}
        {scheme === "continuous" && (
          <label class="fuse-box__inline">
            {t("fuse.prefix")}
            <input
              value={prefix}
              size={4}
              maxLength={4}
              onInput={(e) => {
                setPrefix(e.currentTarget.value);
              }}
            />
          </label>
        )}
      </fieldset>

      {lost > 0 && (
        <p class="fuse-box__warn" role="status">
          {t("fuse.willRemove", { count: lost })}
        </p>
      )}

      <div class="fuse-box__actions">
        <button type="submit" class="primary">
          {board ? t("fuse.save") : t("fuse.create")}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            {t("fuse.cancel")}
          </button>
        )}
        {onRemove && (
          <button type="button" onClick={onRemove}>
            {t("fuse.removeBoard")}
          </button>
        )}
      </div>
    </form>
  );
}
