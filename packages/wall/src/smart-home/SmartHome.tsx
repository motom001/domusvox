import { activeHome, localize, parseHouse, type DeviceStates, type House } from "@domusvox/core";
import {
  homeyStatus,
  HomeyIntegration,
  placeDevice,
  suggestedRoom,
  type BridgedDevice,
  type HomeyStatusMessage,
} from "@domusvox/homey";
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

type Status = Extract<HomeyStatusMessage, { configured: true }>;

const KIND_KEY: Record<BridgedDevice["kind"], MessageKey> = {
  light: "smart.kind.light",
  window: "smart.kind.window",
  door: "smart.kind.door",
  gate: "smart.kind.gate",
  shutter: "smart.kind.shutter",
  temperature: "smart.kind.temperature",
  camera: "smart.kind.camera",
};

const PROBLEM_KEY: Record<NonNullable<Status["problem"]>, MessageKey> = {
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
  return t("smart.part.furniture", { n: part.number, what: part.what ?? "" });
}

/**
 * The smart home in the Workbench (#47): which home shows the Homey devices,
 * and which room (and window, door or gate) each device belongs to. Devices
 * whose Homey zone has the name of a room are suggested for that room.
 */
export function SmartHome({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const index = useMemo(loadHomes, []);
  const open = activeHome(index);
  const [connected, setConnected] = useState(() => connectedHomeId(index));
  const [house, setHouse] = useState(loadHouse);
  const [status, setStatus] = useState<Status | null | undefined>();
  const [states, setStates] = useState<DeviceStates>(new Map());

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.smartHome"), open?.name ?? null);
  }, [language, t, open?.name]);

  useEffect(() => {
    let integration: HomeyIntegration | undefined;
    void homeyStatus({ base: "." }).then((found) => {
      setStatus(found ?? null);
      if (!found) return;
      integration = new HomeyIntegration(found, { base: "." });
      integration.subscribe(setStates);
      integration.onConnection(() => {
        void homeyStatus({ base: "." }).then((again) => {
          if (again) setStatus(again);
        });
      });
      integration.start();
    });
    return () => integration?.stop();
  }, []);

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
        .filter((s): s is { device: BridgedDevice; roomId: string } => s.roomId !== undefined)
    : [];
  const placedCount = devices.filter((d) => placedById.has(d.id)).length;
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
          {status === null && (
            <p class="note">
              {t("smart.notSetUp")}{" "}
              <a href="https://motom001.github.io/domusvox/guides/homey/">{t("smart.guide")}</a>
            </p>
          )}
          {status && (
            <p role="status" class="note">
              {status.connected
                ? t("smart.connected", { count: devices.length })
                : t(status.problem ? PROBLEM_KEY[status.problem] : "smart.problem.error")}
            </p>
          )}

          {!open || !house ? (
            <p>
              {t("smart.noHome")} <a href="./setup.html">{t("view.setup")}</a>
            </p>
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
                        {devices.map((device) => (
                          <DeviceRow
                            key={device.id}
                            device={device}
                            house={house}
                            state={states.get(device.id) ?? device.state}
                            suggestion={suggestedRoom(house, device)}
                            t={t}
                            language={language}
                            onSave={save}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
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
  house,
  state,
  suggestion,
  t,
  language,
  onSave,
}: {
  readonly device: BridgedDevice;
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
  const attachable = ["window", "door", "gate", "camera"].includes(device.kind);
  const roomSelectId = `room-${device.id}`;
  const partSelectId = `part-${device.id}`;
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
          {device.zones[0] ? ` · ${t("smart.zone", { zone: device.zones[0] })}` : ""}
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
          {house.apartment.rooms.map((room) => (
            <option key={room.id} value={room.id}>
              {localize(room.name, language)}
              {house.building.floors.length > 1 ? ` (${floorName(room.floorId)})` : ""}
              {!roomId && room.id === suggestion ? ` · ${t("smart.suggested")}` : ""}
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
                {parts.length === 0 ? t("smart.noParts") : t("smart.noPart")}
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
