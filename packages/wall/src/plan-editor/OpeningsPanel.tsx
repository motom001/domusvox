import {
  addOpeningToWall,
  deleteOpening,
  MIN_OPENING,
  openingPlace,
  placeOpeningInWall,
  wallLength,
  type House,
  type Opening,
  type OpeningKind,
  type Point,
  type Wall,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { MessageKey, Translate } from "../i18n/index.ts";
import { endNames } from "./words.ts";

/** How far one press moves a door or window along its wall, in metres. */
const STEP = 0.1;

const KIND_KEY: Record<OpeningKind, MessageKey> = {
  door: "edit.door",
  window: "edit.window",
  opening: "edit.opening",
};

/** The unit vector from a wall's start to its end. */
export function wallDirection(wall: Wall): Point {
  const length = wallLength(wall) || 1;
  return { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
}

/** Arrow keys as directions on the plan, north up. */
const ARROWS: Readonly<Record<string, Point>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

export interface OpeningsPanelProps {
  readonly house: House;
  readonly wall: Wall;
  readonly selected: string | undefined;
  readonly t: Translate;
  readonly number: (n: number) => string;
  readonly onSelect: (openingId: string | undefined) => void;
  readonly onChange: (next: House, said: string) => void;
  readonly onSay: (said: string) => void;
}

/**
 * Doors, windows and openings in the chosen wall (#141): add them, choose
 * one, give its width and its distance from an end, slide it along, delete.
 * Arrow keys on a chosen one slide it along its wall.
 */
export function OpeningsPanel(props: OpeningsPanelProps) {
  const { house, wall, selected, t, number, onSelect, onChange, onSay } = props;
  const metres = (n: number) => t("edit.metres", { value: number(n) });
  const [startName, endName] = endNames(wall);
  const inWall = (house.apartment.openings ?? [])
    .filter((o) => o.wallId === wall.id)
    .map((o) => ({ opening: o, place: openingPlace(house, o.id) }))
    .sort((a, b) => (a.place?.offset ?? 0) - (b.place?.offset ?? 0));

  const name = (o: Opening) => {
    const place = openingPlace(house, o.id);
    const same = inWall.filter((i) => i.opening.kind === o.kind);
    return t("edit.openingName", {
      kind: t(KIND_KEY[o.kind]),
      n: same.findIndex((i) => i.opening.id === o.id) + 1,
      width: metres(place?.width ?? 0),
      distance: metres(place?.offset ?? 0),
      end: t(startName),
    });
  };

  function add(kind: OpeningKind) {
    const { house: next, openingId } = addOpeningToWall(house, wall.id, kind);
    if (!openingId) {
      onSay(t("edit.saidWallTooShortForOpening"));
      return;
    }
    onChange(next, t("edit.saidOpeningAdded", { kind: t(KIND_KEY[kind]) }));
    onSelect(openingId);
  }

  function slide(opening: Opening, by: number) {
    const place = openingPlace(house, opening.id);
    if (!place) return;
    const next = placeOpeningInWall(house, opening.id, { offset: place.offset + by });
    const moved = openingPlace(next, opening.id);
    if (!moved || Math.abs(moved.offset - place.offset) < 0.001) {
      onSay(t("edit.saidOpeningAtEnd"));
      return;
    }
    onChange(
      next,
      t("edit.saidOpeningMoved", {
        distance: metres(Math.abs(by)),
        end: t(by < 0 ? startName : endName),
      }),
    );
  }

  const chosen = inWall.find((i) => i.opening.id === selected);

  return (
    <section class="editor__openings" aria-label={t("edit.openings")}>
      <h4>{t("edit.openingsCount", { count: inWall.length })}</h4>
      <div class="toolbar">
        {(["door", "window"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => {
              add(kind);
            }}
          >
            {t(kind === "door" ? "edit.addDoor" : "edit.addWindow")}
          </button>
        ))}
      </div>
      {inWall.length > 0 && (
        <ul class="editor__list">
          {inWall.map(({ opening }) => (
            <li key={opening.id}>
              <button
                type="button"
                aria-pressed={opening.id === selected}
                onClick={() => {
                  onSelect(opening.id === selected ? undefined : opening.id);
                }}
                onKeyDown={(event) => {
                  if (opening.id !== selected) return;
                  const arrow = ARROWS[event.key];
                  if (arrow) {
                    const along = arrow.x * wallDirection(wall).x + arrow.y * wallDirection(wall).y;
                    if (Math.abs(along) < 0.3) return;
                    event.preventDefault();
                    slide(opening, Math.sign(along) * (event.shiftKey ? STEP / 10 : STEP));
                  } else if (event.key === "Delete" || event.key === "Backspace") {
                    event.preventDefault();
                    onChange(deleteOpening(house, opening.id), t("edit.saidOpeningDeleted"));
                    onSelect(undefined);
                  }
                }}
              >
                {name(opening)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen?.place && (
        <OpeningForm
          key={`${chosen.opening.id}-${chosen.place.offset}-${chosen.place.width}`}
          opening={chosen.opening}
          offset={chosen.place.offset}
          width={chosen.place.width}
          wallLength={wallLength(wall)}
          startName={t(startName)}
          endName={t(endName)}
          t={t}
          number={number}
          onPlace={(place) => {
            const next = placeOpeningInWall(house, chosen.opening.id, place);
            if (next === house) onSay(t("edit.saidOpeningTooWide"));
            else onChange(next, t("edit.saidOpeningPlaced"));
          }}
          onSlide={(by) => {
            slide(chosen.opening, by);
          }}
          onDelete={() => {
            onChange(deleteOpening(house, chosen.opening.id), t("edit.saidOpeningDeleted"));
            onSelect(undefined);
          }}
        />
      )}
    </section>
  );
}

const parse = (value: string) => Number(value.replace(",", ".").trim());

function OpeningForm(props: {
  opening: Opening;
  offset: number;
  width: number;
  wallLength: number;
  startName: string;
  endName: string;
  t: Translate;
  number: (n: number) => string;
  onPlace: (place: { offset: number; width: number }) => void;
  onSlide: (by: number) => void;
  onDelete: () => void;
}) {
  const { t, number, startName, endName } = props;
  const [width, setWidth] = useState(number(props.width));
  const [offset, setOffset] = useState(number(props.offset));
  const w = parse(width);
  const o = parse(offset);
  const widthOk = Number.isFinite(w) && w >= MIN_OPENING && w <= props.wallLength;
  const offsetOk =
    Number.isFinite(o) && o >= 0 && o + (widthOk ? w : props.width) <= props.wallLength + 0.001;

  return (
    <div class="editor__opening-form">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (widthOk && offsetOk) props.onPlace({ offset: o, width: w });
        }}
      >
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
          {t("edit.openingOffset", { end: startName })}
          <input
            inputMode="decimal"
            value={offset}
            aria-invalid={!offsetOk}
            onInput={(event) => {
              setOffset(event.currentTarget.value);
            }}
          />
        </label>
        <button type="submit" disabled={!widthOk || !offsetOk}>
          {t("edit.openingApply")}
        </button>
      </form>
      <div class="editor__move" role="group" aria-label={t("edit.openingSlide")}>
        <button
          type="button"
          onClick={() => {
            props.onSlide(-STEP);
          }}
        >
          {t("edit.towards", { end: startName })}
        </button>
        <button
          type="button"
          onClick={() => {
            props.onSlide(STEP);
          }}
        >
          {t("edit.towards", { end: endName })}
        </button>
      </div>
      <button type="button" class="editor__delete" onClick={props.onDelete}>
        {t(props.opening.kind === "door" ? "edit.deleteDoor" : "edit.deleteWindow")}
      </button>
    </div>
  );
}
