import {
  electricalOf,
  localize,
  modulesOn,
  upstreamOf,
  type BoardModule,
  type DistributionBoard,
  type House,
} from "@domusvox/core";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import {
  KIND_GROUPS,
  below,
  boardFigures,
  kindGroup,
  litBy,
  roomsSupplied,
  sameSpot,
  type KindGroup,
  type Spot,
  tagsOn,
} from "./group.ts";
import { moduleText } from "./texts.ts";

export const groupName = (group: KindGroup, t: Translate) => t(`fuse.group.${group}` as MessageKey);

/**
 * The top of the box (#654): a few figures and the colours of the parts. A
 * colour, pointed at or tapped, lights all parts of that family in the box;
 * "to check" lights the parts with a warning.
 */
export function BoardOverview({
  house,
  board,
  t,
  pinned,
  readOnly = false,
  language,
  onHover,
  onPin,
}: {
  readonly house: House;
  readonly board: DistributionBoard;
  readonly t: Translate;
  /** The family or the warnings lit by a tap, until tapped again. */
  readonly pinned: Spot | undefined;
  readonly readOnly?: boolean;
  readonly language: Language;
  readonly onHover: (spot: Spot | undefined) => void;
  readonly onPin: (spot: Spot | undefined) => void;
}) {
  const figures = boardFigures(house, board);
  const tags = tagsOn(house, board.id);
  const present = new Set(modulesOn(house, board.id).map((m) => kindGroup(m.kind)));
  const toggle = (spot: Spot) => {
    onPin(sameSpot(pinned, spot) ? undefined : spot);
  };
  const hover = (spot: Spot | undefined) => ({
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === "mouse") onHover(spot);
    },
    onPointerLeave: () => {
      onHover(undefined);
    },
  });
  const problems: Spot = { type: "problems" };
  return (
    <div class="fuse-box__overview">
      <dl class="fuse-box__figures" aria-label={t("fuse.figures")}>
        <div>
          <dt>{t("fuse.fig.circuits")}</dt>
          <dd>{figures.circuits}</dd>
        </div>
        <div>
          <dt>{t("fuse.fig.rcds")}</dt>
          <dd>{figures.rcds}</dd>
        </div>
        <div>
          <dt>{t("fuse.fig.places")}</dt>
          <dd>
            {figures.taken}
            <small>/{figures.places}</small>
          </dd>
        </div>
        {!readOnly && (
          <div class={figures.problems > 0 ? "fuse-box__figure--warn" : undefined}>
            <dt>{t("fuse.fig.problems")}</dt>
            <dd>
              {figures.problems > 0 ? (
                <button
                  type="button"
                  aria-pressed={sameSpot(pinned, problems)}
                  aria-label={`${String(figures.problems)} ${t("fuse.fig.problems")}`}
                  onClick={() => {
                    toggle(problems);
                  }}
                  {...hover(problems)}
                >
                  {figures.problems}
                </button>
              ) : (
                figures.problems
              )}
            </dd>
          </div>
        )}
      </dl>
      <label class="fuse-box__room-filter">
        <span>{tags.length > 0 ? t("fuse.roomOrTag") : t("fuse.roomFilter")}</span>
        <select
          value={
            pinned?.type === "room"
              ? `room:${pinned.roomId}`
              : pinned?.type === "tag"
                ? `tag:${pinned.tag}`
                : ""
          }
          onChange={(event) => {
            const [type, ...rest] = event.currentTarget.value.split(":");
            const value = rest.join(":");
            onPin(
              type === "room"
                ? { type: "room", roomId: value }
                : type === "tag"
                  ? { type: "tag", tag: value }
                  : undefined,
            );
          }}
        >
          <option value="">{t("fuse.allRooms")}</option>
          {tags.length > 0 ? (
            <>
              <optgroup label={t("fuse.roomFilter")}>
                {house.apartment.rooms.map((room) => (
                  <option key={room.id} value={`room:${room.id}`}>
                    {localize(room.name, language)}
                  </option>
                ))}
              </optgroup>
              <optgroup label={t("fuse.more.tags")}>
                {tags.map((tag) => (
                  <option key={tag} value={`tag:${tag}`}>
                    {tag}
                  </option>
                ))}
              </optgroup>
            </>
          ) : (
            house.apartment.rooms.map((room) => (
              <option key={room.id} value={`room:${room.id}`}>
                {localize(room.name, language)}
              </option>
            ))
          )}
        </select>
      </label>
      <div class="fuse-box__key" role="group" aria-label={t("fuse.key")}>
        {KIND_GROUPS.map((group) => {
          const spot: Spot = { type: "group", group };
          return (
            <button
              key={group}
              type="button"
              class="fuse-box__key-item"
              data-group={group}
              data-absent={present.has(group) ? undefined : "true"}
              aria-pressed={sameSpot(pinned, spot)}
              onClick={() => {
                toggle(spot);
              }}
              {...hover(spot)}
            >
              <span class="fuse-box__key-dot" aria-hidden="true" />
              {groupName(group, t)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The lit part in one line under the box: what it hangs on, what hangs on
 * it, and the rooms it supplies. Empty when nothing is lit.
 */
export function litText(
  house: House,
  id: string | undefined,
  language: Language,
  t: Translate,
): string {
  const module = electricalOf(house).modules.find((m) => m.id === id);
  if (!module) return "";
  const name = (m: BoardModule) => moduleText(house, m, t, language);
  const up = upstreamOf(house, module.id);
  const down = below(house, module.id);
  const rooms = roomsSupplied(house, module.id, language).map((r) => {
    const room = house.apartment.rooms.find((x) => x.id === r);
    return room ? localize(room.name, language) : r;
  });
  return [
    name(module),
    up.length > 0 ? t("fuse.litUp", { list: up.map(name).join(" ← ") }) : "",
    down.length > 0 ? t("fuse.litDown", { list: down.map(name).join("; ") }) : "",
    rooms.length > 0 ? t("fuse.litRooms", { list: rooms.join(", ") }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The figures and colours over the box, the box, and the line under it, with
 * what is lit (#654): the part under the mouse first, then a tapped colour,
 * then the chosen part; nothing while a part is being placed or assigned.
 * The lit state lives here, so pointing at the box redraws only the box and
 * never the form beside it.
 */
export function LitBox({
  house,
  board,
  language,
  t,
  chosen,
  quiet,
  readOnly = false,
  children,
}: {
  readonly house: House;
  readonly board: DistributionBoard;
  readonly language: Language;
  readonly t: Translate;
  readonly chosen: string | undefined;
  /** Placing, assigning or showing an outage: the box shows that instead. */
  readonly quiet: boolean;
  readonly readOnly?: boolean;
  readonly children: (
    lit: ReadonlySet<string>,
    onHover: (id: string | undefined) => void,
    /** What a tapped colour, "to check" or a room picks out; undefined: everything. */
    picked: ReadonlySet<string> | undefined,
  ) => ComponentChildren;
}) {
  const [hover, setHover] = useState<Spot | undefined>();
  const [pinned, setPinned] = useState<Spot | undefined>();
  const spot: Spot | undefined = quiet
    ? undefined
    : (hover ?? pinned ?? (chosen ? { type: "part", id: chosen } : undefined));
  const lit = litBy(house, board.id, spot);
  return (
    <>
      <BoardOverview
        house={house}
        board={board}
        t={t}
        pinned={pinned}
        readOnly={readOnly}
        language={language}
        onHover={setHover}
        onPin={setPinned}
      />
      {children(
        lit,
        (id) => {
          setHover(id ? { type: "part", id } : undefined);
        },
        pinned ? litBy(house, board.id, pinned) : undefined,
      )}
      <p class="fuse-box__lit-text" aria-hidden="true">
        {spot?.type === "part" ? litText(house, spot.id, language, t) : "\u00a0"}
      </p>
    </>
  );
}
