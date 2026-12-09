import {
  addPasskey,
  beginTotp,
  changePassword,
  confirmTotp,
  endSession,
  loadAccount,
  newRecoveryCodes,
  passkeysPossible,
  removePasskey,
  removeTotp,
  signOut,
  type Account as AccountData,
} from "@domusvox/hub";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { QrCode } from "../tablets/qr.tsx";
import { MIN_PASSWORD, problemKey } from "./Login.tsx";

const ROLE_KEY: Record<string, MessageKey> = {
  view: "tablets.role.view",
  switch: "tablets.role.switch",
  setup: "tablets.role.setup",
};

function when(iso: string | undefined, language: Language, t: Translate): string {
  if (!iso) return t("tablets.never");
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(iso),
  );
}

/** "k7m2 q9xa 3fpd" groups for reading; Base32 secrets in groups of four. */
export function groups(text: string): string {
  return text.replace(/[\s-]/gu, "").replace(/(.{4})(?=.)/gu, "$1 ");
}

/**
 * The own account (#683): passkeys, authenticator app, recovery codes,
 * password and the devices signed in. A person who may set up but signed in
 * with a password alone is led to a second factor first.
 */
export function Account({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [account, setAccount] = useState<AccountData | null | undefined>();
  const [round, setRound] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [codes, setCodes] = useState<readonly string[] | undefined>();

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${t("account.title")} · DomusVox`;
  }, [language, t]);

  useEffect(() => {
    loadAccount({ base: "." })
      .then(setAccount)
      .catch(() => {
        setAccount(null);
      });
  }, [round]);
  const reload = (text?: string) => {
    setMessage(text ?? null);
    setRound((n) => n + 1);
  };

  return (
    <>
      <AppHeader area="home" t={t} language={language} onLanguage={setLanguage} homeName={null} />
      <main class="pair account">
        <h1>{t("account.title")}</h1>
        {account === undefined && <p role="status">{t("login.busy")}</p>}
        {account === null && (
          <p>
            {t("account.signedOut")} <a href="./login.html">{t("login.title")}</a>
          </p>
        )}
        {account && (
          <>
            <p>
              {t("account.intro", {
                name: account.person.name,
                role: t(ROLE_KEY[account.person.role] ?? "tablets.role.view"),
              })}
            </p>
            {account.person.role === "setup" && account.role !== "setup" && (
              <p class="result result--warn">{t("account.needsSecond")}</p>
            )}
            <p role="status" class={message ? "result result--info" : "visually-hidden"}>
              {message}
            </p>
            {codes && (
              <RecoveryCodes
                t={t}
                codes={codes}
                onDone={() => {
                  setCodes(undefined);
                }}
              />
            )}
            <Passkeys t={t} language={language} account={account} onChanged={reload} />
            <Totp
              t={t}
              account={account}
              onChanged={reload}
              onCodes={(given) => {
                setCodes(given);
                reload();
              }}
            />
            <section class="account__part" aria-labelledby="account-recovery">
              <h2 id="account-recovery">{t("account.recovery")}</h2>
              <p>{t("account.recoveryLeft", { count: account.person.recoveryLeft })}</p>
              {(account.person.totp || account.person.passkeys.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    newRecoveryCodes({ base: "." })
                      .then(({ recoveryCodes }) => {
                        setCodes(recoveryCodes);
                        reload();
                      })
                      .catch(() => {
                        reload(t("login.failed"));
                      });
                  }}
                >
                  {t("account.newRecovery")}
                </button>
              )}
            </section>
            <Password t={t} account={account} onChanged={reload} />
            <Sessions t={t} language={language} account={account} onChanged={reload} />
            <p>
              <button
                type="button"
                onClick={() => {
                  void signOut({ base: "." }).then(() => {
                    window.location.href = "./login.html";
                  });
                }}
              >
                {t("account.signOut")}
              </button>
            </p>
          </>
        )}
      </main>
    </>
  );
}

function RecoveryCodes({
  t,
  codes,
  onDone,
}: {
  readonly t: Translate;
  readonly codes: readonly string[];
  readonly onDone: () => void;
}) {
  return (
    <section class="account__codes" aria-labelledby="account-codes">
      <h2 id="account-codes">{t("account.codesTitle")}</h2>
      <p>{t("account.codesIntro")}</p>
      <ol class="account__code-list">
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ol>
      <p class="login__links">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(codes.join("\n"));
          }}
        >
          {t("account.copyCodes")}
        </button>
        <button type="button" class="primary" onClick={onDone}>
          {t("account.codesKept")}
        </button>
      </p>
    </section>
  );
}

function Passkeys({
  t,
  language,
  account,
  onChanged,
}: {
  readonly t: Translate;
  readonly language: Language;
  readonly account: AccountData;
  readonly onChanged: (message?: string) => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey | undefined>();
  const possible = passkeysPossible();
  return (
    <section class="account__part" aria-labelledby="account-passkeys">
      <h2 id="account-passkeys">{t("account.passkeys")}</h2>
      <p>{t("account.passkeysIntro")}</p>
      {account.person.passkeys.length > 0 && (
        <ul class="account__list">
          {account.person.passkeys.map((key) => (
            <li key={key.id}>
              <span>
                <strong>{key.name}</strong>
                <span class="form-hint">
                  {t("account.passkeyUsed", {
                    created: when(key.created, language, t),
                    used: when(key.lastUsed, language, t),
                  })}
                </span>
              </span>
              <button
                type="button"
                aria-label={t("account.removePasskey", { name: key.name })}
                onClick={() => {
                  removePasskey(key.id, { base: "." })
                    .then(() => {
                      onChanged(t("account.passkeyRemoved", { name: key.name }));
                    })
                    .catch(() => {
                      onChanged(t("login.failed"));
                    });
                }}
              >
                {t("account.remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {possible ? (
        <form
          class="tablets__form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setProblem(undefined);
            addPasskey(name, { base: "." })
              .then(({ passkey }) => {
                setName("");
                onChanged(t("account.passkeyAdded", { name: passkey.name }));
              })
              .catch((error: unknown) => {
                setProblem(problemKey(error));
              })
              .finally(() => {
                setBusy(false);
              });
          }}
        >
          <label>
            {t("account.passkeyName")}
            <input
              value={name}
              maxLength={60}
              placeholder={t("account.passkeyNameHint")}
              onInput={(e) => {
                setName(e.currentTarget.value);
              }}
            />
          </label>
          <button type="submit" class="primary" disabled={busy}>
            {t("account.addPasskey")}
          </button>
        </form>
      ) : (
        <p class="note">{t("login.noPasskeysHere")}</p>
      )}
      <p role="alert" class={problem ? "result result--bad" : "visually-hidden"}>
        {problem ? t(problem) : ""}
      </p>
    </section>
  );
}

function Totp({
  t,
  account,
  onChanged,
  onCodes,
}: {
  readonly t: Translate;
  readonly account: AccountData;
  readonly onChanged: (message?: string) => void;
  readonly onCodes: (codes: readonly string[]) => void;
}) {
  const [scan, setScan] = useState<{ secret: string; uri: string } | undefined>();
  const [code, setCode] = useState("");
  const [current, setCurrent] = useState("");
  const [problem, setProblem] = useState<MessageKey | undefined>();
  // Opened from the sign-in of a person who sets up without a second factor.
  useEffect(() => {
    if (window.location.hash === "#second" && !account.person.totp && !scan) {
      document.getElementById("account-totp")?.scrollIntoView();
    }
  }, [account, scan]);
  return (
    <section class="account__part" aria-labelledby="account-totp">
      <h2 id="account-totp">{t("account.totp")}</h2>
      <p>
        {t(account.person.totp ? "account.totpOn" : "account.totpOff")} {t("account.totpIntro")}
      </p>
      {account.person.totp ? (
        <form
          class="tablets__form"
          onSubmit={(event) => {
            event.preventDefault();
            setProblem(undefined);
            removeTotp(current, { base: "." })
              .then(() => {
                setCurrent("");
                onChanged(t("account.totpRemoved"));
              })
              .catch((error: unknown) => {
                setProblem(
                  problemKey(error) === "login.failed" ? "account.currentWrong" : problemKey(error),
                );
              });
          }}
        >
          {account.person.password && (
            <label>
              {t("account.currentPassword")}
              <input
                type="password"
                value={current}
                autoComplete="current-password"
                required
                onInput={(e) => {
                  setCurrent(e.currentTarget.value);
                }}
              />
            </label>
          )}
          <button type="submit">{t("account.totpRemove")}</button>
        </form>
      ) : scan ? (
        <div class="tablets__pairing">
          <QrCode text={scan.uri} label={t("account.totpQr")} />
          <form
            class="tablets__form account__confirm"
            onSubmit={(event) => {
              event.preventDefault();
              setProblem(undefined);
              confirmTotp(code, { base: "." })
                .then(({ recoveryCodes }) => {
                  setScan(undefined);
                  setCode("");
                  onCodes(recoveryCodes);
                })
                .catch(() => {
                  setCode("");
                  setProblem("login.wrong");
                });
            }}
          >
            <p>{t("account.totpScan")}</p>
            <p class="form-hint">
              {t("account.totpSecret")} <code class="tablets__code">{groups(scan.secret)}</code>
            </p>
            <label>
              {t("login.code")}
              <input
                value={code}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                class="tablets__code-input"
                onInput={(e) => {
                  setCode(e.currentTarget.value);
                }}
              />
            </label>
            <button type="submit" class="primary">
              {t("account.totpConfirm")}
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          class={
            account.person.role === "setup" && account.role !== "setup" ? "primary" : undefined
          }
          onClick={() => {
            setProblem(undefined);
            beginTotp({ base: "." })
              .then(setScan)
              .catch(() => {
                setProblem("login.failed");
              });
          }}
        >
          {t("account.totpAdd")}
        </button>
      )}
      <p role="alert" class={problem ? "result result--bad" : "visually-hidden"}>
        {problem ? t(problem) : ""}
      </p>
    </section>
  );
}

function Password({
  t,
  account,
  onChanged,
}: {
  readonly t: Translate;
  readonly account: AccountData;
  readonly onChanged: (message?: string) => void;
}) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<MessageKey | undefined>();
  const has = account.person.password;
  return (
    <section class="account__part" aria-labelledby="account-password">
      <h2 id="account-password">{t("login.password")}</h2>
      <p>{t(has ? "account.passwordOn" : "account.passwordOff")}</p>
      <form
        class="form-grid"
        onSubmit={(event) => {
          event.preventDefault();
          setProblem(undefined);
          changePassword(has ? current : undefined, password, { base: "." })
            .then(() => {
              setCurrent("");
              setPassword("");
              onChanged(t("account.passwordChanged"));
            })
            .catch((error: unknown) => {
              const key = problemKey(error);
              setProblem(key === "login.failed" ? "account.currentWrong" : key);
            });
        }}
      >
        <input type="text" hidden autoComplete="username" value={account.person.name} readOnly />
        {has && (
          <label class="form-field">
            {t("account.currentPassword")}
            <input
              type="password"
              value={current}
              autoComplete="current-password"
              required
              onInput={(e) => {
                setCurrent(e.currentTarget.value);
              }}
            />
          </label>
        )}
        <label class="form-field">
          {t("login.newPassword")}
          <input
            type="password"
            value={password}
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            maxLength={200}
            required
            aria-describedby="account-password-hint"
            onInput={(e) => {
              setPassword(e.currentTarget.value);
            }}
          />
          <span id="account-password-hint" class="form-hint">
            {t("login.passwordHint", { count: MIN_PASSWORD })}
          </span>
        </label>
        <div class="form-field login__submit">
          <button type="submit">{t(has ? "account.changePassword" : "login.setPassword")}</button>
        </div>
      </form>
      <p role="alert" class={problem ? "result result--bad" : "visually-hidden"}>
        {problem ? t(problem) : ""}
      </p>
    </section>
  );
}

function Sessions({
  t,
  language,
  account,
  onChanged,
}: {
  readonly t: Translate;
  readonly language: Language;
  readonly account: AccountData;
  readonly onChanged: (message?: string) => void;
}) {
  return (
    <section class="account__part" aria-labelledby="account-sessions">
      <h2 id="account-sessions">{t("account.sessions")}</h2>
      <ul class="account__list">
        {account.sessions.map((session) => {
          const self = session.id === account.session.id;
          return (
            <li key={session.id}>
              <span>
                <strong>{session.device}</strong>
                {self && <span class="tablets__self"> · {t("tablets.thisDevice")}</span>}
                <span class="form-hint">
                  {t("account.sessionLine", {
                    created: when(session.created, language, t),
                    seen: when(session.lastSeen, language, t),
                  })}
                  {session.shared ? ` · ${t("account.sharedTablet")}` : ""}
                </span>
              </span>
              {!self && (
                <button
                  type="button"
                  aria-label={t("account.endSessionOf", { device: session.device })}
                  onClick={() => {
                    endSession(session.id, { base: "." })
                      .then(() => {
                        onChanged(t("account.sessionEnded", { device: session.device }));
                      })
                      .catch(() => {
                        onChanged(t("login.failed"));
                      });
                  }}
                >
                  {t("account.endSession")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
