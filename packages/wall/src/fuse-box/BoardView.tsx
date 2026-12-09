import { Fragment } from "preact";
import {
  fieldOf,
  linePhasesOf,
  localize,
  moduleLabel,
  modulesOn,
  type BoardModule,
  type DistributionBoard,
  type House,
  type ModuleKind,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { partProblems } from "./checks.ts";
import { kindName, ratingText } from "./texts.ts";
import { kindGroup, stepTarget } from "./group.ts";
import type { DragPreview } from "./useRailDrag.ts";
import { PhaseTag, isThreePhase } from "./PhaseFields.tsx";

/** What waits to be placed with the next tap on a free place: a new module or one being moved. */
export type Armed =
  | { readonly type: "kind"; readonly kind: ModuleKind }
  | { readonly type: "move"; readonly moduleId: string };

export interface BoardViewProps {
  readonly house: House;
  readonly board: DistributionBoard;
  readonly language: Language;
  readonly t: Translate;
  readonly selected: string | undefined;
  /** Parts that belong to the chosen one: what hangs on it, and what it hangs on; outlined. */
  readonly related?: ReadonlySet<string>;
  /**
   * Parts lit together: the one under the pointer (or chosen) and all it
   * belongs to, or a family from the key. The others step back.
   */
  readonly lit?: ReadonlySet<string> | undefined;
  /** The mouse is on a part, or left it. (With the keyboard, the chosen part is lit.) */
  readonly onHover?: (id: string | undefined) => void;
  readonly armed: Armed | undefined;
  readonly preview: DragPreview | undefined;
  /** Only shown (Home): parts can be chosen to read about them, not moved. */
  readonly readOnly?: boolean;
  readonly onSelect: (id: string | undefined) => void;
  /** Opens the menu of a part at a point: right click, long press, or the menu key. */
  readonly onMenu?: (id: string, at: { x: number; y: number }) => void;
  readonly onPlace: (target: { row: number; slot: number }, what: Armed) => void;
  /** A tap on the "+" at the next free place of a row: choose what goes there. */
  readonly onAdd?: (target: { row: number; slot: number }, at: { x: number; y: number }) => void;
  /** A tap on "+ Row" under the last rail of a field. */
  readonly onAddRow?: (field: number) => void;
  readonly onDragStart: (event: PointerEvent, what: Armed, width: number) => void;
}

/**
 * The board as it hangs on the wall: one rail per row, modules at their
 * places. Free places are buttons, so a module can be placed by tapping
 * (or with the keyboard) as well as by dragging. A selected module moves
 * with the arrow keys.
 */
export function BoardView(props: BoardViewProps) {
  const { house, board, language, t, selected, armed, preview } = props;
  const modules = modulesOn(house, board.id);
  const problems = new Set(
    props.readOnly ? [] : modules.filter((m) => partProblems(house, m).length > 0).map((m) => m.id),
  );
  const dragged =
    preview?.what.type === "move"
      ? modules.find((m) => preview.what.type === "move" && m.id === preview.what.moduleId)
      : undefined;
  const ghostText =
    preview?.what.type === "kind"
      ? t(`fuse.short.${preview.what.kind}`)
      : dragged
        ? moduleLabel(house, dragged) || kindName(dragged.kind, t)
        : "";

  // In a three-phase house each single- or two-phase part shows its phase.
  const showPhases = isThreePhase(house);
  const fieldCount = Math.max(...board.rows.map((_, r) => fieldOf(board, r))) + 1;
  /** The rows of one field, as indices into board.rows, top to bottom. */
  const rowsOf = (field: number) =>
    board.rows.flatMap((_, r) => (fieldOf(board, r) === field ? [r] : []));

  const moveBy = (module: BoardModule, dRow: number, dSlot: number) => {
    const target = stepTarget(house, board, module, dRow, dSlot);
    if (target && !props.readOnly) props.onPlace(target, { type: "move", moduleId: module.id });
  };

  return (
    <div
      class={`fuse-box__board${props.readOnly ? " fuse-box__board--view" : ""}${fieldCount > 1 ? " fuse-box__board--fields" : ""}${armed ? " fuse-box__board--armed" : ""}${props.lit && props.lit.size > 0 ? " fuse-box__board--lit" : ""}`}
      aria-label={localize(board.name, language)}
      role="group"
    >
      {Array.from({ length: fieldCount }, (_, field) => {
        const rails = rowsOf(field).map((r, inField) => {
          const row = board.rows[r] ?? { modules: 0 };
          const inRow = modules.filter((m) => m.row === r);
          const taken = new Set(
            inRow.flatMap((m) => Array.from({ length: m.width }, (_, i) => m.slot + i)),
          );
          const target = preview?.target?.row === r ? preview.target : undefined;
          // The "+" sits on the first free place after the last part of the row (#654).
          const end = Math.max(0, ...inRow.map((m) => m.slot + m.width));
          const next = props.onAdd && !armed && end < row.modules ? end : undefined;
          return (
            <div
              key={r}
              class="fuse-box__rail"
              data-rail={r}
              data-modules={row.modules}
              style={{
                gridTemplateColumns: `repeat(${String(row.modules)}, minmax(var(--fuse-slot), 1fr))`,
              }}
              role="group"
              aria-label={t("fuse.row", { row: inField + 1, modules: row.modules })}
            >
              {Array.from({ length: row.modules }, (_, slot) =>
                taken.has(slot) ? null : (
                  <button
                    key={`free-${String(slot)}`}
                    type="button"
                    class={`fuse-box__free${slot === next ? " fuse-box__free--next" : ""}`}
                    style={{ gridColumn: `${String(slot + 1)} / span 1`, gridRow: "1" }}
                    aria-label={
                      slot === next
                        ? t("fuse.addHere", { row: inField + 1, slot: slot + 1 })
                        : t("fuse.free", { row: inField + 1, slot: slot + 1 })
                    }
                    tabIndex={armed || slot === next ? 0 : -1}
                    onClick={(event) => {
                      if (armed) props.onPlace({ row: r, slot }, armed);
                      else if (slot === next) {
                        const box = event.currentTarget.getBoundingClientRect();
                        props.onAdd?.({ row: r, slot }, { x: box.right + 4, y: box.top });
                      }
                    }}
                  >
                    {slot === next && <span aria-hidden="true">+</span>}
                  </button>
                ),
              )}
              {target && (
                <div
                  class={`fuse-box__target ${target.ok ? "" : "fuse-box__target--no"}`}
                  style={{
                    gridColumn: `${String(target.slot + 1)} / span ${String(preview?.width ?? 1)}`,
                    gridRow: "1",
                  }}
                  aria-hidden="true"
                />
              )}
              {inRow.map((m) => {
                const label = moduleLabel(house, m);
                const rating = ratingText(m);
                const isDragged = dragged?.id === m.id;
                const phases = showPhases ? linePhasesOf(house, m) : undefined;
                return (
                  <button
                    key={m.id}
                    type="button"
                    class={`fuse-box__module fuse-box__module--${m.kind}${isDragged ? " fuse-box__module--dragged" : ""}${m.width === 1 ? " fuse-box__module--narrow" : ""}${props.related?.has(m.id) ? " fuse-box__module--related" : ""}${props.lit?.has(m.id) ? " fuse-box__module--lit" : ""}`}
                    style={{
                      gridColumn: `${String(m.slot + 1)} / span ${String(m.width)}`,
                      gridRow: "1",
                      "--w": String(m.width),
                    }}
                    data-group={kindGroup(m.kind)}
                    onPointerEnter={(event) => {
                      if (event.pointerType === "mouse") props.onHover?.(m.id);
                    }}
                    onPointerLeave={() => {
                      props.onHover?.(undefined);
                    }}
                    data-module={m.id}
                    aria-pressed={selected === m.id}
                    aria-describedby={
                      selected === m.id && !props.readOnly ? "fuse-keys" : undefined
                    }
                    onPointerDown={(event) => {
                      props.onDragStart(event, { type: "move", moduleId: m.id }, m.width);
                    }}
                    onClick={() => {
                      props.onSelect(selected === m.id ? undefined : m.id);
                    }}
                    onContextMenu={(event) => {
                      if (!props.onMenu) return;
                      event.preventDefault();
                      props.onMenu(m.id, { x: event.clientX, y: event.clientY });
                    }}
                    onKeyDown={(event) => {
                      if (
                        props.onMenu &&
                        (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
                      ) {
                        event.preventDefault();
                        const box = event.currentTarget.getBoundingClientRect();
                        props.onMenu(m.id, { x: box.left + box.width / 2, y: box.bottom });
                        return;
                      }
                      const step: Record<string, [number, number]> = {
                        ArrowLeft: [0, -1],
                        ArrowRight: [0, 1],
                        ArrowUp: [-1, 0],
                        ArrowDown: [1, 0],
                      };
                      const by = step[event.key];
                      if (by && selected === m.id) {
                        event.preventDefault();
                        moveBy(m, by[0], by[1]);
                      } else if (event.key === "Escape") props.onSelect(undefined);
                    }}
                  >
                    <span class="fuse-box__label">{label}</span>
                    {problems.has(m.id) && (
                      <span class="fuse-box__problem" title={t("fuse.checkThis")}>
                        <span aria-hidden="true">!</span>
                        <span class="visually-hidden">{t("fuse.checkThis")}</span>
                      </span>
                    )}
                    <span class="fuse-box__lever" aria-hidden="true" />
                    {phases && phases.phases.length < 3 && <PhaseTag phases={phases.phases} />}
                    {m.kind === "distribution_block" && (
                      // One block per pole, the main line in at the top, the outlets below.
                      <span class="fuse-box__poles" aria-hidden="true">
                        {Array.from({ length: m.poles ?? 3 }, (_, p) => (
                          <span key={p} class="fuse-box__pole">
                            {Array.from({ length: 8 }, (_, s) => (
                              <span key={s} class="fuse-box__pole-screw" />
                            ))}
                          </span>
                        ))}
                      </span>
                    )}
                    {m.kind === "terminals" && m.clamps && m.clamps.length > 0 && (
                      // The terminals in their colours, as they sit on the rail.
                      <span class="fuse-box__clamps" aria-hidden="true">
                        {m.clamps.map((c, i) => (
                          <span
                            key={i}
                            class={`fuse-box__clamp-dot fuse-box__clamp--${c.startsWith("L") ? "l" : c.toLowerCase()}`}
                          />
                        ))}
                      </span>
                    )}
                    {/* The kind is read out; on the module the rating says enough. */}
                    {rating ? (
                      <>
                        <span class="visually-hidden">{kindName(m.kind, t)}</span>
                        <span class="fuse-box__rating">{rating}</span>
                      </>
                    ) : (
                      <span class="fuse-box__rating">{kindName(m.kind, t)}</span>
                    )}
                    {m.name && <span class="fuse-box__name">{localize(m.name, language)}</span>}
                  </button>
                );
              })}
            </div>
          );
        });
        const addRow = props.onAddRow && !armed && (
          <button
            key={`add-row-${String(field)}`}
            type="button"
            class="fuse-box__add-row"
            onClick={() => {
              props.onAddRow?.(field);
            }}
          >
            <span aria-hidden="true">+ </span>
            {t("fuse.addRow")}
          </button>
        );
        return fieldCount > 1 ? (
          <div
            key={field}
            class="fuse-box__field-column"
            role="group"
            aria-label={t("fuse.field", { field: field + 1 })}
          >
            {rails}
            {addRow}
          </div>
        ) : (
          <Fragment key={field}>
            {rails}
            {addRow}
          </Fragment>
        );
      })}
      {selected && !props.readOnly && (
        <p id="fuse-keys" class="visually-hidden">
          {t("fuse.keys")}
        </p>
      )}
      {preview && (
        <div
          class={`fuse-box__ghost fuse-box__ghost--${preview.what.type === "kind" ? preview.what.kind : "move"}`}
          style={{ left: `${String(preview.x)}px`, top: `${String(preview.y)}px` }}
          aria-hidden="true"
        >
          {ghostText}
        </div>
      )}
    </div>
  );
}
