import {
  CONNECTORS,
  NETWORK_ROLES,
  handsetsOf,
  maxHandsetsOf,
  type Connector,
  activeHome,
  applyNetworkReading,
  checkPlace,
  networkHints,
  suggestPlace,
  type NetworkHint,
  type PlaceCheck,
  type PlaceSuggestion,
  boundingRect,
  localize,
  networkDevicePosition,
  networkOf,
  openingsOnFloor,
  putNetworkDevice,
  removeNetworkDevice,
  roomOutline,
  roomsOnFloor,
  wallsOnFloor,
  type CoverageLevel,
  type House,
  type NetworkDevice,
  type NetworkRole,
  type Point,
  type RadioBand,
} from "@domusvox/core";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";
import {
  TRIAL_ID,
  coveragePixels,
  coverageView,
  newDevice,
  placeDevice,
  attachTo,
  attachedTo,
  setChannel,
  setConnector,
  toggleRadio,
  type CoverageView,
  type Trial,
} from "./model.ts";
import {
  ReadProblemError,
  networkSources,
  readNetwork,
  type NetworkSource,
} from "./network-client.ts";

type BandChoice = "off" | RadioBand;
const BAND_CHOICES: readonly BandChoice[] = ["off", 2.4, 5, "dect"];
const SENDING: readonly NetworkRole[] = ["router", "access_point", "repeater", "dect_base"];
/** The bands a device of a role can send on: a router may be a DECT base too (FRITZ!Box). */
const BANDS_OF: Partial<Record<NetworkRole, readonly RadioBand[]>> = {
  router: [2.4, 5, 6, "dect"],
  access_point: [2.4, 5, 6],
  repeater: [2.4, 5, 6, "dect"],
  dect_base: ["dect"],
};
/** Roles that hang on a phone socket or the network by one line. */
const ON_A_LINE: readonly NetworkRole[] = ["dect_base", "fax", "phone"];

const bandText = (band: RadioBand, t: Translate) =>
  band === "dect"
    ? t("network.dect")
    : t("network.ghz", { band: String(band).replace(".", t("network.decimal")) });

const LEVEL_KEY: Record<CoverageLevel, MessageKey> = {
  good: "network.level.good",
  enough: "network.level.enough",
  weak: "network.level.weak",
  none: "network.level.none",
};

const ROLE_KEY: Record<NetworkRole, MessageKey> = {
  router: "network.role.router",
  switch: "network.role.switch",
  access_point: "network.role.accessPoint",
  repeater: "network.role.repeater",
  nas: "network.role.nas",
  dect_base: "network.role.dectBase",
  phone: "network.role.phone",
  fax: "network.role.fax",
  socket: "network.role.socket",
  other: "network.role.other",
};

/** Short letters on the plan; the list beside it says the full words. */
const ROLE_MARK: Record<NetworkRole, string> = {
  router: "R",
  switch: "S",
  access_point: "AP",
  repeater: "RP",
  nas: "N",
  dect_base: "B",
  phone: "T",
  fax: "F",
  socket: "D",
  other: "•",
};

const CONNECTOR_KEY: Record<Connector, MessageKey> = {
  tae_nfn: "network.connector.tae_nfn",
  tae_f: "network.connector.tae_f",
  tae_nff: "network.connector.tae_nff",
  rj11: "network.connector.rj11",
  rj45: "network.connector.rj45",
};

const READ_PROBLEM_KEY: Record<"login" | "unreachable" | "answer" | "server", MessageKey> = {
  login: "network.readLogin",
  unreachable: "network.readUnreachable",
  answer: "network.readAnswer",
  server: "network.readServer",
};

const SOURCE_NAME: Record<string, string> = {
  fritzbox: "FRITZ!Box",
  omada: "Omada",
  unifi: "UniFi",
};

/** The coverage as a picture URL, drawn on a canvas in the browser. */
function usePicture(view: CoverageView | undefined, band: RadioBand): string | undefined {
  return useMemo(() => {
    if (!view || view.grid.columns === 0 || typeof document === "undefined") return undefined;
    const canvas = document.createElement("canvas");
    canvas.width = view.grid.columns;
    canvas.height = view.grid.rows;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const pixels = coveragePixels(view.grid, band);
    const image = ctx.createImageData(view.grid.columns, view.grid.rows);
    image.data.set(pixels);
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL();
  }, [view, band]);
}

