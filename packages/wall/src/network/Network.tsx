import {
  CONNECTORS,
  handsetsOf,
  maxHandsetsOf,
  type Connector,
  activeHome,
  applyNetworkReading,
  networkHints,
  type NetworkHint,
  localize,
  networkDevicePosition,
  networkOf,
  putNetworkDevice,
  removeNetworkDevice,
  type House,
  type NetworkDevice,
  type NetworkRole,
  type RadioBand,
} from "@domusvox/core";
import { Fragment } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";
import { attachTo, attachedTo, setChannel, setConnector, toggleRadio } from "./model.ts";
import {
  ReadProblemError,
  networkSources,
  readNetwork,
  setNetworkHome,
  type NetworkSource,
} from "./network-client.ts";
import { equipmentAnchor, planHref, useEquipmentTarget } from "../plan-editor/plan-links.ts";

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

/**
 * The home network in the Workbench (#467) as a list (#609): every box, from
 * the plan or read from a FRITZ!Box, Omada or UniFi, with its radios,
 * channels and links, and the hints. Boxes are placed and their coverage is
 * seen in the floor plan editor with the Network topic. Boxes read from a
 * system are locked; their room is still the person's to set.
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
  // Opened from the floor plan on one row (#equipment-…): that row in view.
  useEquipmentTarget(house !== undefined);
  const [message, setMessage] = useState("");
  const [sources, setSources] = useState<readonly NetworkSource[]>([]);
  const [reading, setReading] = useState<string | undefined>();
  // Connected clients per box from the last reading: shown, never stored.
  const [clients, setClients] = useState<Readonly<Record<string, number>>>({});

  const [sourcesRound, setSourcesRound] = useState(0);
  useEffect(() => {
    void networkSources(open?.id).then(setSources);
  }, [open?.id, sourcesRound]);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.network"), open?.name ?? null);
  }, [language, t, open?.name]);

  const save = (next: House) => {
    saveSetup({ ...loadSetup(), house: next }, "network");
    setHouse(next);
  };

  const header = (
    <AppHeader
      area="workbench"
      t={t}
      language={language}
      onLanguage={setLanguage}
      homeName={open?.name ?? null}
    />
  );

  if (!house || house.apartment.rooms.length === 0) {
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
  const floorLevel = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const floorOfRoom = new Map(house.apartment.rooms.map((r) => [r.id, r.floorId]));
  // Floor by floor from the bottom, then the boxes without a room.
  const level = (d: NetworkDevice) => {
    const floorId = d.roomId ? floorOfRoom.get(d.roomId) : undefined;
    return floorId === undefined ? Infinity : (floorLevel.get(floorId) ?? Infinity);
  };
  const devices = [...network.devices].sort((a, b) => level(a) - level(b));
  const deviceName = (d: NetworkDevice) => localize(d.name, language);

  const readFrom = async (source: NetworkSource) => {
    setReading(source.id);
    setMessage(t("network.reading", { source: source.name }));
    try {
      const result = applyNetworkReading(house, await readNetwork(source.id, open?.id));
      if (result.house !== house) save(result.house);
      // A home network lies in one home: the first home that reads a system keeps it.
      if (source.home === undefined && open) {
        await setNetworkHome(source.id, open.id, true).catch(() => undefined);
        setSourcesRound((n) => n + 1);
      }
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

  return (
    <>
      {header}
      <Workspace area="workbench" current="network" t={t}>
        <div class="network">
          <h1>{t("view.network")}</h1>
          <UpdateNotice t={t} />
          <p>{t("network.introList")}</p>
          <p>
            <a class="button" href="./plan-editor.html">
              {t("network.showInPlan")}
            </a>
          </p>
          {message && (
            <p class="network__message" role="status">
              {message}
            </p>
          )}

          <Hints house={house} language={language} t={t} />

          <section aria-labelledby="network-devices">
            <h2 id="network-devices">{t("network.devices")}</h2>
            {network.devices.length === 0 && <p>{t("network.noDevicesPlan")}</p>}
            <ul class="network__devices">
              {devices.map((d) => (
                <DeviceRow
                  key={d.id}
                  house={house}
                  device={d}
                  roomName={d.roomId ? roomName.get(d.roomId) : undefined}
                  clients={clients[d.id]}
                  language={language}
                  t={t}
                  onRoom={(roomId) => {
                    const room = house.apartment.rooms.find((r) => r.id === roomId);
                    if (!room) return;
                    // Into the middle of the room; the floor plan editor places it exactly.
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
            {open && sources.length > 0 && (
              <ul class="network__homes">
                {sources.map((source) => (
                  <li key={source.id}>
                    {source.home === undefined ? (
                      t("network.noHomeYet", { source: source.name, home: open.name })
                    ) : (
                      <>
                        {t("network.ofThisHome", { source: source.name, home: open.name })}{" "}
                        <button
                          type="button"
                          onClick={() => {
                            void setNetworkHome(source.id, open.id, false)
                              .then(() => {
                                setMessage(t("network.letGo", { source: source.name }));
                                setSourcesRound((n) => n + 1);
                              })
                              .catch(() => {
                                setMessage(t("network.letGoFailed", { source: source.name }));
                              });
                          }}
                        >
                          {t("network.letGoButton")}
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <CableHelp t={t} />
        </div>
      </Workspace>
    </>
  );
}

function DeviceRow(props: {
  readonly house: House;
  readonly device: NetworkDevice;
  readonly roomName: string | undefined;
  readonly clients: number | undefined;
  readonly language: Language;
  readonly t: Translate;
  readonly onRoom: (roomId: string) => void;
  readonly onChange: (next: House) => void;
  readonly onRemove: () => void;
}) {
  const { house, device: d, roomName, language, t } = props;
  const placed = networkDevicePosition(house, d) !== undefined;
  const locked = d.source !== undefined;
  const source = d.source ? (SOURCE_NAME[d.source.integration] ?? d.source.integration) : undefined;
  return (
    <li class="network__device-row" id={equipmentAnchor(d.id)}>
      <div class="network__device-head">
        <strong>{localize(d.name, language)}</strong>
        <span class="network__role">{t(ROLE_KEY[d.role])}</span>
        {source && <span class="network__source">{t("network.from", { source })}</span>}
      </div>
      <p class="network__where">
        {placed && roomName ? t("network.inRoom", { room: roomName }) : t("network.notPlaced")}
        {props.clients !== undefined && <> · {t("network.clients", { count: props.clients })}</>}
        {d.attachedTo && (
          <>
            {" · "}
            <a href={planHref(d.attachedTo)}>{t("equipment.showInPlan")}</a>
          </>
        )}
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

/**
 * What the print on a network cable says (category, shielding, wire gauge,
 * fire class). Made-up but typical examples; the sheath colour is not
 * standardised and tells nothing about the category.
 */
