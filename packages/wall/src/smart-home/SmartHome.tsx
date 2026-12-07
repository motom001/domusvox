import {
  activeHome,
  floorId,
  floorName,
  HOUSE_SCHEMA,
  localize,
  parseHouse,
  type DeviceStates,
  type House,
} from "@domusvox/core";
import { placeDevice, suggestedRoom, type BridgedDevice } from "@domusvox/homey";
import {
  CoreLink,
  coreStatus,
  sourceSetups,
  type HubDevice,
  type HubStatus,
  type SourceProblem,
  type SourceSetupView,
} from "@domusvox/hub";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { stateLabel } from "../components/DeviceControl.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { loadSetup, saveSetup } from "../setup/state.ts";
import { connectedHomeId, setConnectedHome } from "./connection.ts";
import { partsInRoom, type Part } from "./parts.ts";
import { SourcesPanel } from "./SourcesPanel.tsx";
import { TakeOverPlaces } from "./TakeOverPlaces.tsx";

const KIND_KEY: Record<BridgedDevice["kind"], MessageKey> = {
  light: "smart.kind.light",
  window: "smart.kind.window",
  door: "smart.kind.door",
  gate: "smart.kind.gate",
  shutter: "smart.kind.shutter",
  temperature: "smart.kind.temperature",
  camera: "smart.kind.camera",
  doorbell: "smart.kind.doorbell",
  fan: "smart.kind.fan",
  humidity: "smart.kind.humidity",
  thermostat: "smart.kind.thermostat",
  soil: "smart.kind.soil",
  valve: "smart.kind.valve",
  lock: "smart.kind.lock",
  alarm: "smart.kind.alarm",
  speaker: "smart.kind.speaker",
};

const PROBLEM_KEY: Record<SourceProblem, MessageKey> = {
  unauthorized: "smart.problem.unauthorized",
  unreachable: "smart.problem.unreachable",
  error: "smart.problem.error",
};

function loadHouse(): House | undefined {
  try {
    const stored = loadSetup().house;
    return stored ? parseHouse(stored) : undefined;
  } catch {
    return undefined;
  }
}

function partLabel(part: Part, t: Translate): string {
  if (part.kind === "window") return t("smart.part.window", { n: part.number });
  if (part.kind === "door") return t("smart.part.door", { n: part.number });
  if (part.kind === "light")
    return t("smart.part.light", { n: part.number, what: part.what ?? "" });
  return t("smart.part.furniture", { n: part.number, what: part.what ?? "" });
}

/**
 * The smart home in the Workbench (#47): which home shows the Homey devices,
 * and which room (and window, door or gate) each device belongs to. Devices
 * whose Homey zone has the name of a room are suggested for that room.
 */

/** A house with only a ground floor, for taking over the smart home's rooms before any house exists. */
function emptyHouse(): House {
  return {
    schema: HOUSE_SCHEMA,
    building: { name: "DomusVox", floors: [{ id: floorId(0), level: 0, name: floorName(0) }] },
    apartment: { rooms: [], walls: [] },
    household: { devices: [] },
  };
}

