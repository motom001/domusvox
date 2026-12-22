import {
  cancelPairing,
  changeTablet,
  createPairing,
  listTablets,
  pairThisDevice,
  removeTablet,
  clearPin,
  pinIsSet,
  setPin,
  sendTabletCommand,
  tabletStatus,
  TabletError,
  type TabletAction,
  type TabletStatus,
  type Me,
  type Pairing,
  type Role,
  type TabletInfo,
  type TabletScope,
  type ZoneRole,
} from "@domusvox/hub";
import { Fragment } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { askAgain, useMe } from "../access.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { currentHome, loadHomes, setPageTitle } from "../homes/store.ts";
import { loadOwnHouse } from "../setup/state.ts";
import { localize, zonesOf, type House } from "@domusvox/core";
import type { TabletStart } from "@domusvox/hub";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { QrCode } from "./qr.tsx";
import { KioskPanel } from "./KioskPanel.tsx";
import { Share } from "./Share.tsx";

const ROLE_KEY: Record<Role, MessageKey> = {
  view: "tablets.role.view",
  switch: "tablets.role.switch",
  setup: "tablets.role.setup",
};
const ROLE_HINT: Record<Role, MessageKey> = {
  view: "tablets.role.viewHint",
  switch: "tablets.role.switchHint",
  setup: "tablets.role.setupHint",
};
const ROLES: readonly Role[] = ["view", "switch", "setup"];

/** How often online, version and battery are asked again (#416). */
const STATUS_MS = 10_000;

/** How often the list is asked again while a code waits, to say when the tablet arrived. */
const WAIT_MS = 3000;

/** The home a tablet belongs to: the one of its flats, or the one it hangs in; undefined: every home. */
export function homeOf(tablet: TabletInfo): string | undefined {
  return tablet.scope?.home ?? tablet.home;
}

/** The tablets shown with the open home: its own and those of every home. */
export function tabletsOfHome(
  tablets: readonly TabletInfo[],
  homeId: string | undefined,
): { readonly shown: readonly TabletInfo[]; readonly elsewhere: number } {
  if (homeId === undefined) return { shown: tablets, elsewhere: 0 };
  const shown = tablets.filter((x) => {
    const home = homeOf(x);
    return home === undefined || home === homeId;
  });
  return { shown, elsewhere: tablets.length - shown.length };
}

/** "ABCD-EFGH": easier to read aloud and to type. */
export function showCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** The address a tablet opens to pair, with the code after "#" so it never reaches a log. */
export function pairLink(code: string, page: URL = new URL(window.location.href)): string {
  return new URL(`./pair.html#code=${code}`, page).href;
}

function when(iso: string | undefined, language: Language, t: Translate): string {
  if (!iso) return t("tablets.never");
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(iso),
  );
}

/**
 * The tablets of this DomusVox in the Workbench (#413, #414): pair one with a
 * QR code, see when each was last seen, change its role, remove it.
 */
