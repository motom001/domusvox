import { BackupPage, createTexts } from "@basis-app/workbench";
import { useEffect, useMemo, useState } from "preact/hooks";
import { useMe } from "../access.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { currentHome, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language } from "../i18n/index.ts";

/**
 * Workbench → Backup (#805): back up the whole DomusVox – every home, photos, packages and
 * integrations, tablets and persons – download, upload and restore. The page itself comes from
 * basis-app (`BackupPage`, #200), on the server's routes under /api/backup; DomusVox adds the
 * emergency sheet, which holds the secret key.
 */
export function Backup({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  // The page's lead names what DomusVox puts into a backup.
  const texts = useMemo(
    () =>
      createTexts(language, {
        [language]: { "workbench.backup.lead": createTranslator(language)("backup.what") },
      }),
    [language],
  );
  const me = useMe();
  useEffect(() => {
    setPageTitle(t("view.backup"), currentHome()?.name ?? null);
  }, [t]);

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="backup" t={t}>
        <div class="backup">
          {!me?.server && (
            <>
              <h1>{t("view.backup")}</h1>
              <p>{t("backup.what")}</p>
              {me && <p class="note">{t("backup.noServer")}</p>}
            </>
          )}
          {me?.server && (
            <BackupPage texts={texts} emergencySheetHref="/api/backup/emergency-sheet" />
          )}
        </div>
      </Workspace>
    </>
  );
}
