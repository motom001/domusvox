import {
  DEFAULT_ROW_MODULES,
  LABEL_SCHEMES,
  MAX_FIELDS,
  MAX_ROWS,
  MAX_ROW_MODULES,
  electricalOf,
  localize,
  modulesOn,
  newElectricalId,
  roomArea,
  type DistributionBoard,
  type House,
  type LabelScheme,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { planBoxes, type PlanBox } from "./parts.ts";

export interface BoardFormProps {
  readonly house: House;
  /** The board to change; a new one when missing. */
  readonly board: DistributionBoard | undefined;
  readonly language: Language;
  readonly t: Translate;
  /** The board, and where each earlier row went (earlier index → new index). */
  readonly onSave: (board: DistributionBoard, rowMap: readonly (number | undefined)[]) => void;
  readonly onRemove: (() => void) | undefined;
  readonly onCancel: (() => void) | undefined;
}

const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(n) ? Math.round(n) : min));

/** A row while the form is open: its width, its field and which row it was before. */
interface RowDraft {
  readonly modules: number;
  readonly field: number;
  readonly from?: number;
}

/**
 * The rows for `fields` fields of `perField` rows each (#455), keeping the
 * rows there were, field by field, top to bottom.
 */
function arrange(before: readonly RowDraft[], fields: number, perField: number): RowDraft[] {
  const out: RowDraft[] = [];
  for (let field = 0; field < fields; field++) {
    const own = before.filter((r) => r.field === field).slice(0, perField);
    const last = own.at(-1) ?? before.at(-1);
    while (own.length < perField)
      own.push({ modules: last?.modules ?? DEFAULT_ROW_MODULES, field });
    out.push(...own);
  }
  return out;
}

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
  /*
   * The room is picked in steps, floor first: a flat list repeats
   * names like "Room 1" or "Hallway" from floor to floor. The house is the
   * one that is open, so it needs no step of its own.
   */
  const floors = [...house.building.floors]
    .sort((a, b) => a.level - b.level)
    .filter((floor) => house.apartment.rooms.some((r) => r.floorId === floor.id));
  const floorOfRoom = (id: string) => house.apartment.rooms.find((r) => r.id === id)?.floorId;
  const [floorId, setFloorId] = useState(
    () => floorOfRoom(roomId) ?? (floors.length === 1 ? (floors[0]?.id ?? "") : ""),
  );
  const shownFloor = floorOfRoom(roomId) ?? floorId;
  const roomsOnFloor = house.apartment.rooms
    .filter((r) => r.floorId === shownFloor)
    .map((room) => ({ room, label: localize(room.name, language) }))
    .sort((a, b) => a.label.localeCompare(b.label, language));
  /** A name that comes twice on one floor gets its size, so both can be told apart. */
  const roomLabel = (id: string, label: string) => {
    const twins = roomsOnFloor.filter((r) => r.label === label);
    if (twins.length < 2) return label;
    const room = twins.find((r) => r.room.id === id)?.room;
    return room
      ? `${label} · ${t("fuse.roomSize", { area: roomArea(room).toLocaleString(language, { maximumFractionDigits: 1 }) })}`
      : label;
  };
  const boxes = planBoxes(house, language);
  const [attachedTo, setAttachedTo] = useState(board?.attachedTo ?? "");
  const boxLabel = (box: PlanBox) =>
    box.name
      ? box.roomName
        ? `${box.name} · ${box.roomName}`
        : box.name
      : t("fuse.planBoxIn", { room: box.roomName || t("fuse.roomUnknown") });
  /*
   * A box drawn in the plan already has its name and its room there, so the
   * form does not ask for them again; they follow the plan.
   */
  const planBox = boxes.find((b) => b.id === attachedTo);
  /** Ties the board to a box drawn in the plan: its room, and its name unless one was typed. */
  const pickBox = (id: string) => {
    setAttachedTo(id);
    const box = boxes.find((b) => b.id === id);
    if (!box) return;
    setRoomId(box.roomId);
    setFloorId(floorOfRoom(box.roomId) ?? "");
    const before = boxes.find((b) => b.id === attachedTo)?.name;
    const typed = name.trim() && name.trim() !== t("fuse.defaultName") && name.trim() !== before;
    if (box.name && !typed) setName(box.name);
  };
  const [rows, setRows] = useState<RowDraft[]>(() => {
    const start = board
      ? board.rows.map((r, i) => ({ modules: r.modules, field: r.field ?? 0, from: i }))
      : [0, 1, 2].map(() => ({ modules: DEFAULT_ROW_MODULES, field: 0 }));
    // Field by field, keeping the order within each field.
    return [...start].sort((a, b) => a.field - b.field);
  });
  const fields = Math.max(...rows.map((r) => r.field)) + 1;
  const perField = Math.max(
    ...Array.from({ length: fields }, (_, f) => rows.filter((r) => r.field === f).length),
  );
  const [scheme, setScheme] = useState<LabelScheme>(board?.labels.scheme ?? "continuous");
  const [prefix, setPrefix] = useState(board?.labels.prefix ?? "F");
  // The house connection in front of the first board (main fuse), for the checks.
  const [mainFuse, setMainFuse] = useState(board?.supply ? String(board.supply.mainFuse) : "");
  const [supplyPhases, setSupplyPhases] = useState<1 | 3>(board?.supply?.phases ?? 3);
  const fuseAmps = Number(mainFuse.replace(",", "."));
  const [sameWidth, setSameWidth] = useState(rows.every((r) => r.modules === rows[0]?.modules));

  /** Earlier row index → new index; undefined where the row is gone. */
  const rowMap = board
    ? board.rows.map((_, i) => {
        const at = rows.findIndex((r) => r.from === i);
        return at < 0 ? undefined : at;
      })
    : [];
  const lost = board
    ? modulesOn(house, board.id).filter((m) => {
        const at = rowMap[m.row];
        const row = at === undefined ? undefined : rows[at];
        return row === undefined || m.slot + m.width > row.modules;
      }).length
    : 0;

  const setCount = (count: number) => {
    const n = clamp(count, 1, Math.floor(MAX_ROWS / fields));
    setRows((before) => arrange(before, fields, n));
  };
  const setFields = (count: number) => {
    const n = clamp(count, 1, MAX_FIELDS);
    setRows((before) => arrange(before, n, Math.min(perField, Math.floor(MAX_ROWS / n))));
  };
  const setWidth = (i: number, modules: number) => {
    const m = clamp(modules, 1, MAX_ROW_MODULES);
    setRows((before) => before.map((r, j) => (sameWidth || j === i ? { ...r, modules: m } : r)));
  };
  const rowName = (i: number) => {
    const row = rows[i];
    const inField = rows.slice(0, i).filter((r) => r.field === row?.field).length + 1;
    return fields > 1
      ? t("fuse.widthFieldRow", { field: (row?.field ?? 0) + 1, row: inField })
      : t("fuse.widthRow", { row: i + 1 });
  };

  return (
    <form
      class="fuse-box__form"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = planBox
          ? (planBox.name ??
            t("fuse.planBoxIn", { room: planBox.roomName || t("fuse.roomUnknown") }))
          : name.trim() || t("fuse.defaultName");
        const room = planBox ? planBox.roomId : roomId;
        onSave(
          {
            id: board?.id ?? newElectricalId(house, "board"),
            name:
              board && localize(board.name, language) === trimmed
                ? board.name
                : { [language]: trimmed },
            ...(room && { roomId: room }),
            ...(attachedTo && { attachedTo }),
            ...(board?.fedBy && { fedBy: board.fedBy }),
            ...(!board?.fedBy &&
              Number.isFinite(fuseAmps) &&
              fuseAmps > 0 && { supply: { mainFuse: fuseAmps, phases: supplyPhases } }),
            rows: rows.map((r) =>
              fields > 1 ? { modules: r.modules, field: r.field } : { modules: r.modules },
            ),
            labels: {
              scheme,
              ...((scheme === "continuous" || scheme === "rcd") &&
                prefix.trim() && { prefix: prefix.trim() }),
            },
          },
          rowMap,
        );
      }}
    >
      <h2>{board ? t("fuse.changeBoard") : first ? t("fuse.firstBoard") : t("fuse.addBoard")}</h2>
      {!board && <p>{t("fuse.formIntro")}</p>}

      {boxes.length > 0 ? (
        <label class="form-field">
          {t("fuse.planBox")}
          <select
            value={attachedTo}
            onChange={(e) => {
              pickBox(e.currentTarget.value);
            }}
          >
            <option value="">{t("fuse.planBoxNone")}</option>
            {boxes.map((box) => (
              <option key={box.id} value={box.id}>
                {boxLabel(box)}
              </option>
            ))}
          </select>
          {planBox && <span class="form-hint">{t("fuse.planBoxFollows")}</span>}
        </label>
      ) : (
        <p class="fuse-box__hint">{t("fuse.planBoxHint")}</p>
      )}

      {!planBox && (
        <div class="form-grid">
          <label class="form-field">
            {t("fuse.boardName")}
            <input
              value={name}
              onInput={(e) => {
                setName(e.currentTarget.value);
              }}
            />
          </label>

          {floors.length > 1 && (
            <label class="form-field">
              {t("fuse.floor")}
              <select
                value={shownFloor}
                onChange={(e) => {
                  setFloorId(e.currentTarget.value);
                  setRoomId("");
                }}
              >
                <option value="">{t("fuse.roomUnknown")}</option>
                {floors.map((floor) => (
                  <option key={floor.id} value={floor.id}>
                    {localize(floor.name, language)}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label class="form-field">
            {t("fuse.room")}
            <select
              value={roomId}
              disabled={!shownFloor}
              onChange={(e) => {
                setRoomId(e.currentTarget.value);
              }}
            >
              <option value="">{shownFloor ? t("fuse.roomUnknown") : t("fuse.floorFirst")}</option>
              {roomsOnFloor.map(({ room, label }) => (
                <option key={room.id} value={room.id}>
                  {roomLabel(room.id, label)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* The size of the box: short numbers side by side, each hint right under its field. */}
      <div class="form-grid form-grid--short">
        <label class="form-field">
          {t("fuse.fields")}
          <input
            class="form-short"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_FIELDS}
            value={fields}
            aria-describedby="fuse-fields-hint"
            onInput={(e) => {
              setFields(Number(e.currentTarget.value));
            }}
          />
          <span id="fuse-fields-hint" class="form-hint">
            {t("fuse.fieldsHint")}
          </span>
        </label>

        <label class="form-field">
          {fields > 1 ? t("fuse.rowsPerField") : t("fuse.rows")}
          <input
            class="form-short"
            type="number"
            inputMode="numeric"
            min={1}
            max={Math.floor(MAX_ROWS / fields)}
            value={perField}
            onInput={(e) => {
              setCount(Number(e.currentTarget.value));
            }}
          />
        </label>

        {(sameWidth ? rows.slice(0, 1) : rows).map(({ modules }, i) => (
          <label key={i} class="form-field">
            {sameWidth ? t("fuse.widths") : rowName(i)}
            <input
              class="form-short"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_ROW_MODULES}
              value={modules}
              aria-describedby={sameWidth ? "fuse-widths-hint" : undefined}
              onInput={(e) => {
                setWidth(i, Number(e.currentTarget.value));
              }}
            />
            {sameWidth && (
              <span id="fuse-widths-hint" class="form-hint">
                {t("fuse.widthsHint")}
              </span>
            )}
          </label>
        ))}
      </div>

      <label class="form-choice">
        <input
          type="checkbox"
          checked={sameWidth}
          onChange={(e) => {
            setSameWidth(e.currentTarget.checked);
            if (e.currentTarget.checked)
              setRows((before) =>
                before.map((r) => ({ ...r, modules: before[0]?.modules ?? DEFAULT_ROW_MODULES })),
              );
          }}
        />
        {t("fuse.sameWidth")}
      </label>

      {/* How the parts are named: one list, so long examples never drift away from their dot. */}
      <div class="form-grid">
        <label class="form-field form-field--wide">
          {t("fuse.labels")}
          <select
            value={scheme}
            onChange={(e) => {
              setScheme(e.currentTarget.value as LabelScheme);
            }}
          >
            {LABEL_SCHEMES.map((s) => (
              <option key={s} value={s}>
                {t(`fuse.scheme.${s}`, { prefix: prefix || "F" })}
              </option>
            ))}
          </select>
        </label>
        {(scheme === "continuous" || scheme === "rcd") && (
          <label class="form-field">
            {t("fuse.prefix")}
            <input
              class="form-short"
              value={prefix}
              size={4}
              maxLength={4}
              onInput={(e) => {
                setPrefix(e.currentTarget.value);
              }}
            />
          </label>
        )}
      </div>

      {!board?.fedBy && (
        <fieldset class="form-grid">
          <legend>{t("fuse.supply")}</legend>
          <label class="form-field">
            {t("fuse.mainFuse")}
            <input
              class="form-short"
              inputMode="numeric"
              size={4}
              value={mainFuse}
              aria-describedby="fuse-supply-hint"
              onInput={(e) => {
                setMainFuse(e.currentTarget.value);
              }}
            />
          </label>
          <label class="form-field">
            {t("fuse.supplyPhases")}
            <select
              value={String(supplyPhases)}
              onChange={(e) => {
                setSupplyPhases(e.currentTarget.value === "1" ? 1 : 3);
              }}
            >
              <option value="3">{t("fuse.threePhase")}</option>
              <option value="1">{t("fuse.singlePhase")}</option>
            </select>
          </label>
          <p class="form-hint" id="fuse-supply-hint">
            {t("fuse.supplyHint")}
          </p>
        </fieldset>
      )}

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
