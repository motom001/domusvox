import {
  AiKeyError,
  answerConnectRequest,
  connectRequest,
  type AiRight,
  type OAuthRequestInfo,
} from "@domusvox/hub";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import { SignIn } from "./Login.tsx";

const RIGHT_KEY: Record<AiRight, MessageKey> = {
  read: "ai.right.read",
  suggest: "ai.right.suggest",
};
const RIGHT_HINT: Record<AiRight, MessageKey> = {
  read: "ai.right.readHint",
  suggest: "ai.right.suggestHint",
};

/** The request's id from the page's address ("connect.html#request=…"). */
export function requestFromHash(hash: string): string {
  return new URLSearchParams(hash.replace(/^#/u, "")).get("request") ?? "";
}

type Loaded =
  | { readonly state: "loading" }
  | { readonly state: "signedOut" }
  | { readonly state: "gone" }
  | { readonly state: "failed" }
  | {
      readonly state: "ask";
      readonly request: OAuthRequestInfo;
      readonly person: { readonly name: string };
    };

/**
 * Connecting an AI app with the own account (OAuth): an app such as Claude
 * sends the person here. They sign in if they are not yet, see which app
 * asks and where it takes the answer, and say what it may do.
 */
export function Connect({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [id] = useState(() => requestFromHash(window.location.hash));
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [round, setRound] = useState(0);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${t("connect.title")} · DomusVox`;
  }, [language, t]);

  useEffect(() => {
    if (!id) {
      setLoaded({ state: "gone" });
      return;
    }
    let gone = false;
    connectRequest(id, { base: "." })
      .then((answer) => {
        if (!gone) setLoaded({ state: "ask", ...answer });
      })
      .catch((error: unknown) => {
        if (gone) return;
        const status = error instanceof AiKeyError ? error.status : 0;
        setLoaded({ state: status === 401 ? "signedOut" : status === 404 ? "gone" : "failed" });
      });
    return () => {
      gone = true;
    };
  }, [id, round]);

  return (
    <>
      <AppHeader area="home" t={t} language={language} onLanguage={setLanguage} homeName={null} />
      <main class="pair login">
        {loaded.state === "loading" && <p role="status">{t("login.busy")}</p>}
        {loaded.state === "signedOut" && (
          <>
            <p class="note">{t("connect.signInFirst")}</p>
            <SignIn
              t={t}
              onSignedIn={() => {
                setRound((n) => n + 1);
              }}
            />
          </>
        )}
        {loaded.state === "gone" && (
          <section aria-labelledby="connect-title">
            <h1 id="connect-title">{t("connect.title")}</h1>
            <p class="note">{t("connect.gone")}</p>
          </section>
        )}
        {loaded.state === "failed" && (
          <section aria-labelledby="connect-title">
            <h1 id="connect-title">{t("connect.title")}</h1>
            <p role="alert" class="result result--bad">
              {t("login.failed")}
            </p>
          </section>
        )}
        {loaded.state === "ask" && (
          <Ask t={t} id={id} request={loaded.request} personName={loaded.person.name} />
        )}
      </main>
    </>
  );
}

function Ask({
  t,
  id,
  request,
  personName,
}: {
  readonly t: Translate;
  readonly id: string;
  readonly request: OAuthRequestInfo;
  readonly personName: string;
}) {
  const [right, setRight] = useState<AiRight>("read");
  const [electrical, setElectrical] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const answer = (allow: boolean) => {
    setBusy(true);
    setFailed(false);
    answerConnectRequest(
      id,
      allow ? { allow, right, share: electrical ? ["electrical"] : [] } : { allow },
      { base: "." },
    )
      .then((redirect) => {
        window.location.href = redirect;
      })
      .catch(() => {
        setFailed(true);
        setBusy(false);
      });
  };
  return (
    <section aria-labelledby="connect-title">
      <h1 id="connect-title">{t("connect.title")}</h1>
      <p>{t("connect.asks", { app: request.app, name: personName })}</p>
      <p>
        {t("connect.returnsTo")} <strong>{request.host}</strong>
      </p>
      {request.loopback && <p class="note">{t("connect.loopback")}</p>}
      {request.rights.length === 0 ? (
        <>
          <p class="note">{t("connect.notAllowed")}</p>
          <p class="login__links">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                answer(false);
              }}
            >
              {t("connect.back")}
            </button>
          </p>
        </>
      ) : (
        <form
          class="form-grid login__form"
          onSubmit={(event) => {
            event.preventDefault();
            answer(true);
          }}
        >
          <fieldset class="tablets__roles form-field--wide">
            <legend>{t("ai.right")}</legend>
            {request.rights.map((r) => (
              <label class="tablets__role" key={r}>
                <input
                  type="radio"
                  name="connect-right"
                  checked={right === r}
                  onChange={() => {
                    setRight(r);
                  }}
                />
                <span>
                  <strong>{t(RIGHT_KEY[r])}</strong> {t(RIGHT_HINT[r])}
                </span>
              </label>
            ))}
          </fieldset>
          {request.canShare.includes("electrical") && (
            <div class="form-field--wide">
              <label class="form-choice">
                <input
                  type="checkbox"
                  checked={electrical}
                  aria-describedby="connect-electrical-hint"
                  onChange={(e) => {
                    setElectrical(e.currentTarget.checked);
                  }}
                />
                <span>{t("ai.share.electrical")}</span>
              </label>
              <p class="form-hint" id="connect-electrical-hint">
                {t("ai.share.electricalHint")}
              </p>
            </div>
          )}
          <p class="form-hint form-field--wide">{t("connect.privacy")}</p>
          <p class="login__links form-field--wide">
            <button type="submit" class="primary" disabled={busy}>
              {t("connect.allow")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                answer(false);
              }}
            >
              {t("connect.deny")}
            </button>
          </p>
        </form>
      )}
      <p role="alert" class={failed ? "result result--bad" : "visually-hidden"}>
        {failed ? t("connect.gone") : ""}
      </p>
    </section>
  );
}