/**
 * The home network in the Workbench (#467): the boxes in the plan, roughly
 * how far their Wi-Fi reaches, and a trial access point to see where a
 * second one would help. Boxes read from a FRITZ!Box, Omada or UniFi are
 * locked; their place is still the person's to set.
 */
export function Network({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const index = useMemo(loadHomes, []);
  const open = activeHome(index);
  const [house, setHouse] = useState<House | undefined>(() => {
    const own = loadOwnHouse();
    return own.kind === "mine" ? own.house : undefined;
  });
  const floors = useMemo(
    () =>
      house
        ? [...house.building.floors]
            .filter((f) => roomsOnFloor(house, f.id).length > 0)
            .sort((a, b) => a.level - b.level)
        : [],
    [house],
  );
  const [floorId, setFloorId] = useState<string | undefined>(
    () => floors.find((f) => f.level === 0)?.id ?? floors[0]?.id,
  );
  const floor = floors.find((f) => f.id === floorId) ?? floors[0];
  const [band, setBand] = useState<BandChoice>(5);
  const [armed, setArmed] = useState<string | undefined>();
  const [trial, setTrial] = useState<Trial | undefined>();
  const [message, setMessage] = useState("");
  const [adding, setAdding] = useState<NetworkRole>("access_point");
  const [sources, setSources] = useState<readonly NetworkSource[]>([]);
  const [reading, setReading] = useState<string | undefined>();
  // Connected clients per box from the last reading: shown, never stored.
  const [clients, setClients] = useState<Readonly<Record<string, number>>>({});
  // Checking a place for a tablet, camera or speaker (#472): nothing is saved.
  const [checking, setChecking] = useState(false);
  const [needs, setNeeds] = useState({ wifi: true, power: true, dect: false, phoneSocket: false });
  const [check, setCheck] = useState<
    { point: Point; result: PlaceCheck; suggestion: PlaceSuggestion | undefined } | undefined
  >();

  useEffect(() => {
    void networkSources().then(setSources);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.network"), open?.name ?? null);
  }, [language, t, open?.name]);

  const save = (next: House) => {
    saveSetup({ ...loadSetup(), house: next }, "network");
    setHouse(next);
  };

  const view = useMemo(
    () =>
      house && floor && band !== "off"
        ? coverageView(house, floor.id, band, trial?.floorId === floor.id ? trial : undefined)
        : undefined,
    [house, floor, band, trial],
  );
  const picture = usePicture(view, band === "off" ? 5 : band);

  const header = (
    <AppHeader
      area="workbench"
      t={t}
      language={language}
      onLanguage={setLanguage}
      homeName={open?.name ?? null}
    />
  );

  if (!house || !floor) {
    return (
      <>
        {header}
        <Workspace area="workbench" current="network" t={t}>
          <div class="network">
            <h1>{t("view.network")}</h1>
            <p>
              {house ? t("network.noRooms") : t("fuse.noHome")}{" "}
              <a href={house ? "./plan-editor.html" : "./setup.html"}>
                {house ? t("view.planEdit") : t("view.setup")}
              </a>
            </p>
          </div>
        </Workspace>
      </>
    );
  }

  const network = networkOf(house);
  const roomName = new Map(house.apartment.rooms.map((r) => [r.id, localize(r.name, language)]));
  const floorOfRoom = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  const onFloor = network.devices.filter((d) => d.roomId && floorOfRoom.get(d.roomId) === floor.id);
  const elsewhere = network.devices.filter((d) => !onFloor.includes(d));
  const rooms = roomsOnFloor(house, floor.id);
  const extent = boundingRect(rooms.flatMap((r) => [...roomOutline(r)]));
  const pad = 0.4;
  const box = {
    x: extent.x - pad,
    y: extent.y - pad,
    width: extent.width + 2 * pad,
    depth: extent.depth + 2 * pad,
  };
  const deviceName = (d: NetworkDevice) => localize(d.name, language);

  const checkAt = (point: Point) => {
    setCheck({
      point,
      result: checkPlace(house, floor.id, point, needs),
      suggestion: suggestPlace(house, floor.id, point, needs),
    });
  };

  const tapAt = (point: Point) => {
    if (checking) {
      checkAt(point);
      return;
    }
    if (armed) {
      const device = network.devices.find((d) => d.id === armed);
      const next = placeDevice(house, armed, floor.id, point);
      if (next === house) {
        setMessage(t("network.notInRoom"));
        return;
      }
      save(next);
      setArmed(undefined);
      const roomId = networkOf(next).devices.find((d) => d.id === armed)?.roomId;
      setMessage(
        t("network.placed", {
          name: device ? deviceName(device) : "",
          room: (roomId && roomName.get(roomId)) ?? "",
        }),
      );
      return;
    }
    if (trial) {
      setTrial({ floorId: floor.id, position: point });
      setMessage(t("network.trialMoved"));
    }
  };

  const readFrom = async (source: NetworkSource) => {
    setReading(source.id);
    setMessage(t("network.reading", { source: source.name }));
    try {
      const result = applyNetworkReading(house, await readNetwork(source.id));
      if (result.house !== house) save(result.house);
      setClients(result.clients);
      setMessage(
        t("network.read", {
          source: source.name,
          added: result.added.length,
          changed: result.changed.length,
          missing: result.missing.length,
        }),
      );
    } catch (error) {
      const problem = error instanceof ReadProblemError ? error.problem : "server";
      setMessage(t(READ_PROBLEM_KEY[problem], { source: source.name }));
    } finally {
      setReading(undefined);
    }
  };

  const roomLevel = new Map(view?.rooms.map((r) => [r.roomId, r.level]));
  const beforeLevel = new Map(view?.before?.map((r) => [r.roomId, r.level]));

  return (
    <>
      {header}
      <Workspace area="workbench" current="network" t={t}>
        <div class="network">
          <h1>{t("view.network")}</h1>
          <UpdateNotice t={t} />
          <p>{t("network.intro")}</p>

          <div class="network__bar">
            {floors.length > 1 && (
              <div class="segmented" role="group" aria-label={t("network.floor")}>
                <span class="segmented__title" aria-hidden="true">
                  {t("network.floor")}
                </span>
                {floors.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={f.id === floor.id}
                    onClick={() => {
                      setFloorId(f.id);
                    }}
                  >
                    {localize(f.name, language)}
                  </button>
                ))}
              </div>
            )}
            <div class="segmented" role="group" aria-label={t("network.wifi")}>
              <span class="segmented__title" aria-hidden="true">
                {t("network.wifi")}
              </span>
              {BAND_CHOICES.map((b) => (
                <button
                  key={String(b)}
                  type="button"
                  aria-pressed={band === b}
                  onClick={() => {
                    setBand(b);
                  }}
                >
                  {b === "off" ? t("network.wifiOff") : bandText(b, t)}
                </button>
              ))}
            </div>
          </div>

          {band !== "off" && <p class="network__estimate">{t("network.estimate")}</p>}
          {message && (
            <p class="network__message" role="status">
              {message}
            </p>
          )}
          {armed && <p class="network__hint">{t("network.tapToPlace")}</p>}

          <div class="network__work">
            <Plan
              box={box}
              house={house}
              floorId={floor.id}
              picture={picture}
              view={view}
              devices={onFloor}
              trial={trial?.floorId === floor.id ? trial : undefined}
              trialMark={band === "dect" ? ROLE_MARK.repeater : ROLE_MARK.access_point}
              check={checking ? check : undefined}
              armed={armed ?? (checking ? "check" : undefined)}
              language={language}
              t={t}
              onTap={tapAt}
            />

            <div class="network__side">
              <section aria-labelledby="network-rooms">
                <h2 id="network-rooms">{t("network.rooms")}</h2>
                {band === "off" ? (
                  <p>{t("network.chooseBand")}</p>
                ) : view?.transmitters === 0 && !trial ? (
                  <p>{t("network.noRadios")}</p>
                ) : (
                  <ul class="network__rooms">
                    {rooms.map((r) => {
                      const level = roomLevel.get(r.id) ?? "none";
                      const before = beforeLevel.get(r.id);
                      return (
                        <li key={r.id} class={`network__room network__room--${level}`}>
                          <span>{roomName.get(r.id)}</span>
                          <span>
                            {before && before !== level
                              ? t("network.beforeAfter", {
                                  before: t(LEVEL_KEY[before]),
                                  after: t(LEVEL_KEY[level]),
                                })
                              : t(LEVEL_KEY[level])}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div class="network__actions">
                  {trial ? (
                    <>
                      <button
                        type="button"
                        class="primary"
                        onClick={() => {
                          if (band === "dect") {
                            const made = newDevice(
                              house,
                              "repeater",
                              t("network.newDectRepeater"),
                              trial,
                            );
                            const device = networkOf(made.house).devices.find(
                              (x) => x.id === made.id,
                            );
                            save(
                              device
                                ? putNetworkDevice(made.house, {
                                    ...device,
                                    radios: [{ band: "dect" }],
                                  })
                                : made.house,
                            );
                            setTrial(undefined);
                            setMessage(t("network.trialTakenDect"));
                            return;
                          }
                          const made = newDevice(
                            house,
                            "access_point",
                            t("network.newAccessPoint"),
                            trial,
                          );
                          save(made.house);
                          setTrial(undefined);
                          setMessage(t("network.trialTaken"));
                        }}
                      >
                        {band === "dect" ? t("network.trialTakeDect") : t("network.trialTake")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTrial(undefined);
                          setMessage(t("network.trialDropped"));
                        }}
                      >
                        {t("network.trialDrop")}
                      </button>
                    </>
                  ) : (
                    band !== "off" && (
                      <button
                        type="button"
                        onClick={() => {
                          setArmed(undefined);
                          setTrial({
                            floorId: floor.id,
                            position: {
                              x: extent.x + extent.width / 2,
                              y: extent.y + extent.depth / 2,
                            },
                          });
                          setMessage(t("network.trialStarted"));
                        }}
                      >
                        {band === "dect" ? t("network.trialStartDect") : t("network.trialStart")}
                      </button>
                    )
                  )}
                </div>
                {trial && (
                  <p class="network__hint">
                    {t(band === "dect" ? "network.trialHintDect" : "network.trialHint")}
                  </p>
                )}
              </section>

              <section aria-labelledby="network-check">
                <h2 id="network-check">{t("network.checkTitle")}</h2>
                <p>{t("network.checkIntro")}</p>
                <div class="network__actions">
                  <label>
                    <input
                      type="checkbox"
                      checked={needs.wifi}
                      onChange={(e) => {
                        setNeeds({ ...needs, wifi: e.currentTarget.checked });
                        setCheck(undefined);
                      }}
                    />{" "}
                    {t("network.needsWifi")}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={needs.power}
                      onChange={(e) => {
                        setNeeds({ ...needs, power: e.currentTarget.checked });
                        setCheck(undefined);
                      }}
                    />{" "}
                    {t("network.needsPower")}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={needs.dect}
                      onChange={(e) => {
                        setNeeds({ ...needs, dect: e.currentTarget.checked });
                        setCheck(undefined);
                      }}
                    />{" "}
                    {t("network.needsDect")}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={needs.phoneSocket}
                      onChange={(e) => {
                        setNeeds({ ...needs, phoneSocket: e.currentTarget.checked });
                        setCheck(undefined);
                      }}
                    />{" "}
                    {t("network.needsPhoneSocket")}
                  </label>
                  <button
                    type="button"
                    aria-pressed={checking}
                    onClick={() => {
                      setArmed(undefined);
                      setTrial(undefined);
                      setChecking(!checking);
                      setCheck(undefined);
                    }}
                  >
                    {checking ? t("network.checkStop") : t("network.checkStart")}
                  </button>
                </div>
                {checking && !check && <p class="network__hint">{t("network.checkTap")}</p>}
                {checking && check && (
                  <div class="network__check" role="status">
                    <p>{placeText(check.result, roomName, t, needs)}</p>
                    {check.suggestion ? (
                      <>
                        <p>
                          {t("network.suggestion", {
                            moved: check.suggestion.moved.toLocaleString(language),
                          })}{" "}
                          {placeText(check.suggestion, roomName, t, needs)}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            if (check.suggestion) checkAt(check.suggestion.position);
                          }}
                        >
                          {t("network.suggestionTake")}
                        </button>
                      </>
                    ) : (
                      !check.result.fine && <p>{t("network.noSuggestion")}</p>
                    )}
                    <p class="network__hint">{t("network.estimate")}</p>
                  </div>
                )}
              </section>

              <Hints house={house} language={language} t={t} />

              <section aria-labelledby="network-devices">
                <h2 id="network-devices">{t("network.devices")}</h2>
                {network.devices.length === 0 && <p>{t("network.noDevices")}</p>}
                <ul class="network__devices">
                  {[...onFloor, ...elsewhere].map((d) => (
                    <DeviceRow
                      key={d.id}
                      house={house}
                      device={d}
                      placed={onFloor.includes(d)}
                      armed={armed === d.id}
                      roomName={d.roomId ? roomName.get(d.roomId) : undefined}
                      clients={clients[d.id]}
                      language={language}
                      t={t}
                      onArm={() => {
                        setTrial(undefined);
                        setArmed(armed === d.id ? undefined : d.id);
                      }}
                      onRoom={(roomId) => {
                        const room = house.apartment.rooms.find((r) => r.id === roomId);
                        if (!room) return;
                        // Into the middle of the room; a tap in the plan places it exactly.
                        const c = room.area;
                        save(
                          putNetworkDevice(house, {
                            ...d,
                            roomId,
                            position: { x: c.x + c.width / 2, y: c.y + c.depth / 2 },
                          }),
                        );
                      }}
                      onChange={save}
                      onRemove={() => {
                        save(removeNetworkDevice(house, d.id));
                        setMessage(t("network.removed", { name: deviceName(d) }));
                      }}
                    />
                  ))}
                </ul>
                {sources.length > 0 && (
                  <div class="network__actions">
                    {sources.map((source) => (
                      <button
                        key={source.id}
                        type="button"
                        disabled={reading !== undefined}
                        onClick={() => {
                          void readFrom(source);
                        }}
                      >
                        {t("network.readFrom", { source: source.name })}
                      </button>
                    ))}
                  </div>
                )}
                <div class="network__add">
                  <label>
                    {t("network.addRole")}{" "}
                    <select
                      value={adding}
                      onChange={(e) => {
                        setAdding(e.currentTarget.value as NetworkRole);
                      }}
                    >
                      {NETWORK_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {t(ROLE_KEY[r])}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const made = newDevice(house, adding, t(ROLE_KEY[adding]));
                      save(made.house);
                      setTrial(undefined);
                      setArmed(made.id);
                      setMessage(t("network.addedPlace", { name: t(ROLE_KEY[adding]) }));
                    }}
                  >
                    {t("network.add")}
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>
      </Workspace>
    </>
  );
}

function Plan(props: {
  readonly box: { x: number; y: number; width: number; depth: number };
  readonly house: House;
  readonly floorId: string;
  readonly picture: string | undefined;
  readonly view: CoverageView | undefined;
  readonly devices: readonly NetworkDevice[];
  readonly trial: Trial | undefined;
  readonly trialMark: string;
  readonly check: { point: Point; suggestion: PlaceSuggestion | undefined } | undefined;
  readonly armed: string | undefined;
  readonly language: Language;
  readonly t: Translate;
  readonly onTap: (p: Point) => void;
}) {
  const { box, house, floorId, picture, view, devices, trial, check, armed, language, t, onTap } =
    props;
  const svg = useRef<SVGSVGElement>(null);
  const rooms = roomsOnFloor(house, floorId);
  const walls = wallsOnFloor(house, floorId);
  const openings = openingsOnFloor(house, floorId);
  const level = new Map(view?.rooms.map((r) => [r.roomId, r.level]));
  const pointOf = (e: MouseEvent): Point | undefined => {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return undefined;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  return (
    <svg
      ref={svg}
      class={`network__plan${armed || trial ? " network__plan--tap" : ""}`}
      viewBox={`${String(box.x)} ${String(box.y)} ${String(box.width)} ${String(box.depth)}`}
      role="img"
      aria-label={t("network.planLabel")}
      onClick={(e) => {
        const p = pointOf(e);
        if (p) onTap(p);
      }}
    >
      {rooms.map((r) => (
        <polygon
          key={r.id}
          class="network__room-shape"
          points={roomOutline(r)
            .map((p) => `${String(p.x)},${String(p.y)}`)
            .join(" ")}
        />
      ))}
      {picture && view && (
        <image
          href={picture}
          x={view.grid.x}
          y={view.grid.y}
          width={view.grid.columns * view.grid.step}
          height={view.grid.rows * view.grid.step}
          preserveAspectRatio="none"
        />
      )}
      {walls.length === 0 &&
        rooms.map((r) => (
          <polygon
            key={r.id}
            class="network__room-edge"
            points={roomOutline(r)
              .map((p) => `${String(p.x)},${String(p.y)}`)
              .join(" ")}
          />
        ))}
      {walls.map((w) => (
        <line
          key={w.id}
          class="network__wall"
          x1={w.start.x}
          y1={w.start.y}
          x2={w.end.x}
          y2={w.end.y}
          stroke-width={Math.max(w.thickness ?? 0.1, 0.06)}
        />
      ))}
      {openings.map((o) => (
        <line
          key={o.id}
          class={`network__opening network__opening--${o.kind}`}
          x1={o.start.x}
          y1={o.start.y}
          x2={o.end.x}
          y2={o.end.y}
        />
      ))}
      {rooms.map((r) => {
        const outline = roomOutline(r);
        const c = outline.reduce(
          (a, p) => ({ x: a.x + p.x / outline.length, y: a.y + p.y / outline.length }),
          {
            x: 0,
            y: 0,
          },
        );
        const l = level.get(r.id);
        return (
          <text key={r.id} class="network__label" x={c.x} y={c.y} text-anchor="middle">
            <tspan x={c.x}>{localize(r.name, language)}</tspan>
            {l && (
              <tspan x={c.x} dy="0.32" class="network__label-level">
                {t(LEVEL_KEY[l])}
              </tspan>
            )}
          </text>
        );
      })}
      {devices.map((d) => {
        const p = networkDevicePosition(house, d);
        if (!p) return null;
        return (
          <g
            key={d.id}
            class={`network__device${SENDING.includes(d.role) ? " network__device--sends" : ""}`}
          >
            <circle cx={p.x} cy={p.y} r={0.22} />
            <text x={p.x} y={p.y + 0.07} text-anchor="middle">
              {ROLE_MARK[d.role]}
            </text>
          </g>
        );
      })}
      {check && (
        <g class="network__check-mark">
          <rect x={check.point.x - 0.15} y={check.point.y - 0.1} width={0.3} height={0.2} />
        </g>
      )}
      {check?.suggestion && (
        <g class="network__check-mark network__check-mark--suggestion">
          <rect
            x={check.suggestion.position.x - 0.15}
            y={check.suggestion.position.y - 0.1}
            width={0.3}
            height={0.2}
          />
        </g>
      )}
      {trial && (
        <g class="network__device network__device--trial" data-id={TRIAL_ID}>
          <circle cx={trial.position.x} cy={trial.position.y} r={0.22} />
          <text x={trial.position.x} y={trial.position.y + 0.07} text-anchor="middle">
            {props.trialMark}
          </text>
        </g>
      )}
    </svg>
  );
}

function DeviceRow(props: {
  readonly house: House;
  readonly device: NetworkDevice;
  readonly placed: boolean;
  readonly armed: boolean;
  readonly roomName: string | undefined;
  readonly clients: number | undefined;
  readonly language: Language;
  readonly t: Translate;
  readonly onArm: () => void;
  readonly onRoom: (roomId: string) => void;
  readonly onChange: (next: House) => void;
  readonly onRemove: () => void;
}) {
  const { house, device: d, placed, armed, roomName, language, t } = props;
  const locked = d.source !== undefined;
  const source = d.source ? (SOURCE_NAME[d.source.integration] ?? d.source.integration) : undefined;
  return (
    <li class="network__device-row">
      <div class="network__device-head">
        <strong>{localize(d.name, language)}</strong>
        <span class="network__role">{t(ROLE_KEY[d.role])}</span>
        {source && <span class="network__source">{t("network.from", { source })}</span>}
      </div>
      <p class="network__where">
        {placed && roomName ? t("network.inRoom", { room: roomName }) : t("network.notPlaced")}
        {props.clients !== undefined && <> · {t("network.clients", { count: props.clients })}</>}
      </p>
      {SENDING.includes(d.role) && (
        <ul class="network__radios">
          {(BANDS_OF[d.role] ?? []).map((band) => {
            const radio = d.radios?.find((r) => r.band === band);
            const name = bandText(band, t);
            if (band === "dect") {
              const count = handsetsOf(house, d.id).length;
              return locked && !radio ? null : (
                <li key={band}>
                  {locked ? (
                    name
                  ) : (
                    <label>
                      <input
                        type="checkbox"
                        checked={radio !== undefined}
                        onChange={(e) => {
                          props.onChange(toggleRadio(house, d.id, band, e.currentTarget.checked));
                        }}
                      />{" "}
                      {name}
                    </label>
                  )}
                  {radio && <> · {t("network.handsets", { count, max: maxHandsetsOf(d) })}</>}
                </li>
              );
            }
            if (locked) {
              return radio ? (
                <li key={band}>
                  {name}:{" "}
                  {radio.channel
                    ? t("network.channel", { channel: radio.channel })
                    : t("network.channelAuto")}
                  {radio.width ? `, ${t("network.width", { width: radio.width })}` : ""}
                </li>
              ) : null;
            }
            return (
              <li key={band}>
                <label>
                  <input
                    type="checkbox"
                    checked={radio !== undefined}
                    onChange={(e) => {
                      props.onChange(toggleRadio(house, d.id, band, e.currentTarget.checked));
                    }}
                  />{" "}
                  {name}
                </label>
                {radio && (
                  <label>
                    {" "}
                    {t("network.channelLabel")}{" "}
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={233}
                      value={radio.channel ?? ""}
                      onChange={(e) => {
                        const n = Number.parseInt(e.currentTarget.value, 10);
                        props.onChange(
                          setChannel(
                            house,
                            d.id,
                            band,
                            Number.isFinite(n) && n > 0 ? n : undefined,
                          ),
                        );
                      }}
                    />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {d.role === "phone" && (
        <Attach
          house={house}
          device={d}
          kind="dect"
          language={language}
          t={t}
          onChange={props.onChange}
        />
      )}
      {ON_A_LINE.includes(d.role) && (
        <Attach
          house={house}
          device={d}
          kind="line"
          language={language}
          t={t}
          onChange={props.onChange}
        />
      )}
      {d.role === "socket" && (
        <label class="network__attach">
          {t("network.connectorLabel")}{" "}
          <select
            value={d.connector ?? "tae_nfn"}
            disabled={locked}
            onChange={(e) => {
              props.onChange(setConnector(house, d.id, e.currentTarget.value as Connector));
            }}
          >
            {CONNECTORS.map((c) => (
              <option key={c} value={c}>
                {t(CONNECTOR_KEY[c])}
              </option>
            ))}
          </select>
        </label>
      )}
      <div class="network__device-actions">
        <button type="button" aria-pressed={armed} onClick={props.onArm}>
          {armed ? t("network.placing") : t("network.place")}
        </button>
        <label>
          {t("network.room")}{" "}
          <select
            value={d.roomId ?? ""}
            onChange={(e) => {
              props.onRoom(e.currentTarget.value);
            }}
          >
            <option value="" disabled>
              {t("network.chooseRoom")}
            </option>
            {house.apartment.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {localize(r.name, language)}
              </option>
            ))}
          </select>
        </label>
        {!locked && (
          <button type="button" onClick={props.onRemove}>
            {t("network.remove")}
          </button>
        )}
      </div>
      {locked && <p class="network__locked">{t("network.lockedHint", { source: source ?? "" })}</p>}
    </li>
  );
}

const WIFI_KEY: Record<CoverageLevel, MessageKey> = {
  good: "network.placeWifi.good",
  enough: "network.placeWifi.enough",
  weak: "network.placeWifi.weak",
  none: "network.placeWifi.none",
};

const DECT_KEY: Record<CoverageLevel, MessageKey> = {
  good: "network.placeDect.good",
  enough: "network.placeDect.enough",
  weak: "network.placeDect.weak",
  none: "network.placeDect.none",
};

/**
 * Picks what a device hangs on: a handset its DECT base, a base, fax or phone
 * a phone socket or a box on the network (IP-DECT, often with PoE).
 */
function Attach(props: {
  readonly house: House;
  readonly device: NetworkDevice;
  readonly kind: "dect" | "line";
  readonly language: Language;
  readonly t: Translate;
  readonly onChange: (next: House) => void;
}) {
  const { house, device, kind, language, t } = props;
  const targets = networkOf(house).devices.filter((x) =>
    x.id === device.id
      ? false
      : kind === "dect"
        ? (x.radios ?? []).some((r) => r.band === "dect")
        : x.role === "socket" || x.role === "router" || x.role === "switch",
  );
  const current = attachedTo(house, device.id, kind) ?? "";
  return (
    <label class="network__attach">
      {t(kind === "dect" ? "network.baseLabel" : "network.lineLabel")}{" "}
      <select
        value={current}
        onChange={(e) => {
          props.onChange(attachTo(house, device.id, kind, e.currentTarget.value || undefined));
        }}
      >
        <option value="">{t("network.nothing")}</option>
        {targets.map((x) => (
          <option key={x.id} value={x.id}>
            {localize(x.name, language)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A place in words: room, Wi-Fi, DECT and the sockets it needs. */
function placeText(
  c: PlaceCheck,
  roomName: ReadonlyMap<string, string>,
  t: Translate,
  needs: { readonly power: boolean; readonly phoneSocket: boolean } = {
    power: false,
    phoneSocket: false,
  },
): string {
  const parts = [
    c.roomId
      ? t("network.placeIn", { room: roomName.get(c.roomId) ?? "" })
      : t("network.placeOutside"),
    ...(c.wifi ? [t(WIFI_KEY[c.wifi])] : []),
    ...(c.socket !== undefined
      ? [t("network.placeSocket", { metres: c.socket.toLocaleString() })]
      : needs.power
        ? [t("network.placeNoSocket")]
        : []),
    ...(c.dect ? [t(DECT_KEY[c.dect])] : []),
    ...(c.phoneSocket !== undefined
      ? [t("network.placePhoneSocket", { metres: c.phoneSocket.toLocaleString() })]
      : needs.phoneSocket
        ? [t("network.placeNoPhoneSocket")]
        : []),
  ];
  return parts.join(" ");
}

/** The calm hints about the network (#467 step 9). */
function Hints({ house, language, t }: { house: House; language: Language; t: Translate }) {
  const hints = useMemo(() => networkHints(house), [house]);
  if (hints.length === 0) return null;
  const devices = new Map(networkOf(house).devices.map((d) => [d.id, localize(d.name, language)]));
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, localize(r.name, language)]));
  const text = (h: NetworkHint): string => {
    switch (h.kind) {
      case "same_channel":
        return t("network.hint.sameChannel", {
          a: devices.get(h.deviceIds[0]) ?? "",
          b: devices.get(h.deviceIds[1]) ?? "",
          band: String(h.band).replace(".", t("network.decimal")),
          channel: h.channel,
        });
      case "no_coverage":
        return t("network.hint.noCoverage", { room: rooms.get(h.roomId) ?? "" });
      case "not_linked":
        return t("network.hint.notLinked", { name: devices.get(h.deviceId) ?? "" });
      case "not_placed":
        return t("network.hint.notPlaced", { name: devices.get(h.deviceId) ?? "" });
      case "too_many_handsets":
        return t("network.hint.tooManyHandsets", {
          name: devices.get(h.deviceId) ?? "",
          count: h.count,
          max: h.max,
        });
      case "weak_dect":
        return t(h.level === "weak" ? "network.hint.weakDect" : "network.hint.noDect", {
          name: devices.get(h.deviceId) ?? "",
        });
    }
  };
  return (
    <section aria-labelledby="network-hints">
      <h2 id="network-hints">{t("network.hints")}</h2>
      <ul class="network__hints">
        {hints.map((h, i) => (
          <li key={String(i)}>{text(h)}</li>
        ))}
      </ul>
    </section>
  );
}
