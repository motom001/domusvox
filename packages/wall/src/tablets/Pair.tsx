import { pairThisDevice, TabletError, type TabletInfo } from "@domusvox/hub";
import { useEffect, useMemo, useState } from "preact/hooks";
import { askAgain, useMe } from "../access.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { createTranslator, type Language, type MessageKey } from "../i18n/index.ts";
import { showCode } from "./Tablets.tsx";

const REASON_KEY: Record<string, MessageKey> = {
  unknown: "pair.unknown",
  expired: "pair.expired",
  blocked: "pair.blocked",
};

/** The code from the QR code's address ("pair.html#code=ABCDEFGH"), if any. */
export function codeFromHash(hash: string): string {
  return new URLSearchParams(hash.replace(/^#/u, "")).get("code") ?? "";
}

/**
 * Pairing a tablet (#413): the QR code from the Workbench opens this page with
 * the code, which is sent right away; otherwise the code is typed here.
 */
export function Pair({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const me = useMe();
  const [code, setCode] = useState(() => codeFromHash(window.location.hash));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey | undefined>();
  const [paired, setPaired] = useState<TabletInfo | undefined>();

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${t("pair.title")} · DomusVox`;
  }, [language, t]);

  const pair = async (typed: string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const tablet = await pairThisDevice(typed, {}, { base: "." });
      // The code is used; it should not stay in the address or the history.
      window.history.replaceState(null, "", window.location.pathname);
      await askAgain();
      setPaired(tablet);
    } catch (error) {
      setProblem(
        error instanceof TabletError && error.reason
          ? (REASON_KEY[error.reason] ?? "pair.failed")
          : "pair.failed",
      );
    } finally {
      setBusy(false);
    }
  };

  // A code from the QR code is sent at once: scanning is all there is to do.
  useEffect(() => {
    const fromQr = codeFromHash(window.location.hash);
    if (fromQr) void pair(fromQr);
  }, []);

  return (
    <>
      <AppHeader area="home" t={t} language={language} onLanguage={setLanguage} homeName={null} />
      <main class="pair">
        <h1>{t("pair.title")}</h1>
        {paired ? (
          <section role="status">
            <p class="result result--good">{t("pair.done", { name: paired.name })}</p>
            <p>
              <a href="./">{t("pair.goHome")}</a>
            </p>
          </section>
        ) : (
          <>
            {me?.tablet && <p class="note">{t("pair.already", { name: me.tablet.name })}</p>}
            {me && !me.server && <p class="note">{t("tablets.noServer")}</p>}
            <p>{t("pair.intro")}</p>
            <form
              class="tablets__form"
              onSubmit={(event) => {
                event.preventDefault();
                void pair(code);
              }}
            >
              <label>
                {t("pair.code")}
                <input
                  value={showCode(code.toUpperCase())}
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellcheck={false}
                  maxLength={12}
                  required
                  class="tablets__code-input"
                  onInput={(e) => {
                    setCode(e.currentTarget.value.replace(/[\s-]/gu, ""));
                  }}
                />
              </label>
              <button type="submit" class="primary" disabled={busy}>
                {t("pair.submit")}
              </button>
            </form>
            {busy && <p role="status">{t("pair.busy")}</p>}
            <p role="alert" class={problem ? "result result--bad" : "visually-hidden"}>
              {problem ? t(problem) : ""}
            </p>
          </>
        )}
      </main>
    </>
  );
}
