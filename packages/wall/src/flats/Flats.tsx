import {
  activeHome,
  localize,
  newZoneId,
  putZone,
  roomsWithoutZone,
  setRoomZone,
  zonesOf,
  type House,
  type Zone,
  type ZoneKind,
} from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";

export const KIND_KEY: Record<ZoneKind, MessageKey> = {
  flat: "flats.kind.flat",
  shared: "flats.kind.shared",
  other: "flats.kind.other",
};
const KINDS: readonly ZoneKind[] = ["flat", "shared", "other"];

/** Flats and shared zones exclude each other: a room is in at most one of them. */
const isPartition = (zone: Zone) => zone.kind !== "other";

/**
 * Workbench → Flats (#499, D65): rooms grouped into flats, also across
 * floors, and what the flats share. A detached house needs none of it; the
 * page says so and offers to start. Rights per flat are given in Tablets.
 */
export function Flats({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const open = activeHome(useMemo(loadHomes, []));
  const [house, setHouse] = useState<House | undefined>(() => {
    const own = loadOwnHouse();
    return own.kind === "mine" ? own.house : undefined;
  });
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ZoneKind>("flat");
  const [removing, setRemoving] = useState<string | undefined>();

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.flats"), open?.name ?? null);
  }, [language, t, open?.name]);

  const save = (next: House) => {
    saveSetup({ ...loadSetup(), house: next }, "zones");
    setHouse(next);
  };

  const zones = house ? zonesOf(house) : [];
  const loose = house ? roomsWithoutZone(house) : [];
  const zoneName = (zone: Zone) => localize(zone.name, language);

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="flats" t={t}>
        <div class="tablets flats">
          <h1>{t("flats.title")}</h1>
          <p>{t("flats.intro")}</p>
          {!house && <p class="note">{t("flats.noHouse")}</p>}
          {house && zones.length === 0 && <p class="note">{t("flats.none")}</p>}

          {house && (
            <form
              class="tablets__form flats__add"
              aria-label={t("flats.add")}
              onSubmit={(event) => {
                event.preventDefault();
                const clean = name.replace(/\s+/gu, " ").trim().slice(0, 60);
                if (!clean) return;
                const zone: Zone = {
                  id: newZoneId(house, kind),
                  name: clean,
                  kind,
                  roomIds: [],
                };
                save(putZone(house, zone.id, zone));
                setName("");
                setMessage(t("flats.added", { name: clean }));
              }}
            >
              <label>
                {t("flats.name")}
                <input
                  value={name}
                  required
                  maxLength={60}
                  placeholder={t(kind === "flat" ? "flats.namePlaceholder" : "flats.sharedName")}
                  onInput={(e) => {
                    setName(e.currentTarget.value);
                  }}
                />
              </label>
              <label>
                {t("flats.kind")}
                <select
                  value={kind}
                  onChange={(e) => {
                    setKind(e.currentTarget.value as ZoneKind);
                  }}
                >
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(KIND_KEY[k])}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" class="primary">
                {t("flats.add")}
              </button>
            </form>
          )}

          {house &&
            zones.map((zone) => (
              <section key={zone.id} class="flats__zone" aria-labelledby={`zone-${zone.id}`}>
                <h2 id={`zone-${zone.id}`}>
                  {zoneName(zone)} <span class="tablets__self">· {t(KIND_KEY[zone.kind])}</span>
                </h2>
                <RoomChoice
                  house={house}
                  zone={zone}
                  language={language}
                  t={t}
                  onChange={(roomId, inZone) => {
                    save(setRoomZone(house, zone.id, roomId, inZone));
                    const room = house.apartment.rooms.find((r) => r.id === roomId);
                    const roomName = room ? localize(room.name, language) : roomId;
                    setMessage(
                      t(inZone ? "flats.roomIn" : "flats.roomOut", {
                        room: roomName,
                        name: zoneName(zone),
                      }),
                    );
                  }}
                />
                <div class="homes__row-actions">
                  {removing === zone.id ? (
                    <>
                      <span>{t("flats.removeAsk", { name: zoneName(zone) })}</span>
                      <button
                        type="button"
                        class="primary"
                        onClick={() => {
                          setRemoving(undefined);
                          save(putZone(house, zone.id, undefined));
                          setMessage(t("flats.removed", { name: zoneName(zone) }));
                        }}
                      >
                        {t("flats.removeYes")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRemoving(undefined);
                        }}
                      >
                        {t("tablets.keep")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setRemoving(zone.id);
                      }}
                    >
                      {t("flats.remove", { name: zoneName(zone) })}
                    </button>
                  )}
                </div>
              </section>
            ))}

          {loose.length > 0 && (
            <section class="flats__zone" aria-labelledby="flats-loose">
              <h2 id="flats-loose">{t("flats.loose")}</h2>
              <p class="note">{t("flats.looseHint")}</p>
              <ul>
                {loose.map((room) => (
                  <li key={room.id}>{localize(room.name, language)}</li>
                ))}
              </ul>
            </section>
          )}

          {zones.length > 0 && (
            <p>
              {t("flats.rightsHint")} <a href="./tablets.html">{t("view.tablets")}</a>
            </p>
          )}
          <p role="status" class={message ? "result result--info" : "visually-hidden"}>
            {message}
          </p>
        </div>
      </Workspace>
    </>
  );
}

/** The rooms of the house by floor, each with a box: in this zone or not. */
function RoomChoice({
  house,
  zone,
  language,
  t,
  onChange,
}: {
  readonly house: House;
  readonly zone: Zone;
  readonly language: Language;
  readonly t: Translate;
  readonly onChange: (roomId: string, inZone: boolean) => void;
}) {
  const others = zonesOf(house).filter((z) => z.id !== zone.id && isPartition(z));
  return (
    <>
      {house.building.floors.map((floor) => {
        const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
        if (rooms.length === 0) return null;
        return (
          <fieldset key={floor.id} class="tablets__roles flats__floor">
            <legend>{localize(floor.name, language)}</legend>
            {rooms.map((room) => {
              const elsewhere = isPartition(zone)
                ? others.find((z) => z.roomIds.includes(room.id))
                : undefined;
              return (
                <label key={room.id} class="tablets__role">
                  <input
                    type="checkbox"
                    checked={zone.roomIds.includes(room.id)}
                    onChange={(e) => {
                      onChange(room.id, e.currentTarget.checked);
                    }}
                  />
                  <span>
                    {localize(room.name, language)}
                    {elsewhere && (
                      <span class="tablets__self">
                        {" "}
                        · {t("flats.inOther", { name: localize(elsewhere.name, language) })}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </fieldset>
        );
      })}
    </>
  );
}