const CABLE_PRINTS = [
  "CAT.7 S/FTP 4x2xAWG23/1 1000 MHz LSOH Dca-s2,d2,a1 0123 m",
  "CAT.6A U/FTP 4x2xAWG23/1 500 MHz LSZH Eca",
  "CAT.5e U/UTP 4x2xAWG24/1 PVC",
  "Cat.6A S/FTP 4x2xAWG26/7 PATCH",
] as const;
const CABLE_PARTS = ["category", "shield", "awg", "fire"] as const;

function CableHelp({ t }: { readonly t: Translate }) {
  return (
    <details class="network__cable-help">
      <summary>{t("network.cable.title")}</summary>
      <p>{t("network.cable.intro")}</p>
      <ul class="network__cable-prints">
        {CABLE_PRINTS.map((print, n) => (
          <li key={print}>
            <code>{print}</code>
            <span>{t(`network.cable.example${String(n + 1)}` as MessageKey)}</span>
          </li>
        ))}
      </ul>
      <dl class="network__cable-parts">
        {CABLE_PARTS.map((part) => (
          <Fragment key={part}>
            <dt>{t(`network.cable.${part}` as MessageKey)}</dt>
            <dd>{t(`network.cable.${part}Text` as MessageKey)}</dd>
          </Fragment>
        ))}
      </dl>
    </details>
  );
}
