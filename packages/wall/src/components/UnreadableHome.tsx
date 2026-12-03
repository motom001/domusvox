import { useEffect, useMemo, useState } from "preact/hooks";
import { setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language } from "../i18n/index.ts";
import { AppHeader, type Area, type ViewId } from "./AppHeader.tsx";
import { Workspace } from "./Workspace.tsx";

/**
 * Shown instead of a page when the own house is stored but cannot be read
 * (#289). It never falls back to the demo house or an empty one: showing those
 * in its place, and saving them, would replace the person's house. The house
 * stays as it is; an earlier version can be brought back under Homes.
 */
export function UnreadableHome({
  area,
  current,
  initialLanguage,
  problems,
}: {
  readonly area: Area;
  readonly current: ViewId;
  readonly initialLanguage: Language;
  readonly problems: readonly string[];
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("unreadable.title"));
  }, [language, t]);
  return (
    <>
      <AppHeader area={area} t={t} language={language} onLanguage={setLanguage} />
      <Workspace area={area} current={current} t={t}>
        <div class="homes unreadable" role="alert">
          <h1>{t("unreadable.title")}</h1>
          <p>{t("unreadable.text")}</p>
          <p>
            <a class="toggle" href="homes.html">
              {t("unreadable.versions")}
            </a>
          </p>
          <details>
            <summary>{t("unreadable.details")}</summary>
            <ul>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </details>
        </div>
      </Workspace>
    </>
  );
}
