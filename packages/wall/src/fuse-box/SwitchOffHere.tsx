import {
  breakersFor,
  electricalOf,
  localize,
  placeOf,
  type BoardModule,
  type House,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { partText } from "./CircuitsPanel.tsx";
import { feedParts } from "./parts.ts";
import { moduleText } from "./texts.ts";

/** "F5, Circuit breaker B16 · Hallway board, row 2, 4th from the left". */
export function breakerWhere(
  house: House,
  module: BoardModule,
  language: Language,
  t: Translate,
): string {
  const board = electricalOf(house).boards.find((b) => b.id === module.boardId);
  const place = placeOf(house, module);
  const where = !place
    ? ""
    : place.fields > 1
      ? t("switchOff.placeField", { field: place.field, row: place.row, n: place.fromLeft })
      : t("switchOff.place", { row: place.row, n: place.fromLeft });
  return [
    moduleText(house, module, t, language),
    [board ? localize(board.name, language) : "", where].filter(Boolean).join(", "),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Which breaker switches this off (#460): for the room and each socket,
 * light, switch and appliance in it, the breaker and where it sits in the
 * box, so Renate can change a lamp safely. A smart switch never counts as off.
 * Only shown once a fuse box is entered.
 */
export function SwitchOffHere({
  house,
  roomId,
  language,
  t,
}: {
  readonly house: House;
  readonly roomId: string;
  readonly language: Language;
  readonly t: Translate;
}) {
  const boards = electricalOf(house).boards;
  if (boards.length === 0) return null;
  const rows = feedParts(house, language)
    .filter((p) => p.roomId === roomId)
    .map((part) => ({ part, breakers: breakersFor(house, part.id) }))
    .filter((r) => r.breakers.length > 0);
  const board = rows[0]?.breakers[0]?.boardId ?? boards[0]?.id;
  return (
    <section class="switch-off" aria-labelledby={`switch-off-${roomId}`}>
      <h3 id={`switch-off-${roomId}`}>{t("switchOff.heading")}</h3>
      {rows.length === 0 ? (
        <p>{t("switchOff.nothing")}</p>
      ) : (
        <>
          <p>{t("switchOff.intro")}</p>
          <ul class="switch-off__list">
            {rows.map(({ part, breakers }) => (
              <li key={part.id}>
                <strong>{partText(part, t)}</strong>
                {breakers.map((m) => (
                  <span key={m.id}>{breakerWhere(house, m, language, t)}</span>
                ))}
              </li>
            ))}
          </ul>
        </>
      )}
      {board && (
        <a href={`./fuse-box.html?home&board=${encodeURIComponent(board)}`}>
          {t("switchOff.showBox")}
        </a>
      )}
    </section>
  );
}
