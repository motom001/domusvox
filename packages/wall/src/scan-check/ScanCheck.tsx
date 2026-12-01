import { setPageTitle } from "../homes/store.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { setupSubViews } from "../components/subviews.ts";
import { loadSetup } from "../setup/state.ts";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import type { RoomPlanImport, ScanStructure } from "@domusvox/roomplan";
import { useEffect, useMemo, useState } from "preact/hooks";
import { createTranslator, formatList, type Language, type MessageKey } from "../i18n/index.ts";
import { ScanPlan } from "./ScanPlan.tsx";

interface Result {
  readonly fileName: string;
  readonly structure: ScanStructure;
  readonly scan?: RoomPlanImport;
  readonly error?: MessageKey;
}

const COUNTED = [
  ["wall", "scan.walls"],
  ["door", "scan.doors"],
  ["window", "scan.windows"],
  ["opening", "scan.openings"],
  ["object", "scan.objects"],
] as const;

/**
 * Scan check: reads a RoomPlan USDZ file in the browser and shows what it contains.
 * Nothing is uploaded. The structure text for support contains no measurements.
 */
export function ScanCheck({ initialLanguage }: { initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | undefined>();
  const [failure, setFailure] = useState<MessageKey | undefined>();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("scan.title"));
  }, [language, t]);

  async function read(file: File) {
    setBusy(true);
    setFailure(undefined);
    setResult(undefined);
    setCopied(false);
    try {
      // Loaded on demand: the USD parser is only needed on this page.
      const { importRoomPlan, inspectRoomPlan, RoomPlanImportError } =
        await import("@domusvox/roomplan");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let structure: ScanStructure;
      try {
        structure = inspectRoomPlan(bytes);
      } catch (error) {
        const compressed = error instanceof RoomPlanImportError && error.code === "compressed";
        setFailure(compressed ? "scan.errorCompressed" : "scan.errorNotUsd");
        return;
      }
      try {
        setResult({ fileName: file.name, structure, scan: importRoomPlan(bytes) });
      } catch (error) {
        const code = error instanceof RoomPlanImportError ? error.code : undefined;
        setResult({
          fileName: file.name,
          structure,
          error: code === "no-room" ? "scan.errorNoRoom" : "scan.errorOther",
        });
      }
    } finally {
      setBusy(false);
    }
  }

  const found = result
    ? COUNTED.map(([kind, key]) => t(key, { count: result.structure.counts[kind] ?? 0 }))
    : [];
  const report = result
    ? [
        `DomusVox scan check`,
        `counts: ${JSON.stringify(result.structure.counts)}`,
        `furniture: ${JSON.stringify(result.structure.categories)}`,
        `sections: ${JSON.stringify(result.structure.sections)}`,
        `warnings: ${JSON.stringify(result.scan?.warnings ?? [])}`,
        `error: ${result.error ?? "none"}`,
        "",
        ...result.structure.lines,
      ].join("\n")
    : "";

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="scan" t={t} sub={setupSubViews(loadSetup(), t, false)}>
        <div class="scan">
          <header class="scan__header">
            <h1>{t("scan.title")}</h1>
          </header>
          <UpdateNotice t={t} />
          <p>{t("scan.intro")}</p>
          <p class="scan__privacy">{t("scan.privacy")}</p>

          <label class="scan__file">
            <span>{t("scan.choose")}</span>
            <input
              type="file"
              accept=".usdz,.usda,.usdc,.usd,.glb,.gltf,.zip,model/vnd.usdz+zip,model/gltf-binary,model/gltf+json,application/zip"
              disabled={busy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void read(file);
              }}
            />
          </label>

          <div role="status" class="scan__status">
            {busy && <p>{t("scan.reading")}</p>}
            {failure && <p class="scan__error">{t(failure)}</p>}
            {result && (
              <>
                <p>
                  {t("scan.found", { file: result.fileName, items: formatList(language, found) })}
                </p>
                {result.error && <p class="scan__error">{t(result.error)}</p>}
              </>
            )}
          </div>

          {result?.scan && <ScanPlan scan={result.scan} t={t} language={language} />}

          {result && (
            <section class="scan__support" aria-labelledby="scan-support">
              <h2 id="scan-support">{t("scan.supportHeading")}</h2>
              <p>{t("scan.supportText")}</p>
              <button
                type="button"

                onClick={() => {
                  void navigator.clipboard.writeText(report).then(() => {
                    setCopied(true);
                  });
                }}
              >
                {copied ? t("scan.copied") : t("scan.copy")}
              </button>
              <details>
                <summary>{t("scan.showStructure")}</summary>
                {/* Focusable, so the scrollable text can be scrolled with the keyboard. */}
                {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
                <pre class="scan__structure" tabIndex={0} aria-label={t("scan.showStructure")}>
                  {report}
                </pre>
              </details>
            </section>
          )}
        </div>
      </Workspace>
    </>
  );
}