export function Tablets({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const me = useMe();
  const [tablets, setTablets] = useState<readonly TabletInfo[] | undefined>();
  const [round, setRound] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.tablets"), currentHome()?.name ?? null);
  }, [language, t]);

  useEffect(() => {
    if (!me?.server) return;
    let gone = false;
    listTablets({ base: "." })
      .then(({ tablets: found }) => {
        if (!gone) setTablets(found);
      })
      .catch(() => {
        if (!gone) setTablets([]);
      });
    return () => {
      gone = true;
    };
  }, [me, round]);
  const reload = () => {
    setRound((n) => n + 1);
  };

  // Online, version and battery of each tablet (#416), asked again every few seconds.
  const [status, setStatus] = useState<Readonly<Record<string, TabletStatus>>>({});
  useEffect(() => {
    if (!me?.server || me.open) return;
    let gone = false;
    const ask = () => {
      tabletStatus({ base: "." })
        .then((found) => {
          if (!gone) setStatus(found);
        })
        .catch(() => undefined);
    };
    ask();
    const timer = window.setInterval(ask, STATUS_MS);
    return () => {
      gone = true;
      window.clearInterval(timer);
    };
  }, [me, round]);

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="tablets" t={t}>
        <div class="tablets">
          <h1>{t("tablets.title")}</h1>
          <p>{t("tablets.intro")}</p>
          {me && !me.server && <p class="note">{t("tablets.noServer")}</p>}
          {me?.server && me.open && <FirstDevice t={t} />}
          {me?.server && !me.open && tablets && (
            <TabletList
              tablets={tabletsOfHome(tablets, currentHome()?.id).shown}
              status={status}
              me={me}
              t={t}
              language={language}
              onChanged={reload}
              onMessage={setMessage}
            />
          )}
          {me?.server &&
            !me.open &&
            tablets &&
            tabletsOfHome(tablets, currentHome()?.id).elsewhere > 0 && (
              <p class="note">
                {t("tablets.elsewhere", {
                  count: tabletsOfHome(tablets, currentHome()?.id).elsewhere,
                })}
              </p>
            )}
          <p role="status" class={message ? "result result--info" : "visually-hidden"}>
            {message}
          </p>
          {me?.server && (
            <AddTablet t={t} known={tablets ?? []} home={currentHome()} onPaired={reload} />
          )}
          {me?.server && <Share t={t} />}
          {me?.server && !me.open && <PinSettings t={t} />}
        </div>
      </Workspace>
    </>
  );
}

/** No tablet paired yet: everyone may do everything; pair this device first, as the one that sets up. */
function FirstDevice({ t }: { readonly t: Translate }) {
  const [name, setName] = useState(() => t("tablets.firstName"));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <section class="tablets__first" aria-labelledby="tablets-first">
      <h2 id="tablets-first">{t("tablets.openTitle")}</h2>
      <p>{t("tablets.open")}</p>
      <form
        class="tablets__form"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setFailed(false);
          void (async () => {
            try {
              const pairing = await createPairing(name, "setup", { base: "." });
              await pairThisDevice(pairing.code, {}, { base: "." });
              await askAgain();
              // Every part of the page asks again with this device's key.
              window.location.reload();
            } catch {
              setFailed(true);
            } finally {
              setBusy(false);
            }
          })();
        }}
      >
        <label>
          {t("tablets.name")}
          <input
            value={name}
            maxLength={60}
            required
            onInput={(e) => {
              setName(e.currentTarget.value);
            }}
          />
        </label>
        <button type="submit" class="primary" disabled={busy}>
          {t("tablets.pairThis")}
        </button>
      </form>
      {failed && <p class="result result--bad">{t("tablets.failed")}</p>}
    </section>
  );
}

