import {
  localize,
  moduleLabel,
  modulesOn,
  type DistributionBoard,
  type House,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { partProblems } from "./checks.ts";
import { kindGroup, placeIn } from "./group.ts";
import { kindName, moduleText, ratingText } from "./texts.ts";

/**
 * The box as a plain list, row by row (#654): label, what it is for, a mark
 * when something looks wrong, and its rating. A tap chooses the part, as in
 * the box. A colour, "to check" or a room above narrows the list.
 */
export function BoardList({
  house,
  board,
  language,
  t,
  selected,
  picked,
  readOnly = false,
  onSelect,
}: {
  readonly house: House;
  readonly board: DistributionBoard;
  readonly language: Language;
  readonly t: Translate;
  readonly selected: string | undefined;
  readonly picked: ReadonlySet<string> | undefined;
  readonly readOnly?: boolean;
  readonly onSelect: (id: string | undefined) => void;
}) {
  const all = modulesOn(house, board.id).filter((m) => m.kind !== "blank");
  const shown = picked ? all.filter((m) => picked.has(m.id)) : all;
  if (shown.length === 0) return <p class="note">{t("fuse.listEmpty")}</p>;
  return (
    <div class="fuse-box__list-view">
      {board.rows.map((row, r) => {
        const inRow = shown.filter((m) => m.row === r);
        if (inRow.length === 0) return null;
        const first = inRow[0];
        const place = first ? placeIn(board, first) : undefined;
        const taken = modulesOn(house, board.id)
          .filter((m) => m.row === r)
          .reduce((n, m) => n + m.width, 0);
        const title =
          place && place.fields > 1
            ? `${t("fuse.field", { field: place.field })} · ${t("fuse.listRow", { row: place.row })}`
            : t("fuse.listRow", { row: place?.row ?? r + 1 });
        return (
          <section key={r} class="fuse-box__list-row" aria-label={title}>
            <h3>
              {title} <small>{t("fuse.listRowTaken", { taken, places: row.modules })}</small>
            </h3>
            <ul>
              {inRow.map((m) => {
                const label = moduleLabel(house, m);
                const problems = readOnly ? [] : partProblems(house, m);
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      aria-pressed={selected === m.id}
                      aria-label={moduleText(house, m, t, language)}
                      onClick={() => {
                        onSelect(selected === m.id ? undefined : m.id);
                      }}
                    >
                      <span class="part-card__chip" data-group={kindGroup(m.kind)}>
                        <span class="part-card__dot" aria-hidden="true" />
                        {label || "–"}
                      </span>
                      <span class="fuse-box__list-name">
                        {m.name ? localize(m.name, language) : kindName(m.kind, t)}
                      </span>
                      {problems.length > 0 && (
                        <span class="fuse-box__list-warn" title={t("fuse.checkThis")}>
                          !
                        </span>
                      )}
                      <span class="fuse-box__list-rating">{ratingText(m)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
