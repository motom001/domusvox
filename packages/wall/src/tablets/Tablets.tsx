import {
  cancelPairing,
  changeTablet,
  createPairing,
  listTablets,
  pairThisDevice,
  removeTablet,
  TabletError,
  type Me,
  type Pairing,
  type Role,
  type TabletInfo,
} from "@domusvox/hub";
import { useEffect, useMemo, useState } from "preact/hooks";
import { askAgain, useMe } from "../access.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { currentHome, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { QrCode } from "./qr.tsx";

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

/** How often the list is asked again while a code waits, to say when the tablet arrived. */
const WAIT_MS = 3000;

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
              tablets={tablets}
              me={me}
              t={t}
              language={language}
              onChanged={reload}
              onMessage={setMessage}
            />
          )}
          <p role="status" class={message ? "result result--info" : "visually-hidden"}>
            {message}
          </p>
          {me?.server && <AddTablet t={t} known={tablets ?? []} onPaired={reload} />}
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
  me,
  t,
  language,
  onChanged,
  onMessage,
}: {
  readonly tablets: readonly TabletInfo[];
  readonly me: Me;
  readonly t: Translate;
  readonly language: Language;
  readonly onChanged: () => void;
  readonly onMessage: (message: string | null) => void;
}) {
  const [removing, setRemoving] = useState<string | undefined>();
  const explain = (error: unknown) => {
    onMessage(
      error instanceof TabletError && error.reason === "lastSetup"
        ? t("tablets.lastSetup")
        : t("tablets.failed"),
    );
  };
  return (
    <div class="homes__table-wrap">
      <table class="homes__table tablets__table">
        <caption class="visually-hidden">{t("tablets.title")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("tablets.name")}</th>
            <th scope="col">{t("tablets.role")}</th>
            <th scope="col">{t("tablets.lastSeen")}</th>
            <th scope="col">
              <span class="visually-hidden">{t("tablets.actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {tablets.map((tablet) => {
            const self = tablet.id === me.tablet?.id;
            return (
              <tr key={tablet.id}>
                <th scope="row">
                  {tablet.name}
                  {self && <span class="tablets__self"> · {t("tablets.thisDevice")}</span>}
                </th>
                <td>
                  <select
                    aria-label={t("tablets.roleOf", { name: tablet.name })}
                    value={tablet.role}
                    onChange={(e) => {
                      const role = e.currentTarget.value as Role;
                      onMessage(null);
                      changeTablet(tablet.id, { role }, { base: "." })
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
                </td>
                <td>{when(tablet.lastSeen, language, t)}</td>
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
                      <button
                        type="button"
                        onClick={() => {
                          setRemoving(tablet.id);
                        }}
                      >
                        {t("tablets.remove")}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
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
  onPaired,
}: {
  readonly t: Translate;
  readonly known: readonly TabletInfo[];
  readonly onPaired: () => void;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("switch");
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
            createPairing(name, role, { base: "." })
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
          </fieldset>
          <button type="submit" class="primary">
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