function TabletList({
  tablets,
  status,
  me,
  t,
  language,
  onChanged,
  onMessage,
}: {
  readonly tablets: readonly TabletInfo[];
  readonly status: Readonly<Record<string, TabletStatus>>;
  readonly me: Me;
  readonly t: Translate;
  readonly language: Language;
  readonly onChanged: () => void;
  readonly onMessage: (message: string | null) => void;
}) {
  const [removing, setRemoving] = useState<string | undefined>();
  const sort = useTableSort<(typeof tablets)[number]>({
    name: (x) => x.name,
    role: (x) => (x.scope ? undefined : t(ROLE_KEY[x.role])),
    home: (x) => homeName(homeOf(x)),
    lastSeen: (x) => x.lastSeen,
  });
  const [starting, setStarting] = useState<string | undefined>();
  // The tablet whose Fully Kiosk panel is open (#417).
  const [kiosk, setKiosk] = useState<string | undefined>();
  // The tablet whose rights per flat are open (#500).
  const [zoning, setZoning] = useState<string | undefined>();
  // The floors and rooms of the open home, to choose a start from (#415).
  const house = useMemo(() => {
    const own = loadOwnHouse();
    return own.kind === "mine" ? own.house : undefined;
  }, []);
  const homeId = currentHome()?.id;
  const homes = useMemo(() => loadHomes().homes, []);
  const homeName = (id: string | undefined) =>
    id === undefined
      ? t("tablets.allHomes")
      : (homes.find((h) => h.id === id)?.name ?? t("tablets.unknownHome"));
  const explain = (error: unknown) => {
    onMessage(
      error instanceof TabletError && error.reason === "lastSetup"
        ? t("tablets.lastSetup")
        : error instanceof TabletError && error.reason === "homeNeeded"
          ? t("tablets.homeNeeded")
          : t("tablets.failed"),
    );
  };
  return (
    <div class="homes__table-wrap">
      <table class="homes__table tablets__table">
        <caption class="visually-hidden">{t("tablets.title")}</caption>
        <thead>
          <tr>
            <SortHeader sort={sort} column="name" t={t}>
              {t("tablets.name")}
            </SortHeader>
            <SortHeader sort={sort} column="role" t={t}>
              {t("tablets.role")}
            </SortHeader>
            <SortHeader sort={sort} column="home" t={t}>
              {t("tablets.home")}
            </SortHeader>
            <th scope="col">{t("tablets.start")}</th>
            <SortHeader sort={sort} column="lastSeen" t={t}>
              {t("tablets.lastSeen")}
            </SortHeader>
            <th scope="col">
              <span class="visually-hidden">{t("tablets.actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sort.apply(tablets).map((tablet) => {
            const self = tablet.id === me.tablet?.id;
            return (
              <Fragment key={tablet.id}>
                <tr>
                  <th scope="row">
                    {tablet.name}
                    {self && <span class="tablets__self"> · {t("tablets.thisDevice")}</span>}
                    {tablet.kind === "hub" && (
                      <span class="tablets__self"> · {t("share.hub")}</span>
                    )}
                    {!self && <StatusLine status={status[tablet.id]} t={t} />}
                  </th>
                  <td>
                    {!tablet.scope && (
                      <select
                        aria-label={t("tablets.roleOf", { name: tablet.name })}
                        value={tablet.role}
                        onChange={(e) => {
                          const role = e.currentTarget.value as Role;
                          onMessage(null);
                          // Only a tablet that sets up belongs to every home; the others to the open one.
                          const home =
                            role !== "setup" && homeOf(tablet) === undefined && homeId
                              ? { home: homeId }
                              : {};
                          changeTablet(tablet.id, { role, ...home }, { base: "." })
                            .then(() => {
                              onMessage(
                                t("tablets.roleChanged", {
                                  name: tablet.name,
                                  role: t(ROLE_KEY[role]),
                                }),
                              );
                              onChanged();
                            })
                            .catch((error: unknown) => {
                              explain(error);
                              onChanged();
                            });
                        }}
                      >
                        {ROLES.map((role) => (
                          <option key={role} value={role}>
                            {t(ROLE_KEY[role])}
                          </option>
                        ))}
                      </select>
                    )}
                    {(tablet.scope !== undefined ||
                      (house !== undefined && zonesOf(house).length > 0)) && (
                      <button
                        type="button"
                        class="toggle"
                        aria-expanded={zoning === tablet.id}
                        aria-label={t("tablets.zonesOf", {
                          name: tablet.name,
                          zones: scopeText(tablet.scope, house, language, t),
                        })}
                        onClick={() => {
                          setZoning(zoning === tablet.id ? undefined : tablet.id);
                        }}
                      >
                        {scopeText(tablet.scope, house, language, t)}
                      </button>
                    )}
                  </td>
                  <td>
                    <select
                      aria-label={t("tablets.homeOf", { name: tablet.name })}
                      value={homeOf(tablet) ?? ""}
                      onChange={(e) => {
                        const value = e.currentTarget.value;
                        onMessage(null);
                        changeTablet(
                          tablet.id,
                          { home: value === "" ? null : value },
                          { base: "." },
                        )
                          .then(() => {
                            onMessage(
                              t("tablets.homeChanged", {
                                name: tablet.name,
                                home: homeName(value === "" ? undefined : value),
                              }),
                            );
                            onChanged();
                          })
                          .catch((error: unknown) => {
                            explain(error);
                            onChanged();
                          });
                      }}
                    >
                      {homes.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                      {homeOf(tablet) !== undefined &&
                        !homes.some((h) => h.id === homeOf(tablet)) && (
                          <option value={homeOf(tablet)}>{t("tablets.unknownHome")}</option>
                        )}
                      {(tablet.role === "setup" || homeOf(tablet) === undefined) && (
                        <option value="">{t("tablets.allHomes")}</option>
                      )}
                    </select>
                  </td>
                  <td>
                    <button
                      type="button"
                      class="toggle"
                      aria-expanded={starting === tablet.id}
                      aria-label={t("tablets.startOf", {
                        name: tablet.name,
                        start: startText(tablet.start, house, language, t),
                      })}
                      onClick={() => {
                        setStarting(starting === tablet.id ? undefined : tablet.id);
                      }}
                    >
                      {startText(tablet.start, house, language, t)}
                    </button>
                  </td>
                  <td>
                    {status[tablet.id]?.online
                      ? t("tablets.onlineNow")
                      : when(tablet.lastSeen, language, t)}
                  </td>
                  <td>
                    <div class="homes__row-actions">
                      {removing === tablet.id ? (
                        <>
                          <span>{t("tablets.removeAsk", { name: tablet.name })}</span>
                          <button
                            type="button"
                            class="primary"
                            onClick={() => {
                              setRemoving(undefined);
                              removeTablet(tablet.id, { base: "." })
                                .then(() => {
                                  onMessage(t("tablets.removed", { name: tablet.name }));
                                  if (self) window.location.reload();
                                  onChanged();
                                })
                                .catch(explain);
                            }}
                          >
                            {t("tablets.removeYes")}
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
                        <>
                          {!self && status[tablet.id]?.online && (
                            <CareButtons tablet={tablet} t={t} onMessage={onMessage} />
                          )}
                          {!self && (
                            <button
                              type="button"
                              aria-expanded={kiosk === tablet.id}
                              aria-label={t("kiosk.title", { name: tablet.name })}
                              onClick={() => {
                                setKiosk(kiosk === tablet.id ? undefined : tablet.id);
                              }}
                            >
                              {t("kiosk.open")}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setRemoving(tablet.id);
                            }}
                          >
                            {t("tablets.remove")}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
                {kiosk === tablet.id && (
                  <tr class="homes__panel">
                    <td colSpan={6}>
                      <KioskPanel tablet={tablet} t={t} />
                    </td>
                  </tr>
                )}
                {zoning === tablet.id && (
                  <tr class="homes__panel">
                    <td colSpan={6}>
                      <ZoneRights
                        tablet={tablet}
                        house={house}
                        homeId={homeId}
                        t={t}
                        language={language}
                        onDone={(saved) => {
                          setZoning(undefined);
                          if (saved) {
                            onMessage(t("tablets.zonesSaved", { name: tablet.name }));
                            onChanged();
                          }
                        }}
                        onFailed={explain}
                      />
                    </td>
                  </tr>
                )}
                {starting === tablet.id && (
                  <tr class="homes__panel">
                    <td colSpan={6}>
                      <StartForm
                        tablet={tablet}
                        house={house}
                        homeId={homeId}
                        t={t}
                        language={language}
                        onDone={(saved) => {
                          setStarting(undefined);
                          if (saved) {
                            onMessage(t("tablets.startSaved", { name: tablet.name }));
                            onChanged();
                          }
                        }}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** "Add a tablet": name and role, then a QR code and a short code that work once for 10 minutes. */
function AddTablet({
  t,
  known,
  home,
  onPaired,
}: {
  readonly t: Translate;
  readonly known: readonly TabletInfo[];
  /** The open home, which the new tablet belongs to. */
  readonly home: { readonly id: string; readonly name: string } | undefined;
  readonly onPaired: () => void;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("switch");
  // Only a tablet that sets up may belong to every home, and only when asked for.
  const [everyHome, setEveryHome] = useState(false);
  const forEveryHome = role === "setup" && (everyHome || !home);
  const [pairing, setPairing] = useState<Pairing | undefined>();
  const [arrived, setArrived] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);
  // The tablets there were when the code was made; a new one in the list is the one that came.
  const [before, setBefore] = useState<ReadonlySet<string>>(new Set());

  // While a code waits: ask the list again to say when the tablet arrived, and count down.
  useEffect(() => {
    if (!pairing) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      void listTablets({ base: "." })
        .then(({ tablets }) => {
          const fresh = tablets.find((x) => !before.has(x.id));
          if (fresh) {
            setPairing(undefined);
            setArrived(fresh.name);
            setName("");
            onPaired();
          }
        })
        .catch(() => undefined);
    }, WAIT_MS);
    return () => {
      clearInterval(timer);
    };
  }, [pairing, before, onPaired]);

  const left = pairing ? Math.max(0, Date.parse(pairing.expires) - now) : 0;
  const minutes = Math.ceil(left / 60_000);

  return (
    <section class="tablets__add" aria-labelledby="tablets-add">
      <h2 id="tablets-add">{t("tablets.add")}</h2>
      {!pairing && (
        <form
          class="tablets__form"
          onSubmit={(event) => {
            event.preventDefault();
            setFailed(false);
            setArrived(undefined);
            createPairing(name, role, { base: "." }, "tablet", forEveryHome ? undefined : home?.id)
              .then((p) => {
                setBefore(new Set(known.map((k) => k.id)));
                setNow(Date.now());
                setPairing(p);
              })
              .catch(() => {
                setFailed(true);
              });
          }}
        >
          <label>
            {t("tablets.name")}
            <input
              value={name}
              maxLength={60}
              required
              placeholder={t("tablets.namePlaceholder")}
              onInput={(e) => {
                setName(e.currentTarget.value);
              }}
            />
          </label>
          <fieldset class="tablets__roles">
            <legend>{t("tablets.role")}</legend>
            {ROLES.map((r) => (
              <label key={r} class="tablets__role">
                <input
                  type="radio"
                  name="tablet-role"
                  value={r}
                  checked={role === r}
                  onChange={() => {
                    setRole(r);
                  }}
                />
                <span>
                  <strong>{t(ROLE_KEY[r])}</strong> {t(ROLE_HINT[r])}
                </span>
              </label>
            ))}
            {home && (
              <p class="form-hint" id="tablets-add-home">
                {forEveryHome
                  ? t("tablets.addEveryHome")
                  : t("tablets.addToHome", { home: home.name })}
              </p>
            )}
            {!home && role !== "setup" && <p class="form-hint">{t("tablets.homeNeeded")}</p>}
            {home && role === "setup" && (
              <label class="form-choice">
                <input
                  type="checkbox"
                  checked={everyHome}
                  aria-describedby="tablets-add-home"
                  onChange={(e) => {
                    setEveryHome(e.currentTarget.checked);
                  }}
                />
                <span>{t("tablets.everyHome")}</span>
              </label>
            )}
          </fieldset>
          <button type="submit" class="primary" disabled={!home && role !== "setup"}>
            {t("tablets.showCode")}
          </button>
        </form>
      )}
      {pairing && (
        <div class="tablets__pairing">
          <QrCode
            text={pairLink(pairing.code)}
            label={t("tablets.qrLabel", { name: pairing.name })}
          />
          <div>
            <p>{t("tablets.scan", { name: pairing.name })}</p>
            <p>
              {t("tablets.orType")} <code class="tablets__code">{showCode(pairing.code)}</code>
            </p>
            <p class="note">
              {left > 0 ? t("tablets.validFor", { count: minutes }) : t("tablets.expired")}
            </p>
            <button
              type="button"
              onClick={() => {
                void cancelPairing(pairing.code, { base: "." }).catch(() => undefined);
                setPairing(undefined);
              }}
            >
              {t("tablets.cancel")}
            </button>
          </div>
        </div>
      )}
      {arrived && (
        <p role="status" class="result result--good">
          {t("tablets.arrived", { name: arrived })}
        </p>
      )}
      {failed && <p class="result result--bad">{t("tablets.failed")}</p>}
    </section>
  );
}

const VIEW_KEY: Record<NonNullable<TabletStart["view"]>, MessageKey> = {
  glance: "view.glance",
  plan: "view.plan",
  list: "view.list",
  "3d": "view.3d",
};

/** "Ground floor · Hallway · Plan", or "As the address says" for no start. */
export function startText(
  start: TabletStart,
  house: House | undefined,
  language: Language,
  t: Translate,
): string {
  const parts: string[] = [];
  const floor = house?.building.floors.find((f) => f.id === start.floor);
  const room = house?.apartment.rooms.find((r) => r.id === start.room);
  if (floor) parts.push(localize(floor.name, language));
  if (room) parts.push(localize(room.name, language));
  if (start.view) parts.push(t(VIEW_KEY[start.view]));
  return parts.length > 0 ? parts.join(" · ") : t("tablets.startNone");
}

const ZONE_ROLE_KEY: Record<ZoneRole, MessageKey> = {
  view: "tablets.role.view",
  switch: "tablets.role.switch",
  setup: "tablets.role.setupFlat",
};

/** "Whole house", or the flats a tablet may see with what it may do there (#500). */
export function scopeText(
  scope: TabletScope | undefined,
  house: House | undefined,
  language: Language,
  t: Translate,
): string {
  if (!scope) return t("tablets.wholeHouse");
  const zones = house ? zonesOf(house) : [];
  return scope.zones
    .map((grant) => {
      const zone = zones.find((z) => z.id === grant.zone);
      const name = zone ? localize(zone.name, language) : t("tablets.zoneGone");
      return `${name} (${t(ZONE_ROLE_KEY[grant.role])})`;
    })
    .join(", ");
}

/**
 * Rights per flat (#500, D69): for each flat of the open home, not visible,
 * view or switch. An allow list: what is in no chosen flat, the tablet does
 * not see. "Whole house" gives everything back with the tablet's role.
 */
function ZoneRights({
  tablet,
  house,
  homeId,
  t,
  language,
  onDone,
  onFailed,
}: {
  readonly tablet: TabletInfo;
  readonly house: House | undefined;
  readonly homeId: string | undefined;
  readonly t: Translate;
  readonly language: Language;
  readonly onDone: (saved: boolean) => void;
  readonly onFailed: (error: unknown) => void;
}) {
  const zones = house ? zonesOf(house) : [];
  const sameHome = !tablet.scope || tablet.scope.home === homeId;
  const [chosen, setChosen] = useState<Readonly<Record<string, ZoneRole | "">>>(() =>
    Object.fromEntries(sameHome ? (tablet.scope?.zones.map((z) => [z.zone, z.role]) ?? []) : []),
  );
  const [empty, setEmpty] = useState(false);
  const grants = zones.flatMap((zone) => {
    const role = chosen[zone.id];
    return role ? [{ zone: zone.id, role }] : [];
  });
  return (
    <form
      class="tablets__form"
      aria-label={t("tablets.zonesOf", {
        name: tablet.name,
        zones: scopeText(tablet.scope, house, language, t),
      })}
      onSubmit={(event) => {
        event.preventDefault();
        if (!homeId || grants.length === 0) {
          setEmpty(true);
          return;
        }
        changeTablet(tablet.id, { scope: { home: homeId, zones: grants } }, { base: "." })
          .then(() => {
            onDone(true);
          })
          .catch(onFailed);
      }}
    >
      <p class="note">{t("tablets.zonesHint")}</p>
      {!sameHome && <p class="note">{t("tablets.zonesOtherHome")}</p>}
      {zones.map((zone) => (
        <label key={zone.id}>
          {localize(zone.name, language)}
          <select
            value={chosen[zone.id] ?? ""}
            onChange={(e) => {
              setEmpty(false);
              setChosen({ ...chosen, [zone.id]: e.currentTarget.value as ZoneRole | "" });
            }}
          >
            <option value="">{t("tablets.zoneHidden")}</option>
            <option value="view">{t("tablets.role.view")}</option>
            <option value="switch">{t("tablets.role.switch")}</option>
            {/* Setting up counts in flats only (#506): furniture, devices and notes in its rooms. */}
            {zone.kind === "flat" && <option value="setup">{t("tablets.role.setupFlat")}</option>}
          </select>
        </label>
      ))}
      <button type="submit" class="primary">
        {t("tablets.startSave")}
      </button>
      {tablet.scope && (
        <button
          type="button"
          onClick={() => {
            changeTablet(tablet.id, { scope: null }, { base: "." })
              .then(() => {
                onDone(true);
              })
              .catch(onFailed);
          }}
        >
          {t("tablets.giveWholeHouse")}
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          onDone(false);
        }}
      >
        {t("tablets.cancel")}
      </button>
      {empty && <p class="result result--bad">{t("tablets.zonesEmpty")}</p>}
    </form>
  );
}

/** Chooses where a tablet opens (#415): floor and room of the open home, and the view. */
function StartForm({
  tablet,
  house,
  homeId,
  t,
  language,
  onDone,
}: {
  readonly tablet: TabletInfo;
  readonly house: House | undefined;
  readonly homeId: string | undefined;
  readonly t: Translate;
  readonly language: Language;
  readonly onDone: (saved: boolean) => void;
}) {
  const [floor, setFloor] = useState(tablet.start.floor ?? "");
  const [room, setRoom] = useState(tablet.start.room ?? "");
  const [view, setView] = useState<string>(tablet.start.view ?? "plan");
  const [failed, setFailed] = useState(false);
  const rooms = house?.apartment.rooms.filter((r) => floor === "" || r.floorId === floor) ?? [];
  const id = `start-${tablet.id}`;
  return (
    <form
      class="tablets__form"
      aria-label={t("tablets.startOf", {
        name: tablet.name,
        start: startText(tablet.start, house, language, t),
      })}
      onSubmit={(event) => {
        event.preventDefault();
        setFailed(false);
        const start: TabletStart = {
          ...(homeId && { home: homeId }),
          ...(floor && { floor }),
          ...(room && { room }),
          view: view as NonNullable<TabletStart["view"]>,
        };
        changeTablet(tablet.id, { start }, { base: "." })
          .then(() => {
            onDone(true);
          })
          .catch(() => {
            setFailed(true);
          });
      }}
    >
      {!house && <p class="note">{t("tablets.startNoHouse")}</p>}
      <label>
        {t("tablets.startFloor")}
        <select
          id={`${id}-floor`}
          value={floor}
          onChange={(e) => {
            setFloor(e.currentTarget.value);
            setRoom("");
          }}
        >
          <option value="">{t("tablets.startAny")}</option>
          {house?.building.floors.map((f) => (
            <option key={f.id} value={f.id}>
              {localize(f.name, language)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("tablets.startRoom")}
        <select
          value={room}
          onChange={(e) => {
            const chosen = e.currentTarget.value;
            setRoom(chosen);
            const r = house?.apartment.rooms.find((x) => x.id === chosen);
            if (r) setFloor(r.floorId);
          }}
        >
          <option value="">{t("tablets.startAny")}</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {localize(r.name, language)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("tablets.startView")}
        <select
          value={view}
          onChange={(e) => {
            setView(e.currentTarget.value);
          }}
        >
          {(["glance", "plan", "list", "3d"] as const).map((v) => (
            <option key={v} value={v}>
              {t(VIEW_KEY[v])}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" class="primary">
        {t("tablets.startSave")}
      </button>
      <button
        type="button"
        onClick={() => {
          onDone(false);
        }}
      >
        {t("tablets.cancel")}
      </button>
      {failed && <p class="result result--bad">{t("tablets.failed")}</p>}
    </form>
  );
}

const ACTION_KEY: Record<TabletAction, MessageKey> = {
  reload: "tablets.care.reload",
  start: "tablets.care.start",
  wake: "tablets.care.wake",
};
const DONE_KEY: Record<TabletAction, MessageKey> = {
  reload: "tablets.care.reloaded",
  start: "tablets.care.started",
  wake: "tablets.care.woken",
};

/** What a web page can do on a tablet that is online (#416). */
function CareButtons({
  tablet,
  t,
  onMessage,
}: {
  readonly tablet: TabletInfo;
  readonly t: Translate;
  readonly onMessage: (message: string | null) => void;
}) {
  return (
    <>
      {(["reload", "start", "wake"] as const).map((action) => (
        <button
          key={action}
          type="button"
          aria-label={t("tablets.care.on", { action: t(ACTION_KEY[action]), name: tablet.name })}
          onClick={() => {
            onMessage(null);
            sendTabletCommand(tablet.id, action, { base: "." })
              .then(() => {
                onMessage(t(DONE_KEY[action], { name: tablet.name }));
              })
              .catch((error: unknown) => {
                onMessage(
                  error instanceof TabletError && error.reason === "offline"
                    ? t("tablets.care.offline", { name: tablet.name })
                    : t("tablets.failed"),
                );
              });
          }}
        >
          {t(ACTION_KEY[action])}
        </button>
      ))}
    </>
  );
}

/** "Online · version 0.4.0 · battery 82 %, charging", from what the tablet reported. */
function StatusLine({
  status,
  t,
}: {
  readonly status: TabletStatus | undefined;
  readonly t: Translate;
}) {
  if (!status) return null;
  const parts: string[] = [t(status.online ? "tablets.online" : "tablets.offline")];
  const report = status.report;
  if (report?.version) parts.push(t("tablets.version", { version: report.version }));
  if (report?.battery) {
    const percent = Math.round(report.battery.level * 100);
    parts.push(
      t(report.battery.charging ? "tablets.batteryCharging" : "tablets.battery", { percent }),
    );
  }
  return <span class="tablets__status">{parts.join(" · ")}</span>;
}

/** The PIN that unlocks the Workbench on a wall tablet for 15 minutes (#129). */
function PinSettings({ t }: { readonly t: Translate }) {
  const [set, setSet] = useState<boolean | undefined>();
  const [value, setValue] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    pinIsSet({ base: "." })
      .then(setSet)
      .catch(() => {
        setSet(false);
      });
  }, []);
  if (set === undefined) return null;
  return (
    <section class="tablets__pin" aria-labelledby="tablets-pin">
      <h2 id="tablets-pin">{t("pin.settingsTitle")}</h2>
      <p>{t(set ? "pin.settingsOn" : "pin.settingsOff")}</p>
      <form
        class="tablets__form"
        onSubmit={(event) => {
          event.preventDefault();
          setMessage(null);
          setPin(value, { base: "." })
            .then(() => {
              setValue("");
              setSet(true);
              setMessage(t("pin.saved"));
            })
            .catch(() => {
              setMessage(t("pin.format"));
            });
        }}
      >
        <label>
          {t(set ? "pin.new" : "pin.label")}
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            pattern="[0-9]{4,8}"
            maxLength={8}
            required
            value={value}
            onInput={(e) => {
              setValue(e.currentTarget.value.replace(/\D/gu, ""));
            }}
          />
        </label>
        <button type="submit" class="primary">
          {t(set ? "pin.change" : "pin.set")}
        </button>
        {set && (
          <button
            type="button"
            onClick={() => {
              setMessage(null);
              clearPin({ base: "." })
                .then(() => {
                  setSet(false);
                  setMessage(t("pin.cleared"));
                })
                .catch(() => {
                  setMessage(t("tablets.failed"));
                });
            }}
          >
            {t("pin.clear")}
          </button>
        )}
      </form>
      <p role="status" class={message ? "result result--info" : "visually-hidden"}>
        {message}
      </p>
    </section>
  );
}
