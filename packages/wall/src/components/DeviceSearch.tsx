import {
  localize,
  type Command,
  type Device,
  type DeviceStates,
  type Floor,
  type House,
} from "@domusvox/core";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import {
  findDevices,
  isAsking,
  searchKinds,
  searchPlaces,
  type SearchKind,
  type SearchPlace,
} from "../search.ts";
import { DeviceControl } from "./DeviceControl.tsx";

export interface DeviceSearchProps {
  readonly house: House;
  /** Floors in the order people walk the house. */
  readonly floors: readonly Floor[];
  readonly states: DeviceStates;
  readonly language: Language;
  readonly t: Translate;
  readonly onCommand: (device: Device, command: Command) => void;
  /** The rooms with results, to light them up in the work area; empty when nothing is asked. */
  readonly onFound: (roomIds: ReadonlySet<string>) => void;
}

const samePlace = (a: SearchPlace | undefined, b: SearchPlace) =>
  !!a &&
  ("roomId" in a
    ? "roomId" in b && a.roomId === b.roomId
    : "floorId" in b && a.floorId === b.floorId);

/**
 * Search by finger (#127): a tap into the field shows the kinds of things as
 * chips, the next row asks where (floors and rooms), and the results are listed
 * with their buttons while their rooms light up. Typing works as well.
 */
export function DeviceSearch({
  house,
  floors,
  states,
  language,
  t,
  onCommand,
  onFound,
}: DeviceSearchProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<SearchKind | undefined>(undefined);
  const [place, setPlace] = useState<SearchPlace | undefined>(undefined);
  const field = useRef<HTMLInputElement>(null);

  const kinds = useMemo(() => searchKinds(house), [house]);
  const places = useMemo(() => searchPlaces(house, floors, kind), [house, floors, kind]);
  const asking = isAsking({ kind, place, text });
  const found = useMemo(
    () => (asking ? findDevices(house, floors, { kind, place, text }, language) : []),
    [asking, house, floors, kind, place, text, language],
  );
  const roomKey = found.map((f) => f.room.id).join(" ");
  useEffect(() => {
    onFound(new Set(roomKey ? roomKey.split(" ") : []));
  }, [roomKey, onFound]);

  const close = () => {
    setOpen(false);
    setText("");
    setKind(undefined);
    setPlace(undefined);
    field.current?.focus();
  };
  // Escape closes the search from anywhere in it, and gives the focus back to the field.
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div class="search" role="search">
      <label class="visually-hidden" for="device-search">
        {t("search.label")}
      </label>
      <input
        ref={field}
        id="device-search"
        type="search"
        class="search__field"
        placeholder={t("search.placeholder")}
        value={text}
        autoComplete="off"
        onKeyDown={(e) => {
          // The keyboard opens the chips with the down arrow; Tab passes the field by.
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        onClick={() => {
          setOpen(true);
        }}
        onInput={(e) => {
          setText(e.currentTarget.value);
          setOpen(true);
        }}
      />
      {open && (
        <div id="device-search-panel" class="search__panel">
          {kinds.length > 0 && (
            <div class="search__chips" role="group" aria-label={t("search.what")}>
              {kinds.map((k) => (
                <button
                  key={k}
                  type="button"
                  class="toggle"
                  aria-pressed={kind === k}
                  onClick={() => {
                    setKind(kind === k ? undefined : k);
                    setPlace(undefined);
                  }}
                >
                  {t(`search.kind.${k}`)}
                </button>
              ))}
            </div>
          )}
          {kind && places.length > 0 && (
            <div class="search__chips" role="group" aria-label={t("search.where")}>
              <button
                type="button"
                class="toggle"
                aria-pressed={!place}
                onClick={() => {
                  setPlace(undefined);
                }}
              >
                {t("search.everywhere")}
              </button>
              {places.map(({ floor, rooms }) => (
                <span key={floor.id} class="search__floor">
                  {floors.length > 1 && (
                    <button
                      type="button"
                      class="toggle"
                      aria-pressed={samePlace(place, { floorId: floor.id })}
                      onClick={() => {
                        setPlace({ floorId: floor.id });
                      }}
                    >
                      {localize(floor.name, language)}
                    </button>
                  )}
                  {rooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      class="toggle"
                      aria-pressed={samePlace(place, { roomId: room.id })}
                      onClick={() => {
                        setPlace({ roomId: room.id });
                      }}
                    >
                      {localize(room.name, language)}
                    </button>
                  ))}
                </span>
              ))}
            </div>
          )}
          <p class="search__count" aria-live="polite">
            {asking
              ? found.length
                ? t("search.count", { count: found.length })
                : t("search.none")
              : ""}
          </p>
          {found.length > 0 && (
            <ul class="search__results">
              {found.map(({ device, room }) => (
                <li key={device.id}>
                  <DeviceControl
                    device={device}
                    state={states.get(device.id)}
                    roomName={localize(room.name, language)}
                    language={language}
                    t={t}
                    variant="list"
                    onCommand={onCommand}
                  />
                </li>
              ))}
            </ul>
          )}
          <p class="search__actions">
            <button type="button" onClick={close}>
              {t("search.close")}
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
