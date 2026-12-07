import { Result } from "../components/Result.tsx";
import {
  neededBy,
  OFFICIAL_CATALOG,
  PACKAGE_KINDS,
  planInstall,
  updatesFor,
  type Catalog,
  type CatalogPackage,
  type InstallPlan,
  type InstallProblem,
  type PackageKind,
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
  installFailure,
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
 * Workbench → Packages (#170, D50), in three columns (#356): areas on the left
 * (installed, available, updates, each kind), the packages of the chosen area
 * in the middle, the chosen package on the right with a preview of what a
 * choice brings and sends out. The catalogue of the domusvox-registry is only
 * asked on request. Installing several packages is all or nothing; removing one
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
  const [area, setArea] = useState<Area>("installed");
  const [focus, setFocus] = useState<string | undefined>();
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
      setError(t(installFailure(failure), { name: pkg ? name(pkg) : id }));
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
  const entries: Entry[] = [
    ...(installed ?? []).map((record) => ({
      id: record.id,
      kind: record.manifest.kind,
      record,
      pkg: catalog?.packages.find((p) => p.id === record.id),
    })),
    ...available.map((pkg) => ({ id: pkg.id, kind: pkg.kind, pkg })),
  ];
  const kinds = PACKAGE_KINDS.filter((kind) => entries.some((e) => e.kind === kind));
  const inArea = (e: Entry) =>
    area === "installed"
      ? e.record !== undefined
      : area === "available"
        ? e.record === undefined
        : area === "updates"
          ? updates.some((u) => u.id === e.id)
          : e.kind === area;
  const shown = entries.filter(inArea);
  const focused = entries.find((e) => e.id === focus) ?? shown[0];
  const areas: { id: Area; label: string; count: number }[] = [
    { id: "installed", label: t("packages.area.installed"), count: installed?.length ?? 0 },
    ...(catalog
      ? [{ id: "available" as const, label: t("packages.area.available"), count: available.length }]
      : []),
    ...(updates.length > 0
      ? [{ id: "updates" as const, label: t("packages.area.updates"), count: updates.length }]
      : []),
    ...kinds.map((kind) => ({
      id: kind,
      label: t(`packages.kind.${kind}`),
      count: entries.filter((e) => e.kind === kind).length,
    })),
  ];
  const areaLabel = areas.find((a) => a.id === area)?.label ?? t("packages.area.installed");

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

          {/* Three columns (#356): areas, the packages in the chosen one, and the chosen package. */}
          <div class="packages__columns">
            <nav class="packages__areas" aria-label={t("packages.areas")}>
              <ul>
                {areas.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      aria-current={a.id === area ? "true" : undefined}
                      onClick={() => {
                        setArea(a.id);
                        setFocus(undefined);
                      }}
                    >
                      <span>{a.label}</span>
                      <span class="packages__count">{a.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p class="setup__hint">{t("packages.catalogHint")}</p>
              <button
                type="button"
                class={catalog ? "secondary" : "primary"}
                disabled={busy !== undefined}
                onClick={() => {
                  void lookUp().then(() => {
                    setArea("available");
                  });
                }}
              >
                {t(catalog ? "packages.catalogAgain" : "packages.catalogButton")}
              </button>
            </nav>

            <section class="packages__middle" aria-labelledby="packages-area">
              <h2 id="packages-area">{areaLabel}</h2>
              {installed === undefined ? (
                <p>{t("packages.reading")}</p>
              ) : shown.length === 0 ? (
                <p>
                  {area === "installed"
                    ? t("packages.none")
                    : area === "available" && catalog
                      ? t("packages.allInstalled")
                      : t("packages.nothingHere")}
                </p>
              ) : (
                <ul class="packages__list">
                  {shown.map((entry) => {
                    const label = name(entry.record?.manifest ?? entry.pkg ?? { name: {} });
                    return (
                      <li
                        key={entry.id}
                        class={entry.id === focused?.id ? "is-focused" : undefined}
                      >
                        {entry.pkg && !entry.record && (
                          <input
                            type="checkbox"
                            aria-label={t("packages.chooseOne", { name: label })}
                            checked={chosen.includes(entry.id)}
                            onChange={(event) => {
                              const on = event.currentTarget.checked;
                              setChosen(
                                on ? [...chosen, entry.id] : chosen.filter((c) => c !== entry.id),
                              );
                            }}
                          />
                        )}
                        <button
                          type="button"
                          class="packages__pick"
                          aria-pressed={entry.id === focused?.id}
                          onClick={() => {
                            setFocus(entry.id);
                          }}
                        >
                          <strong>{label}</strong>
                          <span>
                            {entry.record
                              ? t("packages.versionLine", {
                                  version: entry.record.version,
                                  count: entry.record.elements.length,
                                })
                              : t(`packages.kind.${entry.kind}`)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {area === "installed" && <p class="setup__hint">{t("packages.removeHint")}</p>}
            </section>

            <section class="packages__detail" aria-labelledby="packages-detail">
              {focused ? (
                <Detail
                  entry={focused}
                  t={t}
                  language={language}
                  name={name}
                  users={neededBy(focused.id, current)}
                  update={updates.find((u) => u.id === focused.id)?.to}
                  busy={busy !== undefined}
                  chosen={chosen.includes(focused.id)}
                  onChoose={(on) => {
                    setChosen(
                      on ? [...chosen, focused.id] : chosen.filter((c) => c !== focused.id),
                    );
                  }}
                  onUpdate={() => void install([focused.id])}
                  onRemove={(record) => void remove(record)}
                />
              ) : (
                <p id="packages-detail">{t("packages.pickOne")}</p>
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
        </div>
      </Workspace>
    </>
  );
}

/** One line of the middle column: an installed package, or one from the catalogue. */
interface Entry {
  readonly id: string;
  readonly kind: PackageKind;
  readonly record?: PackageRecord;
  readonly pkg?: CatalogPackage | undefined;
}

/** The areas of the left column: what is here, what could come, and each kind of package. */
type Area = "installed" | "available" | "updates" | PackageKind;

/** The chosen package in the right column: what it is, where it comes from, what it sends. */
function Detail({
  entry,
  t,
  language,
  name,
  users,
  update,
  busy,
  chosen,
  onChoose,
  onUpdate,
  onRemove,
}: {
  entry: Entry;
  t: Translate;
  language: Language;
  name: (pkg: { name: Record<string, string> }) => string;
  users: readonly string[];
  update: string | undefined;
  busy: boolean;
  chosen: boolean;
  onChoose: (on: boolean) => void;
  onUpdate: () => void;
  onRemove: (record: PackageRecord) => void;
}) {
  const about = entry.record?.manifest ?? entry.pkg;
  if (!about) return null;
  const label = name(about);
  const latest = entry.pkg?.versions[0];
  const network = entry.record?.manifest.network ?? latest?.network ?? [];
  return (
    <>
      <h2 id="packages-detail">{label}</h2>
      <p>{about.description[language] ?? about.description.en}</p>
      <dl class="packages__facts">
        <dt>{t("packages.fact.kind")}</dt>
        <dd>{t(`packages.kind.${entry.kind}`)}</dd>
        <dt>{t("packages.fact.version")}</dt>
        <dd>
          {entry.record
            ? t("packages.versionLine", {
                version: entry.record.version,
                count: entry.record.elements.length,
              })
            : latest
              ? `${t("packages.versionLine", { version: latest.version, count: latest.elements })} · ${size(latest.size.download, language)}`
              : ""}
        </dd>
        <dt>{t("packages.fact.licence")}</dt>
        <dd>{about.licence}</dd>
        {about.authors.length > 0 && (
          <>
            <dt>{t("packages.fact.authors")}</dt>
            <dd>
              {formatList(
                language,
                about.authors.map((a) => a.name),
              )}
            </dd>
          </>
        )}
        {about.attribution && (
          <>
            <dt>{t("packages.fact.credit")}</dt>
            <dd>{about.attribution}</dd>
          </>
        )}
        <dt>{t("packages.fact.network")}</dt>
        <dd>
          {network.length === 0
            ? t("packages.sendsNothing")
            : t("packages.sendsTo", { hosts: formatList(language, network) })}
        </dd>
      </dl>
      {update && <p>{t("packages.updateAvailable", { version: update })}</p>}
      <p class="packages__actions">
        {entry.record && update && (
          <button type="button" class="secondary" disabled={busy} onClick={onUpdate}>
            {t("packages.update", { name: label })}
          </button>
        )}
        {entry.record && (
          <button
            type="button"
            class="secondary"
            disabled={busy || users.length > 0}
            aria-describedby={users.length > 0 ? `needed-${entry.id}` : undefined}
            onClick={() => {
              if (entry.record) onRemove(entry.record);
            }}
          >
            {t("packages.remove", { name: label })}
          </button>
        )}
        {!entry.record && (
          <button
            type="button"
            class={chosen ? "secondary" : "primary"}
            disabled={busy}
            onClick={() => {
              onChoose(!chosen);
            }}
          >
            {t(chosen ? "packages.unchoose" : "packages.choose1", { name: label })}
          </button>
        )}
      </p>
      {users.length > 0 && (
        <p id={`needed-${entry.id}`} class="setup__hint">
          {t("packages.stillNeeded", { names: formatList(language, users) })}
        </p>
      )}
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
