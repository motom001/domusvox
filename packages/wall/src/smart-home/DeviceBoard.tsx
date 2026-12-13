import { countsBeforeLeaving, localize, type DeviceStates, type House } from "@domusvox/core";
import { placeDevice, suggestedRoom } from "@domusvox/homey";
import type { HubDevice } from "@domusvox/hub";
import { useState } from "preact/hooks";
import { deviceIcons, stateLabel } from "../components/DeviceControl.tsx";
import type { Names } from "../components/element-names.ts";
import { Icon } from "../components/Icon.tsx";
import { FILTER_FROM_ROWS, matchesFilter, TableFilter } from "../components/SortableTable.tsx";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import {
  boardFloors,
  byZone,
  floorOfRoom,
  KIND_KEY,
  partLabels,
  placeMany,
  readyPlace,
  showDevice,
  type BoardFloor,
} from "./board.ts";
import { partsInRoom } from "./parts.ts";

interface BoardProps {
  readonly house: House;
  readonly devices: readonly HubDevice[];
  readonly states: DeviceStates;
  /** The system a device comes from, "Homey" or "Home Assistant". */
  readonly sourceName: (device: HubDevice) => string;
  readonly t: Translate;
  readonly language: Language;
  readonly names: Names;
  readonly onSave: (house: House) => void;
}

/** What the last placing changed, to say so and to undo it. */
interface Done {
  readonly text: string;
  readonly before: House;
}

/**
 * The devices of the smart home where they are in the house (#47): a tab for
 * the devices without a room, where several are ticked and put into a room at
 * once, and a tab per floor with its rooms as cards. A device chosen on a
 * floor opens on the right with its floor, room and what it sits on.
 */