export function SmartHome({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const index = useMemo(loadHomes, []);
  const open = activeHome(index);
  const [connected, setConnected] = useState(() => connectedHomeId(index));
  const [house, setHouse] = useState(loadHouse);
  const [status, setStatus] = useState<HubStatus | null | undefined>();
  const [states, setStates] = useState<DeviceStates>(new Map());
  // The systems this DomusVox can connect (D53); null without a server part.
  const [setups, setSetups] = useState<readonly SourceSetupView[] | null | undefined>();
  // Devices with a room leave the list (D53); the ones placed during this visit stay
  // until the page is opened again, so nothing jumps away under the finger.
  const [onlyFree, setOnlyFree] = useState(true);
  const [placedNow, setPlacedNow] = useState<ReadonlySet<string>>(new Set());
  const keep = (ids: readonly string[]) => {
    setPlacedNow((before) => new Set([...before, ...ids]));
  };
  // Counts up after a system was added or removed, to connect again.
  const [round, setRound] = useState(0);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.smartHome"), open?.name ?? null);
  }, [language, t, open?.name]);

  useEffect(() => {
    let link: CoreLink | undefined;
    let gone = false;
    void sourceSetups({ base: "." }).then((found) => {
      if (!gone) setSetups(found ?? null);
    });
    void coreStatus({ base: "." }).then((found) => {
      if (gone) return;
      setStatus(found ?? null);
      if (!found) return;
      link = new CoreLink(found, { base: "." });
      link.subscribe(setStates);
      link.onStatus(setStatus);
      link.start();
    });
    return () => {
      gone = true;
      link?.stop();
    };
  }, [round]);

  const save = (next: House) => {
    saveSetup({ ...loadSetup(), house: next }, "devices");
    setHouse(next);
  };

  const isConnected = open !== undefined && connected === open.id;
  const devices = status?.devices ?? [];
  const placedById = new Map(house?.household.devices.map((d) => [d.id, d]) ?? []);
  const suggestions = house
    ? devices
        .filter((d) => !placedById.has(d.id))
        .map((d) => ({ device: d, roomId: suggestedRoom(house, d) }))
        .filter((s): s is { device: HubDevice; roomId: string } => s.roomId !== undefined)
    : [];
  const placedCount = devices.filter((d) => placedById.has(d.id)).length;
  const shown = devices.filter((d) => !onlyFree || !placedById.has(d.id) || placedNow.has(d.id));
  const connectedName = index.homes.find((h) => h.id === connected)?.name;

  return (
    <>
      <AppHeader
        area="workbench"
        t={t}
        language={language}
        onLanguage={setLanguage}
        homeName={open?.name ?? null}
      />
      <Workspace area="workbench" current="devices" t={t}>
        <div class="homes smart-home">
          <h1>{t("view.smartHome")}</h1>
          <UpdateNotice t={t} />
          <p>{t("smart.intro")}</p>

          {status === undefined && <p role="status">{t("smart.checking")}</p>}
          {setups === null && status === null && (
            <p class="note">
              {t("smart.noServer")}{" "}
              <a href="https://app.domusvox.de/help/guides/homey/">
                {t("smart.guide", { source: "Homey" })}
              </a>
            </p>
          )}
          {setups && (
            <SourcesPanel
              setups={setups}
              t={t}
              onChanged={() => {
                setRound((n) => n + 1);
              }}
            />
          )}
          {/* With the systems shown above, only the device count is new here. */}
          {status?.sources
            .filter((source) => source.connected || !setups)
            .map((source) => (
              <p key={source.id} role="status" class="note">
                {source.connected
                  ? t("smart.connected", {
                      source: source.name,
                      count: devices.filter((d) => d.source === source.id).length,
                    })
                  : t(PROBLEM_KEY[source.problem ?? "error"], { source: source.name })}
              </p>
            ))}

          {/* Smart home first (#366): its floors and rooms, before anything else. */}
          {status && (
            <TakeOverPlaces
              status={status}
              house={house ?? emptyHouse()}
              t={t}
              onTakeOver={(next) => {
                save(next);
                // Without a home yet, saving made one: show it.
                if (!open) window.location.reload();
              }}
            />
          )}

          {!open || !house ? (
            // With rooms to take over above, that is the way to start; no second hint.
            (status?.places?.length ?? 0) > 0 ? null : (
              <p>
                {t("smart.noHome")} <a href="./setup.html">{t("view.setup")}</a>
              </p>
            )
          ) : (
            <>
              <label class="smart-home__connect">
                <input
                  type="checkbox"
                  checked={isConnected}
                  onChange={(event) => {
                    const on = event.currentTarget.checked;
                    setConnectedHome(on ? open.id : null);
                    setConnected(on ? open.id : undefined);
                  }}
                />
                <span>{t("smart.connectHome", { name: open.name })}</span>
              </label>
              {!isConnected && connectedName && (
                <p class="note">{t("smart.otherConnected", { name: connectedName })}</p>
              )}

              {status && devices.length > 0 && (
                <>
                  <p>{t("smart.placedCount", { placed: placedCount, count: devices.length })}</p>
                  {suggestions.length > 0 && (
                    <div class="smart-home__actions">
                      <button
                        type="button"
                        class="toggle"
                        onClick={() => {
                          keep(suggestions.map((sug) => sug.device.id));
                          save(
                            suggestions.reduce(
                              (h, s) => placeDevice(h, s.device, { roomId: s.roomId }),
                              house,
                            ),
                          );
                        }}
                      >
                        {t("smart.takeSuggestions", { count: suggestions.length })}
                      </button>
                    </div>
                  )}
                  <label class="smart-home__connect">
                    <input
                      type="checkbox"
                      checked={onlyFree}
                      onChange={(event) => {
                        setOnlyFree(event.currentTarget.checked);
                      }}
                    />
                    <span>{t("smart.onlyFree")}</span>
                  </label>
                  {shown.length === 0 ? (
                    <p>{t("smart.allPlaced")}</p>
                  ) : (
                    <div class="homes__table-wrap">
                      <table class="homes__table smart-home__table">
                        <caption class="visually-hidden">{t("smart.devices")}</caption>
                        <thead>
                          <tr>
                            <th scope="col">{t("smart.device")}</th>
                            <th scope="col">{t("smart.state")}</th>
                            <th scope="col">{t("smart.room")}</th>
                            <th scope="col">{t("smart.sitsOn")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shown.map((device) => (
                            <DeviceRow
                              key={device.id}
                              device={device}
                              sourceName={
                                status.sources.find((x) => x.id === device.source)?.name ?? ""
                              }
                              house={house}
                              state={states.get(device.id) ?? device.state}
                              suggestion={suggestedRoom(house, device)}
                              t={t}
                              language={language}
                              onSave={(next) => {
                                keep([device.id]);
                                save(next);
                              }}
                            />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          <p class="note">{t("smart.privacy")}</p>
        </div>
      </Workspace>
    </>
  );
}

function DeviceRow({
  device,
  sourceName,
  house,
  state,
  suggestion,
  t,
  language,
  onSave,
}: {
  readonly device: BridgedDevice;
  /** The system it comes from, "Homey" or "Home Assistant". */
  readonly sourceName: string;
  readonly house: House;
  readonly state: BridgedDevice["state"];
  readonly suggestion: string | undefined;
  readonly t: Translate;
  readonly language: Language;
  readonly onSave: (house: House) => void;
}) {
  const placed = house.household.devices.find((d) => d.id === device.id);
  const roomId = placed?.roomId;
  const parts = roomId ? partsInRoom(house, roomId, device.kind) : [];
  const attachable = device.kind !== "temperature" && device.kind !== "humidity";
  const roomSelectId = `room-${device.id}`;
  const partSelectId = `part-${device.id}`;
  const floors = [...house.building.floors]
    .sort((a, b) => b.level - a.level)
    .filter((floor) => house.apartment.rooms.some((r) => r.floorId === floor.id));
  const roomsOn = (floorId: string) =>
    house.apartment.rooms
      .filter((r) => r.floorId === floorId)
      .sort((a, b) => localize(a.name, language).localeCompare(localize(b.name, language)));
  const suggestionRoom = house.apartment.rooms.find((r) => r.id === suggestion);
  const floorName = (floorId: string) => {
    const floor = house.building.floors.find((f) => f.id === floorId);
    return floor ? localize(floor.name, language) : "";
  };
  return (
    <tr>
      <th scope="row">
        {device.name}
        <span class="smart-home__zone">
          {t(KIND_KEY[device.kind])}
          {device.zones[0]
            ? ` · ${t("smart.zone", { source: sourceName, zone: device.zones[0] })}`
            : ""}
        </span>
      </th>
      <td>{device.kind === "camera" ? t("device.camera") : stateLabel(state, language, t)}</td>
      <td>
        <label class="visually-hidden" for={roomSelectId}>
          {t("smart.roomFor", { device: device.name })}
        </label>
        <select
          id={roomSelectId}
          value={roomId ?? ""}
          onChange={(event) => {
            const value = event.currentTarget.value;
            onSave(placeDevice(house, device, value ? { roomId: value } : undefined));
          }}
        >
          <option value="">{t("smart.notShown")}</option>
          {/* The suggested room first, then the rooms floor by floor, top floor first. */}
          {!roomId && suggestionRoom && (
            <option value={suggestionRoom.id}>
              {localize(suggestionRoom.name, language)}
              {floors.length > 1 ? ` (${floorName(suggestionRoom.floorId)})` : ""} ·{" "}
              {t("smart.suggested")}
            </option>
          )}
          {floors.length > 1
            ? floors.map((floor) => (
                <optgroup key={floor.id} label={localize(floor.name, language)}>
                  {roomsOn(floor.id).map((room) => (
                    <option key={room.id} value={room.id}>
                      {localize(room.name, language)}
                    </option>
                  ))}
                </optgroup>
              ))
            : house.apartment.rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {localize(room.name, language)}
                </option>
              ))}
        </select>
      </td>
      <td>
        {attachable && roomId ? (
          <>
            <label class="visually-hidden" for={partSelectId}>
              {t("smart.sitsOnFor", { device: device.name })}
            </label>
            <select
              id={partSelectId}
              value={placed.attachedTo ?? ""}
              disabled={parts.length === 0}
              onChange={(event) => {
                const value = event.currentTarget.value;
                const without = placeDevice(house, device, undefined);
                onSave(
                  placeDevice(
                    // Taking the part away needs a fresh placement without it.
                    value ? house : without,
                    device,
                    { roomId, attachedTo: value || undefined },
                  ),
                );
              }}
            >
              <option value="">
                {parts.length > 0
                  ? t("smart.noPart")
                  : device.kind === "light"
                    ? t("smart.noLights")
                    : t("smart.noParts")}
              </option>
              {parts.map((part) => (
                <option key={part.id} value={part.id}>
                  {partLabel(part, t)}
                </option>
              ))}
            </select>
          </>
        ) : null}
      </td>
    </tr>
  );
}
