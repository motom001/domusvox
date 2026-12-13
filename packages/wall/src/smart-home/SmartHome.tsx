import {
  activeHome,
  floorId,
  floorName,
  HOUSE_SCHEMA,
  parseHouse,
  type DeviceStates,
  type House,
} from "@domusvox/core";
import { placeDevice, suggestedRoom } from "@domusvox/homey";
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
import { useElementNames } from "../components/element-names.ts";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type MessageKey } from "../i18n/index.ts";
import { loadSetup, saveSetup } from "../setup/state.ts";
import { smartHomeOf } from "./connection.ts";
import { BatterySetting } from "./BatterySetting.tsx";
import { DeviceBoard } from "./DeviceBoard.tsx";
import { SourcesPanel } from "./SourcesPanel.tsx";
import { TakeOverPlaces } from "./TakeOverPlaces.tsx";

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

/** A house with only a ground floor, for taking over the smart home's rooms before any house exists. */
function emptyHouse(): House {
  return {
    schema: HOUSE_SCHEMA,
    building: { name: "DomusVox", floors: [{ id: floorId(0), level: 0, name: floorName(0) }] },
    apartment: { rooms: [], walls: [] },
    household: { devices: [] },
  };
}

/**
 * The smart home in the Workbench (#47): the systems of the open home (each
 * home has its own) as a compact row, at most two cards with the next step,
 * and the devices where they are in the house. Devices whose zone has the
 * name of a room are suggested for that room.
 */
export function SmartHome({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const index = useMemo(loadHomes, []);
  const open = activeHome(index);
  // The systems belong to the open home (#47); without a home yet, to none.
  const home = useMemo(smartHomeOf, []);
  const [house, setHouse] = useState(loadHouse);
  const [status, setStatus] = useState<HubStatus | null | undefined>();
  const [states, setStates] = useState<DeviceStates>(new Map());
  // The systems this DomusVox can connect (D53); null without a server part.
  const [setups, setSetups] = useState<readonly SourceSetupView[] | null | undefined>();
  // Counts up after a system was added or removed, to connect again.
  const [round, setRound] = useState(0);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.smartHome"), open?.name ?? null);
  }, [language, t, open?.name]);

  useEffect(() => {
    let link: CoreLink | undefined;
    let gone = false;
    void sourceSetups({ base: ".", home }).then((found) => {
      if (!gone) setSetups(found ?? null);
    });
    void coreStatus({ base: ".", home }).then((found) => {
      if (gone) return;
      setStatus(found ?? null);
      if (!found) return;
      link = new CoreLink(found, { base: ".", home });
      link.subscribe(setStates);
      link.onStatus(setStatus);
      link.start();
    });
    return () => {
      gone = true;
      link?.stop();
    };
  }, [round, home]);

  const save = (next: House) => {
    saveSetup({ ...loadSetup(), house: next }, "devices");
    setHouse(next);
  };

  const devices = status?.devices ?? [];
  const placedById = new Map(house?.household.devices.map((d) => [d.id, d]) ?? []);
  const unplaced = devices.filter((d) => !placedById.has(d.id));
  const suggestions = house
    ? unplaced
        .map((d) => ({ device: d, roomId: suggestedRoom(house, d) }))
        .filter((s): s is { device: HubDevice; roomId: string } => s.roomId !== undefined)
    : [];
  const names = useElementNames();
  const homeName = (id: string) => index.homes.find((h) => h.id === id)?.name ?? id;
  const sourceName = (device: HubDevice) =>
    status?.sources.find((x) => x.id === device.source)?.name ?? "";
  const firstSource = status?.sources.find((s) => s.connected)?.name ?? "";
  const counts = new Map(
    (status?.sources ?? []).map((s) => [s.id, devices.filter((d) => d.source === s.id).length]),
  );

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
          <div class="smart-home__head">
            <h1>{t("view.smartHome")}</h1>
            {house && devices.length > 0 && (
              <p class="smart-home__progress">
                {t("smart.placedCount", {
                  placed: devices.length - unplaced.length,
                  count: devices.length,
                })}
                <progress max={devices.length} value={devices.length - unplaced.length} />
              </p>
            )}
          </div>
          <UpdateNotice t={t} />
          <p class="form-hint">{t("smart.intro")}</p>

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
              home={home}
              homeName={homeName}
              deviceCount={(id) => counts.get(id)}
              t={t}
              onChanged={() => {
                setRound((n) => n + 1);
              }}
            />
          )}
          {/* Without the systems above (set up in the container), say here how each one is. */}
          {!setups &&
            status?.sources.map((source) => (
              <p key={source.id} role="status" class="note">
                {source.connected
                  ? t("smart.connected", { source: source.name, count: counts.get(source.id) ?? 0 })
                  : t(PROBLEM_KEY[source.problem ?? "error"], { source: source.name })}
              </p>
            ))}

          {/* What to do next: at most two short cards, each with its one button. */}
          <div class="smart-home__next">
            {house && suggestions.length > 0 && (
              <div class="smart-home__step smart-home__step--open">
                <p>
                  <strong>{t("smart.next.unplaced", { count: unplaced.length })}</strong>{" "}
                  <span class="form-hint">
                    {t("smart.next.suggested", { count: suggestions.length, source: firstSource })}
                  </span>
                </p>
                <button
                  type="button"
                  class="primary"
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
          </div>

          {!open || !house ? (
            // With rooms to take over above, that is the way to start; no second hint.
            (status?.places?.length ?? 0) > 0 ? null : (
              <p>
                {t("smart.noHome")} <a href="./setup.html">{t("view.setup")}</a>
              </p>
            )
          ) : (
            status &&
            devices.length > 0 && (
              <DeviceBoard
                house={house}
                devices={devices}
                states={states}
                sourceName={sourceName}
                t={t}
                language={language}
                names={names}
                onSave={save}
              />
            )
          )}
          {open && house && devices.length > 0 && (
            <BatterySetting house={house} t={t} onSave={save} />
          )}
          <p class="form-hint">{t("smart.privacy")}</p>
        </div>
      </Workspace>
    </>
  );
}