export function DeviceBoard(props: BoardProps) {
  const { house, devices, states, t, language } = props;
  const floors = boardFloors(house, language, t);
  const placedById = new Map(house.household.devices.map((d) => [d.id, d]));
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState(() =>
    devices.some((d) => !placedById.has(d.id)) ? "none" : (floors[0]?.id ?? "none"),
  );
  const [chosen, setChosen] = useState<string | undefined>();
  const [done, setDone] = useState<Done | undefined>();

  const roomName = (roomId: string | undefined) =>
    floors.flatMap((f) => f.rooms).find((r) => r.id === roomId)?.name ?? "";
  const stateOf = (device: HubDevice) =>
    device.kind === "camera"
      ? t("device.camera")
      : stateLabel(states.get(device.id) ?? device.state, language, t);
  const found = devices.filter((d) =>
    matchesFilter(
      [d.name, t(KIND_KEY[d.kind]), ...d.zones, roomName(placedById.get(d.id)?.roomId)].join(" "),
      search,
    ),
  );
  const unplaced = found.filter((d) => !placedById.has(d.id));
  const allUnplaced = devices.filter((d) => !placedById.has(d.id)).length;
  const save = (next: House, text: string) => {
    setDone({ text, before: house });
    props.onSave(next);
  };
  const chosenDevice = devices.find((d) => d.id === chosen);
  const tabs: { id: string; label: string; count: number }[] = [
    { id: "none", label: t("smart.tab.noRoom"), count: allUnplaced },
    ...floors.map((floor) => ({
      id: floor.id,
      label: floor.name,
      count: devices.filter((d) => floorOfRoom(house, placedById.get(d.id)?.roomId) === floor.id)
        .length,
    })),
  ];
  const floor = floors.find((f) => f.id === tab);

  return (
    <section class="smart-home__devices" aria-labelledby="smart-devices">
      <h2 id="smart-devices" class="visually-hidden">
        {t("smart.devices")}
      </h2>
      <div class="smart-home__bar">
        <div class="segmented smart-home__tabs" role="group" aria-label={t("smart.tabs")}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tab === item.id}
              class={item.id === "none" && item.count > 0 ? "smart-home__tab--open" : undefined}
              onClick={() => {
                setTab(item.id);
                setChosen(undefined);
              }}
            >
              {item.label}
              <span class="smart-home__count">{item.count}</span>
            </button>
          ))}
        </div>
        {devices.length >= FILTER_FROM_ROWS && (
          <TableFilter
            value={search}
            onInput={setSearch}
            shown={found.length}
            total={devices.length}
            t={t}
          />
        )}
      </div>
      {done && (
        <p role="status" class="note smart-home__done">
          {done.text}{" "}
          <button
            type="button"
            onClick={() => {
              props.onSave(done.before);
              setDone(undefined);
            }}
          >
            {t("smart.undo")}
          </button>
        </p>
      )}
      {tab === "none" || !floor ? (
        <Sorter {...props} floors={floors} devices={unplaced} save={save} roomName={roomName} />
      ) : (
        <div
          class={chosenDevice ? "smart-home__board smart-home__board--detail" : "smart-home__board"}
        >
          <div class="smart-home__rooms">
            {floor.rooms.map((room) => {
              const inRoom = found
                .filter((d) => placedById.get(d.id)?.roomId === room.id)
                .sort((a, b) => a.name.localeCompare(b.name, language));
              return (
                <section key={room.id} class="smart-home__room" aria-labelledby={`room-${room.id}`}>
                  <h3 id={`room-${room.id}`}>
                    {room.name}
                    <span class="smart-home__count">{inRoom.length}</span>
                  </h3>
                  {inRoom.length === 0 ? (
                    <p class="form-hint">{t("smart.roomEmpty")}</p>
                  ) : (
                    <ul>
                      {inRoom.map((device) => {
                        const placed = placedById.get(device.id);
                        const loose =
                          showDevice(device, placed, "noPart") &&
                          partsInRoom(house, room.id, device.kind).length > 0;
                        return (
                          <li key={device.id}>
                            <button
                              type="button"
                              class="smart-home__device"
                              aria-pressed={chosen === device.id}
                              onClick={() => {
                                setChosen(chosen === device.id ? undefined : device.id);
                              }}
                            >
                              <Icon name={deviceIcons[device.kind]} />
                              <span class="smart-home__name">
                                {device.name}
                                <span class="smart-home__meta">
                                  {stateOf(device)}
                                  {loose ? ` · ${t("smart.onNothing")}` : ""}
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
          {chosenDevice && (
            <DevicePanel
              key={chosenDevice.id}
              {...props}
              device={chosenDevice}
              floors={floors}
              state={stateOf(chosenDevice)}
              onClose={() => {
                setChosen(undefined);
              }}
            />
          )}
        </div>
      )}
    </section>
  );
}

/**
 * The devices without a room (after the sorter mock-up): tick several on the
 * left, then choose floor and room on the right, or drag them onto a room.
 */
function Sorter({
  house,
  devices,
  floors,
  sourceName,
  t,
  language,
  save,
  roomName,
}: BoardProps & {
  readonly floors: readonly BoardFloor[];
  readonly save: (house: House, text: string) => void;
  readonly roomName: (roomId: string | undefined) => string;
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [floorId, setFloorId] = useState(floors[0]?.id);
  const [over, setOver] = useState<string | undefined>();
  const chosen = devices.filter((d) => ticked.has(d.id));
  const suggestion = new Map(
    devices.flatMap((d) => {
      const roomId = suggestedRoom(house, d);
      return roomId ? [[d.id, roomId] as const] : [];
    }),
  );
  const floor = floors.find((f) => f.id === floorId) ?? floors[0];
  const tick = (ids: readonly string[], on: boolean) => {
    setTicked((before) => {
      const next = new Set(before);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };
  const putInto = (roomId: string, list: readonly HubDevice[]) => {
    if (list.length === 0) return;
    const text = t("smart.sort.done", {
      count: list.length,
      name: list[0]?.name ?? "",
      room: roomName(roomId),
    });
    save(
      placeMany(house, list, () => roomId),
      text,
    );
    setTicked(new Set());
  };
  const suggested = chosen.filter((d) => suggestion.has(d.id));

  if (devices.length === 0) return <p class="note">{t("smart.allPlacedNow")}</p>;
  return (
    <div class="smart-home__sorter">
      <div class="smart-home__list">
        {byZone(devices, language).map((group) => (
          <section
            key={group.zone}
            class="smart-home__zone-group"
            aria-label={group.zone || t("smart.sort.noZone")}
          >
            <div class="smart-home__zone-head">
              <h3>{group.zone || t("smart.sort.noZone")}</h3>
              <button
                type="button"
                class="smart-home__link"
                onClick={() => {
                  tick(
                    group.devices.map((d) => d.id),
                    true,
                  );
                }}
              >
                {t("smart.sort.all", { zone: group.zone || t("smart.sort.noZone") })}
              </button>
            </div>
            <ul>
              {group.devices.map((device) => {
                const suggestedId = suggestion.get(device.id);
                return (
                  // Dragging is a shortcut; ticking the box and tapping a room does the same.
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
                  <li
                    key={device.id}
                    class={
                      ticked.has(device.id)
                        ? "smart-home__pick smart-home__pick--on"
                        : "smart-home__pick"
                    }
                    draggable
                    onDragStart={(event) => {
                      const ids = ticked.has(device.id) ? [...ticked] : [device.id];
                      if (!ticked.has(device.id)) setTicked(new Set([device.id]));
                      event.dataTransfer?.setData("text/plain", ids.join("\n"));
                    }}
                  >
                    <Icon name={deviceIcons[device.kind]} />
                    <label class="form-choice">
                      <input
                        type="checkbox"
                        checked={ticked.has(device.id)}
                        onChange={(event) => {
                          tick([device.id], event.currentTarget.checked);
                        }}
                      />
                      <span>{device.name}</span>
                    </label>
                    <span class="smart-home__meta">
                      {t(KIND_KEY[device.kind])} · {sourceName(device)}
                    </span>
                    {suggestedId && (
                      <span class="smart-home__suggestion">
                        {roomName(suggestedId)} · {t("smart.suggested")}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <aside class="smart-home__target" aria-labelledby="smart-where">
        <h3 id="smart-where">{t("smart.sort.where")}</h3>
        <p class="form-hint" role="status">
          {chosen.length > 0
            ? t("smart.sort.selected", { count: chosen.length })
            : t("smart.sort.pick")}
        </p>
        {floors.length > 1 && (
          <div class="segmented" role="group" aria-label={t("smart.detail.floor")}>
            {floors.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={f.id === floor?.id}
                onClick={() => {
                  setFloorId(f.id);
                }}
              >
                {f.name}
              </button>
            ))}
          </div>
        )}
        <div class="smart-home__tiles" role="group" aria-labelledby="smart-where">
          {floor?.rooms.map((room) => {
            const count = house.household.devices.filter((d) => d.roomId === room.id).length;
            return (
              <button
                key={room.id}
                type="button"
                class={
                  over === room.id ? "smart-home__tile smart-home__tile--over" : "smart-home__tile"
                }
                aria-disabled={chosen.length === 0}
                onClick={() => {
                  putInto(room.id, chosen);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setOver(room.id);
                }}
                onDragLeave={() => {
                  setOver(undefined);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setOver(undefined);
                  const ids = new Set(
                    (event.dataTransfer?.getData("text/plain") ?? "").split("\n"),
                  );
                  putInto(
                    room.id,
                    devices.filter((d) => ids.has(d.id)),
                  );
                }}
              >
                <strong>{room.name}</strong>
                <span class="smart-home__meta">{t("smart.deviceCount", { count })}</span>
              </button>
            );
          })}
        </div>
        {chosen.length > 0 && (
          <div class="smart-home__actions">
            {suggested.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  save(
                    placeMany(house, suggested, (d) => suggestion.get(d.id)),
                    t("smart.sort.done", {
                      count: suggested.length,
                      name: suggested[0]?.name ?? "",
                      room: t("smart.sort.suggestions"),
                    }),
                  );
                  setTicked(new Set());
                }}
              >
                {t("smart.sort.suggestions")}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setTicked(new Set());
              }}
            >
              {t("smart.sort.clear")}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}

/** One device on the right: first its floor, then its room, then what it sits on. */
function DevicePanel({
  house,
  device,
  floors,
  state,
  sourceName,
  t,
  language,
  names,
  onSave,
  onClose,
}: BoardProps & {
  readonly device: HubDevice;
  readonly floors: readonly BoardFloor[];
  readonly state: string;
  readonly onClose: () => void;
}) {
  const placed = house.household.devices.find((d) => d.id === device.id);
  const roomId = placed?.roomId;
  const suggestion = roomId ? undefined : suggestedRoom(house, device);
  const [floorId, setFloorId] = useState(floorOfRoom(house, roomId ?? suggestion) ?? floors[0]?.id);
  const floor = floors.find((f) => f.id === floorId) ?? floors[0];
  const parts = roomId ? partsInRoom(house, roomId, device.kind) : [];
  const labels = partLabels(parts, t, names, language);
  const takenBy = new Map(
    house.household.devices.flatMap((d) =>
      d.id !== device.id && d.kind === device.kind && d.attachedTo
        ? [[d.attachedTo, localize(d.name, language)] as const]
        : [],
    ),
  );
  const attachable = device.kind !== "temperature" && device.kind !== "humidity";
  const partSelectId = `part-${device.id}`;
  const noPartKey: MessageKey =
    parts.length > 0
      ? "smart.noPart"
      : device.kind === "light"
        ? "smart.noLights"
        : "smart.noParts";
  return (
    <aside class="smart-home__panel" aria-labelledby="smart-chosen">
      <div class="smart-home__panel-head">
        <Icon name={deviceIcons[device.kind]} />
        <h3 id="smart-chosen">{device.name}</h3>
        <button type="button" onClick={onClose}>
          {t("smart.detail.close")}
        </button>
      </div>
      <dl class="smart-home__facts">
        <dt>{t("smart.detail.kind")}</dt>
        <dd>{t(KIND_KEY[device.kind])}</dd>
        <dt>{t("smart.state")}</dt>
        <dd>{state}</dd>
        {device.zones[0] && (
          <>
            <dt>{t("smart.detail.zone", { source: sourceName(device) })}</dt>
            <dd>{device.zones[0]}</dd>
          </>
        )}
      </dl>
      {floors.length > 1 && (
        <>
          <h4>{t("smart.detail.floor")}</h4>
          <div class="segmented" role="group" aria-label={t("smart.detail.floor")}>
            {floors.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={f.id === floor?.id}
                onClick={() => {
                  setFloorId(f.id);
                }}
              >
                {f.name}
              </button>
            ))}
          </div>
        </>
      )}
      <h4>{t("smart.room")}</h4>
      <div
        class="segmented smart-home__room-choice"
        role="group"
        aria-label={t("smart.roomFor", { device: device.name })}
      >
        {floor?.rooms.map((room) => (
          <button
            key={room.id}
            type="button"
            aria-pressed={room.id === roomId}
            onClick={() => {
              const place = readyPlace(house, room.id);
              onSave(placeDevice(place.house, device, { roomId: place.id }));
            }}
          >
            {room.id === suggestion ? `${room.name} · ${t("smart.suggested")}` : room.name}
          </button>
        ))}
      </div>
      {attachable && roomId && (
        <>
          <h4>
            <label for={partSelectId}>{t("smart.sitsOn")}</label>
          </h4>
          <select
            id={partSelectId}
            value={placed.attachedTo ?? ""}
            disabled={parts.length === 0}
            onChange={(event) => {
              const value = event.currentTarget.value;
              const without = placeDevice(house, device, undefined);
              // Taking the part away needs a fresh placement without it.
              onSave(
                placeDevice(value ? house : without, device, {
                  roomId,
                  attachedTo: value || undefined,
                }),
              );
            }}
          >
            <option value="">{t(noPartKey)}</option>
            {parts.map((part) => (
              <option key={part.id} value={part.id} disabled={takenBy.has(part.id)}>
                {takenBy.has(part.id)
                  ? t("smart.partTaken", {
                      part: labels.get(part.id) ?? "",
                      device: takenBy.get(part.id) ?? "",
                    })
                  : labels.get(part.id)}
              </option>
            ))}
          </select>
        </>
      )}
      {placed?.kind === "door" &&
        placed.attachedTo &&
        !countsBeforeLeaving(house, { ...placed, beforeLeaving: false }) && (
          <>
            <label class="form-choice">
              <input
                type="checkbox"
                checked={placed.beforeLeaving === true}
                aria-describedby={`${partSelectId}-leaving`}
                onChange={(event) => {
                  const next = { ...placed };
                  if (event.currentTarget.checked) next.beforeLeaving = true;
                  else delete next.beforeLeaving;
                  onSave({
                    ...house,
                    household: {
                      ...house.household,
                      devices: house.household.devices.map((d) => (d.id === placed.id ? next : d)),
                    },
                  });
                }}
              />
              {t("smart.beforeLeaving")}
            </label>
            <p class="form-hint" id={`${partSelectId}-leaving`}>
              {t("smart.beforeLeavingHint")}
            </p>
          </>
        )}
      {roomId && (
        <div class="smart-home__actions">
          <button
            type="button"
            onClick={() => {
              onSave(placeDevice(house, device, undefined));
            }}
          >
            {t("smart.detail.takeOut")}
          </button>
        </div>
      )}
    </aside>
  );
}
