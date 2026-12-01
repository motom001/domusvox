import { localize, ROOM_USES, type House, type Room, type RoomUse } from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";

/** Gives a room a new name, in every language at once (the person's own word). */
export function renameRoom(house: House, roomId: string, name: string): House {
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: house.apartment.rooms.map((r) => (r.id === roomId ? { ...r, name } : r)),
    },
  };
}

/**
 * The rooms on the floor with their names and uses to change (#142, #163) and
 * a button to remove each (#155); a name is kept when the field is left.
 */
export function RoomNames({
  rooms,
  language,
  t,
  useKey,
  onUse,
  onRename,
  onRemove,
  selected,
  onChoose,
}: {
  rooms: readonly Room[];
  language: Language;
  t: Translate;
  useKey: Record<RoomUse, MessageKey>;
  onUse: (roomId: string, use: RoomUse) => void;
  onRename: (roomId: string, name: string) => void;
  onRemove: (roomId: string) => void;
  selected?: string | undefined;
  /** Opens the room's size and place, also from the keyboard (#179). */
  onChoose: (roomId: string) => void;
}) {
  return (
    <section class="editor__rooms" aria-labelledby="editor-rooms">
      <h2 id="editor-rooms">{t("edit.rooms", { count: rooms.length })}</h2>
      <ul class="editor__room-list">
        {rooms.map((room, i) => {
          const name = localize(room.name, language);
          return (
            <li key={`${room.id}-${name}`}>
              <label>
                <span class="visually-hidden">{t("edit.roomName", { n: i + 1 })}</span>
                <input
                  defaultValue={name}
                  onChange={(event) => {
                    const value = event.currentTarget.value.trim();
                    if (value && value !== name) onRename(room.id, value);
                  }}
                />
              </label>
              <label>
                <span class="visually-hidden">{t("edit.roomUseOf", { name })}</span>
                <select
                  value={room.use ?? ""}
                  onChange={(event) => {
                    const use = event.currentTarget.value;
                    if (use) onUse(room.id, use as RoomUse);
                  }}
                >
                  {!room.use && <option value="">{t("edit.useUnknown")}</option>}
                  {ROOM_USES.map((use) => (
                    <option key={use} value={use}>
                      {t(useKey[use])}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                aria-pressed={room.id === selected}
                aria-label={t("edit.roomChangeNamed", { name })}
                onClick={() => {
                  onChoose(room.id);
                }}
              >
                {t("edit.roomChange")}
              </button>
              <button
                type="button"
                class="editor__delete"
                aria-label={t("edit.removeRoomNamed", { name })}
                onClick={() => {
                  onRemove(room.id);
                }}
              >
                {t("edit.removeRoom")}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
