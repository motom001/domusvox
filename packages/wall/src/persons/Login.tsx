import {
  AuthError,
  passkeysPossible,
  secondFactor,
  setupLinkInfo,
  setUpWithPasskey,
  setUpWithPassword,
  signIn,
  signInWithPasskey,
  signOut,
  type Role,
  type SignInStep,
} from "@domusvox/hub";
import { useEffect, useMemo, useState } from "preact/hooks";
import { useMe } from "../access.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";

/** At least as long as the server asks (persons.ts, MIN_PASSWORD). */
export const MIN_PASSWORD = 10;

const REASON_KEY: Record<string, MessageKey> = {
  wrong: "login.wrong",
  locked: "login.locked",
  link: "login.linkGone",
  https: "login.needsHttps",
  passkey: "login.passkeyFailed",
  cancelled: "login.cancelled",
  password: "login.passwordShort",
};

export function problemKey(error: unknown): MessageKey {
  return error instanceof AuthError && error.reason
    ? (REASON_KEY[error.reason] ?? "login.failed")
    : "login.failed";
}

/** The setup link from the page's address ("login.html#link=dvxl_…"), if any. */
export function linkFromHash(hash: string): string {
  return new URLSearchParams(hash.replace(/^#/u, "")).get("link") ?? "";
}

/** Where to go after signing in: a person who sets up without a second factor adds one first. */
export function afterSignIn(step: SignInStep): string {
  if (step.next === "totp") return "";
  const { person } = step;
  const second = person.totp || person.passkeys.length > 0;
  return person.role === "setup" && !second ? "./account.html#second" : "./";
}

/**
 * Signing in as a person (#683): with a passkey, or with name and password
 * and then the code from an authenticator app or a recovery code. With a
 * setup link in the address the person sets up their account here instead.
 */
export function Login({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const me = useMe();
  const [link] = useState(() => linkFromHash(window.location.hash));

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${t(link ? "login.setupTitle" : "login.title")} · DomusVox`;
  }, [language, t, link]);

  return (
    <>
      <AppHeader area="home" t={t} language={language} onLanguage={setLanguage} homeName={null} />
      <main class="pair login">
        {me && !me.server ? (
          <>
            <h1>{t("login.title")}</h1>
            <p class="note">{t("tablets.noServer")}</p>
          </>
        ) : link ? (
          <SetUp t={t} link={link} />
        ) : me?.person ? (
          <SignedIn t={t} name={me.person.name} />
        ) : (
          <SignIn t={t} />
        )}
      </main>
    </>
  );
}

function SignedIn({ t, name }: { readonly t: Translate; readonly name: string }) {
  return (
    <section aria-labelledby="login-title">
      <h1 id="login-title">{t("login.title")}</h1>
      <p>{t("login.signedInAs", { name })}</p>
      <p class="login__links">
        <a href="./">{t("pair.goHome")}</a>
        <a href="./account.html">{t("account.title")}</a>
        <button
          type="button"
          onClick={() => {
            void signOut({ base: "." }).then(() => {
              window.location.reload();
            });
          }}
        >
          {t("account.signOut")}
        </button>
      </p>
    </section>
  );
}

/** Name, password and second factor, or a passkey; `onSignedIn` replaces going on to the start page. */
export function SignIn({
  t,
  onSignedIn,
}: {
  readonly t: Translate;
  readonly onSignedIn?: () => void;
}) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [second, setSecond] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey | undefined>();
  const passkeys = passkeysPossible();

  const run = (step: () => Promise<SignInStep>) => {
    setBusy(true);
    setProblem(undefined);
    step()
      .then((answer) => {
        if (answer.next === "totp") {
          setSecond(true);
          setPassword("");
          return;
        }
        if (onSignedIn) onSignedIn();
        else window.location.href = afterSignIn(answer);
      })
      .catch((error: unknown) => {
        setProblem(problemKey(error));
        setCode("");
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <section aria-labelledby="login-title">
      <h1 id="login-title">{t("login.title")}</h1>
      {!second && (
        <>
          <p>{t("login.intro")}</p>
          {passkeys && (
            <p>
              <button
                type="button"
                class="primary"
                disabled={busy}
                onClick={() => {
                  run(() => signInWithPasskey({ base: "." }));
                }}
              >
                {t("login.withPasskey")}
              </button>
            </p>
          )}
          <form
            class="form-grid login__form"
            onSubmit={(event) => {
              event.preventDefault();
              run(() => signIn(name, password, { base: "." }));
            }}
          >
            <label class="form-field">
              {t("login.name")}
              <input
                value={name}
                autoComplete="username webauthn"
                maxLength={60}
                required
                onInput={(e) => {
                  setName(e.currentTarget.value);
                }}
              />
            </label>
            <label class="form-field">
              {t("login.password")}
              <input
                type="password"
                value={password}
                autoComplete="current-password"
                maxLength={200}
                required
                onInput={(e) => {
                  setPassword(e.currentTarget.value);
                }}
              />
            </label>
            <div class="form-field login__submit">
              <button type="submit" class={passkeys ? undefined : "primary"} disabled={busy}>
                {t("login.submit")}
              </button>
            </div>
          </form>
          {!passkeys && <p class="form-hint">{t("login.noPasskeysHere")}</p>}
          <p class="form-hint">{t("login.tabletHint")}</p>
        </>
      )}
      {second && (
        <form
          class="form-grid login__form"
          onSubmit={(event) => {
            event.preventDefault();
            run(() =>
              secondFactor(recovery ? { recovery: code } : { code }, {
                base: ".",
              }),
            );
          }}
        >
          <label class="form-field">
            {t(recovery ? "login.recoveryCode" : "login.code")}
            <input
              value={code}
              inputMode={recovery ? "text" : "numeric"}
              autoComplete="one-time-code"
              aria-describedby="login-code-hint"
              maxLength={recovery ? 20 : 6}
              required
              class="tablets__code-input"
              onInput={(e) => {
                setCode(e.currentTarget.value);
              }}
            />
            <span id="login-code-hint" class="form-hint">
              {t(recovery ? "login.recoveryHint" : "login.codeHint")}
            </span>
          </label>
          <div class="form-field login__submit">
            <button type="submit" class="primary" disabled={busy}>
              {t("login.submit")}
            </button>
          </div>
          <p class="form-field--wide">
            <button
              type="button"
              class="link"
              onClick={() => {
                setRecovery(!recovery);
                setCode("");
              }}
            >
              {t(recovery ? "login.useApp" : "login.useRecovery")}
            </button>
          </p>
        </form>
      )}
      {busy && <p role="status">{t("login.busy")}</p>}
      <p role="alert" class={problem ? "result result--bad" : "visually-hidden"}>
        {problem ? t(problem) : ""}
      </p>
    </section>
  );
}

const ROLE_KEY: Record<Role, MessageKey> = {
  view: "tablets.role.view",
  switch: "tablets.role.switch",
  setup: "tablets.role.setup",
};

/** A person opens their setup link: a passkey, or a password they choose. */
function SetUp({ t, link }: { readonly t: Translate; readonly link: string }) {
  const [info, setInfo] = useState<{ name: string; role: Role } | null | undefined>();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey | undefined>();
  const passkeys = passkeysPossible();

  useEffect(() => {
    setupLinkInfo(link, { base: "." })
      .then(setInfo)
      .catch(() => {
        setInfo(null);
      });
  }, [link]);

  const run = (step: () => Promise<SignInStep>) => {
    setBusy(true);
    setProblem(undefined);
    step()
      .then((answer) => {
        // The link is used; it should not stay in the address or the history.
        window.history.replaceState(null, "", window.location.pathname);
        window.location.href = afterSignIn(answer);
      })
      .catch((error: unknown) => {
        setProblem(problemKey(error));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  if (info === undefined) return <p role="status">{t("login.busy")}</p>;
  if (info === null) {
    return (
      <section aria-labelledby="login-title">
        <h1 id="login-title">{t("login.setupTitle")}</h1>
        <p class="result result--bad">{t("login.linkGone")}</p>
      </section>
    );
  }
  const mismatch = again !== "" && again !== password;
  return (
    <section aria-labelledby="login-title">
      <h1 id="login-title">{t("login.setupTitle")}</h1>
      <p>{t("login.setupIntro", { name: info.name, role: t(ROLE_KEY[info.role]) })}</p>
      {passkeys ? (
        <section class="login__way" aria-labelledby="login-passkey">
          <h2 id="login-passkey">{t("login.passkeyWay")}</h2>
          <p>{t("login.passkeyWayHint")}</p>
          <button
            type="button"
            class="primary"
            disabled={busy}
            onClick={() => {
              run(() => setUpWithPasskey(link, "", { base: "." }));
            }}
          >
            {t("login.createPasskey")}
          </button>
        </section>
      ) : (
        <p class="note">{t("login.noPasskeysHere")}</p>
      )}
      <section class="login__way" aria-labelledby="login-password">
        <h2 id="login-password">{t("login.passwordWay")}</h2>
        {info.role === "setup" && <p>{t("login.setupNeedsSecond")}</p>}
        <form
          class="form-grid login__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (mismatch) return;
            run(() => setUpWithPassword(link, password, { base: "." }));
          }}
        >
          {/* The name helps password managers keep the password for the right account. */}
          <input type="text" hidden autoComplete="username" value={info.name} readOnly />
          <label class="form-field">
            {t("login.newPassword")}
            <input
              type="password"
              value={password}
              autoComplete="new-password"
              minLength={MIN_PASSWORD}
              maxLength={200}
              required
              aria-describedby="login-password-hint"
              onInput={(e) => {
                setPassword(e.currentTarget.value);
              }}
            />
            <span id="login-password-hint" class="form-hint">
              {t("login.passwordHint", { count: MIN_PASSWORD })}
            </span>
          </label>
          <label class="form-field">
            {t("login.passwordAgain")}
            <input
              type="password"
              value={again}
              autoComplete="new-password"
              maxLength={200}
              required
              aria-invalid={mismatch}
              aria-describedby="login-again-hint"
              onInput={(e) => {
                setAgain(e.currentTarget.value);
              }}
            />
            <span id="login-again-hint" class="form-hint">
              {mismatch ? t("login.mismatch") : ""}
            </span>
          </label>
          <div class="form-field login__submit">
            <button
              type="submit"
              class={passkeys ? undefined : "primary"}
              disabled={busy || mismatch}
            >
              {t("login.setPassword")}
            </button>
          </div>
        </form>
      </section>
      {busy && <p role="status">{t("login.busy")}</p>}
      <p role="alert" class={problem ? "result result--bad" : "visually-hidden"}>
        {problem ? t(problem) : ""}
      </p>
    </section>
  );
}
