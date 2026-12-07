import { Result } from "../components/Result.tsx";
import {
  neededBy,
  OFFICIAL_CATALOG,
  planInstall,
  updatesFor,
  type Catalog,
  type CatalogPackage,
  type InstallPlan,
  type InstallProblem,
} from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { currentHome, setPageTitle } from "../homes/store.ts";
import { createTranslator, formatList, type Language, type Translate } from "../i18n/index.ts";
import { setPackageTopics } from "../topics.ts";
import type { PackageRecord } from "./archive.ts";
import { acceptBundled, declineBundled, DOMUSVOX_VERSION, installBundled } from "./bundled.ts";
import {
  asInstalled,
  fetchCatalog,
  installAll,
  InstallError,
  listInstalled,
  removePackage,
} from "./store.ts";

type Busy =
  | { readonly kind: "catalog" }
  | { readonly kind: "install"; readonly done: number; readonly total: number }
  | { readonly kind: "remove"; readonly id: string };

const size = (bytes: number, language: Language) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024)).toLocaleString(language)} KB`
    : `${(bytes / 1024 / 1024).toLocaleString(language, { maximumFractionDigits: 1 })} MB`;

function problemText(problem: InstallProblem, t: Translate): string {
  switch (problem.kind) {
    case "unknown":
      return t("packages.problem.unknown", { id: problem.id });
    case "too-new":
      return t("packages.problem.tooNew", { id: problem.id, needs: problem.needs });
    case "no-fitting-version":
      return t("packages.problem.noVersion", { id: problem.id, range: problem.range });
    case "other-publisher":
      return t("packages.problem.publisher", { id: problem.id, publisher: problem.publisher });
  }
}

/**
 * Workbench → Packages (#170, D50): the installed packages, and on request the
 * catalogue of the domusvox-registry with a preview of what a choice brings
 * and sends out. Installing several packages is all or nothing; removing one
 * leaves its pieces in the house as plain blocks.
 */
export function Packages({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [installed, setInstalled] = useState<PackageRecord[] | undefined>();
  const [catalog, setCatalog] = useState<Catalog | undefined>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState<Busy | undefined>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const name = (pkg: { name: Record<string, string> }) => pkg.name[language] ?? pkg.name.en ?? "";

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.packages"), currentHome()?.name ?? null);
  }, [language, t]);

  const reload = async () => {
    try {
      const records = await listInstalled();
      setInstalled(records);
      setPackageTopics(records);
    } catch {
      setInstalled([]);
      setError(t("packages.storageFailed"));
    }
  };
  useEffect(() => {
    // Only once; installing and removing reload by themselves. The packages that
    // ship with DomusVox are installed first, if they are not there yet (#280).
    void installBundled().then(reload);
  }, []);

  const current = asInstalled(installed ?? []);
  const plan: InstallPlan | undefined =
    catalog && chosen.length > 0
      ? planInstall(catalog, chosen, current, DOMUSVOX_VERSION)
      : undefined;
  const updates = catalog ? updatesFor(catalog, current, DOMUSVOX_VERSION) : [];

  const lookUp = async () => {
    setBusy({ kind: "catalog" });
    setError("");
    setMessage(t("packages.catalogLoading"));
    try {
      const found = await fetchCatalog(OFFICIAL_CATALOG);
      setCatalog(found);
      setMessage(t("packages.catalogLoaded", { count: found.packages.length }));
    } catch {
      setMessage("");
      setError(t("packages.catalogFailed"));
    } finally {
      setBusy(undefined);
    }
  };

  const install = async (ids: readonly string[]) => {
    if (!catalog) return;
    const todo = planInstall(catalog, ids, current, DOMUSVOX_VERSION);
    if (todo.problems.length > 0 || todo.steps.length === 0) return;
    setError("");
    try {
      await installAll(todo.steps, (done, total) => {
        setBusy({ kind: "install", done, total });
        setMessage(t("packages.progress", { done, total }));
      });
      acceptBundled(todo.steps.map((s) => s.package.id));
      setMessage(
        t("packages.installed", {
          names: formatList(
            language,
            todo.steps.map((s) => name(s.package)),
          ),
        }),
      );
      setChosen([]);
    } catch (failure) {
      setMessage("");
      const id = failure instanceof InstallError ? failure.packageId : "";
      const pkg = catalog.packages.find((p) => p.id === id);
      setError(
        t(
          failure instanceof InstallError && failure.stage === "download"
            ? "packages.downloadFailed"
            : "packages.checkFailed",
          { name: pkg ? name(pkg) : id },
        ),
      );
    } finally {
      setBusy(undefined);
      await reload();
    }
  };

  const remove = async (record: PackageRecord) => {
    setBusy({ kind: "remove", id: record.id });
    setError("");
    try {
      await removePackage(record.id);
      declineBundled(record.id);
      setMessage(t("packages.removed", { name: name(record.manifest) }));
    } catch {
      setError(t("packages.storageFailed"));
    } finally {
      setBusy(undefined);
      await reload();
    }
  };

  const available = catalog?.packages.filter((p) => !current.some((i) => i.id === p.id)) ?? [];

  return (
    <>
      <AppHeader
        area="workbench"
        t={t}
        language={language}
        onLanguage={setLanguage}
        homeName={currentHome()?.name ?? null}
      />
      <Workspace area="workbench" current="packages" t={t}>
        <div class="homes packages">
          <h1>{t("view.packages")}</h1>
          <UpdateNotice t={t} />
          <p>{t("packages.intro")}</p>
          <Result tone="info">{message}</Result>
          {error && (
            <p role="alert" class="alert">
              {error}
            </p>
          )}

          <section aria-labelledby="packages-installed">
            <h2 id="packages-installed">{t("packages.installedHeading")}</h2>
            {installed === undefined ? (
              <p>{t("packages.reading")}</p>
            ) : installed.length === 0 ? (
              <p>{t("packages.none")}</p>
            ) : (
              <ul class="packages__list">
                {installed.map((record) => {
                  const users = neededBy(record.id, current);
                  const update = updates.find((u) => u.id === record.id);
                  return (
                    <li key={record.id}>
                      <h3>{name(record.manifest)}</h3>
                      <p>
                        {t("packages.versionLine", {
                          version: record.version,
                          count: record.elements.length,
                        })}
                      </p>
                      {update && <p>{t("packages.updateAvailable", { version: update.to })}</p>}
                      <p class="packages__actions">
                        {update && (
                          <button
                            type="button"
                            class="secondary"
                            disabled={busy !== undefined}
                            onClick={() => void install([record.id])}
                          >
                            {t("packages.update", { name: name(record.manifest) })}
                          </button>
                        )}
                        <button
                          type="button"
                          class="secondary"
                          disabled={busy !== undefined || users.length > 0}
                          aria-describedby={users.length > 0 ? `needed-${record.id}` : undefined}
                          onClick={() => void remove(record)}
                        >
                          {t("packages.remove", { name: name(record.manifest) })}
                        </button>
                      </p>
                      {users.length > 0 && (
                        <p id={`needed-${record.id}`} class="setup__hint">
                          {t("packages.stillNeeded", { names: formatList(language, users) })}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p class="setup__hint">{t("packages.removeHint")}</p>
          </section>

          <section aria-labelledby="packages-available">
            <h2 id="packages-available">{t("packages.availableHeading")}</h2>
            <p>{t("packages.catalogHint")}</p>
            <button
              type="button"
              class={catalog ? "secondary" : "primary"}
              disabled={busy !== undefined}
              onClick={() => void lookUp()}
            >
              {t(catalog ? "packages.catalogAgain" : "packages.catalogButton")}
            </button>
            {catalog && available.length === 0 && <p>{t("packages.allInstalled")}</p>}
            {available.length > 0 && (
              <fieldset class="setup__choices packages__choices">
                <legend>{t("packages.choose")}</legend>
                {available.map((pkg) => (
                  <label key={pkg.id} class="setup__choice">
                    <input
                      type="checkbox"
                      checked={chosen.includes(pkg.id)}
                      onChange={(event) => {
                        const on = event.currentTarget.checked;
                        setChosen(on ? [...chosen, pkg.id] : chosen.filter((c) => c !== pkg.id));
                      }}
                    />
                    <span>
                      <strong>{name(pkg)}</strong> ·{" "}
                      {pkg.description[language] ?? pkg.description.en}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            {plan && <Preview plan={plan} t={t} language={language} name={name} />}
            {plan && (
              <button
                type="button"
                class="primary"
                disabled={busy !== undefined || plan.problems.length > 0}
                onClick={() => void install(chosen)}
              >
                {t("packages.install", { count: plan.steps.length })}
              </button>
            )}
          </section>
        </div>
      </Workspace>
    </>
  );
}

/** What the chosen packages bring and send out, before anything is installed. */
function Preview({
  plan,
  t,
  language,
  name,
}: {
  plan: InstallPlan;
  t: Translate;
  language: Language;
  name: (pkg: CatalogPackage) => string;
}) {
  const total = plan.steps.reduce((sum, s) => sum + s.version.size.download, 0);
  return (
    <section class="setup__facts" aria-labelledby="packages-preview">
      <h3 id="packages-preview">{t("packages.previewHeading")}</h3>
      {plan.problems.length > 0 && (
        <ul class="setup__error">
          {plan.problems.map((p) => (
            <li key={`${p.kind}-${p.id}`}>{problemText(p, t)}</li>
          ))}
        </ul>
      )}
      <ul class="packages__preview">
        {plan.steps.map((step) => (
          <li key={step.package.id}>
            <strong>
              {name(step.package)} {step.version.version}
            </strong>
            {step.neededBy.length > 0 && (
              <> · {t("packages.comesAlong", { names: formatList(language, step.neededBy) })}</>
            )}
            {step.replaces && <> · {t("packages.replaces", { version: step.replaces })}</>}
            <br />
            {t("packages.previewLine", {
              licence: step.package.licence,
              count: step.version.elements,
              size: size(step.version.size.download, language),
            })}
            {step.package.attribution && (
              <>
                <br />
                {t("packages.credit", { credit: step.package.attribution })}
              </>
            )}
            <br />
            {step.version.network.length === 0
              ? t("packages.sendsNothing")
              : t("packages.sendsTo", { hosts: formatList(language, step.version.network) })}
          </li>
        ))}
      </ul>
      {plan.steps.length > 0 && <p>{t("packages.total", { size: size(total, language) })}</p>}
    </section>
  );
}
