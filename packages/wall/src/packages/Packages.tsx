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
  type PackageKind,
} from "@domusvox/core";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { ColumnDivider, useColumnWidth, type ColumnBounds } from "../components/ColumnDivider.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { currentHome, setPageTitle } from "../homes/store.ts";
import { createTranslator, formatList, type Language, type Translate } from "../i18n/index.ts";
import { setPackageTopics } from "../topics.ts";
import type { PackageRecord } from "./archive.ts";
import { acceptBundled, declineBundled, DOMUSVOX_VERSION, installBundled } from "./bundled.ts";
import { BUILD, builtAt, channelOf, shortCommit } from "./version.ts";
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
 * Workbench → Packages (#170, D50), laid out as in Ablago (#356): the list of
 * installed and available packages in a middle column next to the views, the
 * chosen package on the right with what it brings and sends out. The catalogue of the domusvox-registry is only
 * asked on request. Installing several packages is all or nothing; removing one
 * leaves its pieces in the house as plain blocks.
 */
/** Width of the package list in rem; the chosen package takes the rest. */
const LIST: ColumnBounds = { initial: 20, min: 14, max: 40 };

export function Packages({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [installed, setInstalled] = useState<PackageRecord[] | undefined>();
  const [catalog, setCatalog] = useState<Catalog | undefined>();
  const [busy, setBusy] = useState<Busy | undefined>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [listWidth, setListWidth] = useColumnWidth("domusvox.packagesListWidth", LIST);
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
  const focused = entries.find((e) => e.id === focus);
  const plan: InstallPlan | undefined =
    catalog && focused && !focused.record
      ? planInstall(catalog, [focused.id], current, DOMUSVOX_VERSION)
      : undefined;
  const line = (entry: Entry) => {
    const label = name(entry.record?.manifest ?? entry.pkg ?? { name: {} });
    const update = updates.find((u) => u.id === entry.id);
    return (
      <li key={entry.id}>
        <button
          type="button"
          class={entry.id === focus ? "entry is-on" : "entry"}
          aria-current={entry.id === focus ? "true" : undefined}
          onClick={() => {
            setFocus(entry.id);
          }}
        >
          <span class="entry__title">{label}</span>
          <span class="entry__sub">
            {entry.record
              ? t("packages.versionLine", {
                  version: entry.record.version,
                  count: entry.record.elements.length,
                })
              : t(`packages.kind.${entry.kind}`)}
            {update && <> · {t("packages.updateAvailable", { version: update.to })}</>}
          </span>
        </button>
      </li>
    );
  };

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
        {/* As in Ablago (#356): the list in a middle column, the chosen package on the right. */}
        <div class="packages" style={{ "--list-width": `${String(listWidth)}rem` }}>
          <section class="packages__list" aria-labelledby="packages-title">
            <h1 id="packages-title">{t("view.packages")}</h1>
            <UpdateNotice t={t} />
            {/* DomusVox itself comes first: which version runs here (#687 follow-up). */}
            <ul class="packages__entries" aria-label="DomusVox">
              <li>
                <button
                  type="button"
                  class={focused ? "entry" : "entry is-on"}
                  aria-current={focused ? undefined : "true"}
                  onClick={() => {
                    setFocus(undefined);
                  }}
                >
                  <span class="entry__title">DomusVox</span>
                  <span class="entry__sub">{versionLine(t)}</span>
                </button>
              </li>
            </ul>
            <p class="packages__lead">{t("packages.intro")}</p>
            <p class="packages__buttons">
              <button
                type="button"
                class="secondary"
                disabled={busy !== undefined}
                onClick={() => void lookUp()}
              >
                {t(catalog ? "packages.catalogAgain" : "packages.catalogButton")}
              </button>
            </p>
            <Result tone="info">{message}</Result>
            {error && (
              <p role="alert" class="alert">
                {error}
              </p>
            )}
            <h2 class="packages__over" id="packages-installed">
              {t("packages.area.installed")}
            </h2>
            {installed === undefined ? (
              <p class="packages__empty">{t("packages.reading")}</p>
            ) : installed.length === 0 ? (
              <p class="packages__empty">{t("packages.none")}</p>
            ) : (
              <ul class="packages__entries" aria-labelledby="packages-installed">
                {entries.filter((e) => e.record).map(line)}
              </ul>
            )}
            <h2 class="packages__over" id="packages-available">
              {t("packages.area.available")}
            </h2>
            {!catalog ? (
              <p class="packages__empty">{t("packages.catalogHint")}</p>
            ) : available.length === 0 ? (
              <p class="packages__empty">{t("packages.allInstalled")}</p>
            ) : (
              <ul class="packages__entries" aria-labelledby="packages-available">
                {entries.filter((e) => !e.record).map(line)}
              </ul>
            )}
          </section>

          <ColumnDivider
            label={t("workspace.listDivider")}
            valueText={t("workspace.listWidth", { width: listWidth, max: LIST.max })}
            hint={t("workspace.listDividerHint")}
            width={listWidth}
            bounds={LIST}
            onWidth={setListWidth}
          />

          <section class="packages__detail" aria-label={t("packages.detail")}>
            {focused ? (
              <Detail
                entry={focused}
                t={t}
                language={language}
                name={name}
                users={neededBy(focused.id, current)}
                update={updates.find((u) => u.id === focused.id)?.to}
                busy={busy !== undefined}
                onUpdate={() => void install([focused.id])}
                onRemove={(record) => void remove(record)}
              >
                {plan && <Preview plan={plan} t={t} language={language} name={name} />}
                {plan && (
                  <p class="packages__actions">
                    <button
                      type="button"
                      class="primary"
                      disabled={busy !== undefined || plan.problems.length > 0}
                      onClick={() => void install([focused.id])}
                    >
                      {t("packages.install", { count: plan.steps.length })}
                    </button>
                  </p>
                )}
              </Detail>
            ) : (
              <DomusVox t={t} language={language} />
            )}
          </section>
        </div>
      </Workspace>
    </>
  );
}

/** How a Docker install gets the newest image of its channel (docs/guides/install-nas.md). */
const UPDATE_COMMAND = "docker compose pull && docker compose up -d";

/** Version and channel of DomusVox in one line. */
function versionLine(t: Translate): string {
  if (BUILD.onlineDemo) return t("version.lineDemo", { version: BUILD.version });
  return BUILD.channel
    ? t("version.line", { version: BUILD.version, channel: BUILD.channel })
    : t("version.lineOwn", { version: BUILD.version });
}

/** DomusVox itself in the right column: which build runs here and how it gets newer. */
function DomusVox({ t, language }: { t: Translate; language: Language }) {
  const built = builtAt(BUILD, language);
  const channel = channelOf(BUILD);
  return (
    <>
      <p class="packages__over">{t("version.over")}</p>
      <h2 class="packages__name">DomusVox</h2>
      <p class="packages__lead">{t("version.lead")}</p>
      <div class="packages__card">
        <dl class="packages__facts">
          <dt>{t("packages.fact.version")}</dt>
          <dd>{BUILD.version}</dd>
          <dt>{t("version.channel")}</dt>
          <dd>
            {BUILD.onlineDemo
              ? t("version.channelDemo")
              : channel
                ? t(`version.channel.${channel}`)
                : t("version.channelOwn")}
          </dd>
          {built && (
            <>
              <dt>{t("version.built")}</dt>
              <dd>{built}</dd>
            </>
          )}
          {BUILD.openPlan3D && (
            <>
              <dt>{t("version.openPlan3D")}</dt>
              <dd>
                <code>{shortCommit(BUILD.openPlan3D)}</code>
              </dd>
            </>
          )}
        </dl>
      </div>
      {!BUILD.onlineDemo && (
        <div class="packages__card">
          <h3>{t("version.updateHeading")}</h3>
          <p>{t("version.updateText")}</p>
          <pre>
            <code>{UPDATE_COMMAND}</code>
          </pre>
          <p>{t("version.channels")}</p>
        </div>
      )}
    </>
  );
}

/** One line of the list: an installed package, or one from the catalogue. */
interface Entry {
  readonly id: string;
  readonly kind: PackageKind;
  readonly record?: PackageRecord;
  readonly pkg?: CatalogPackage | undefined;
}

/** The chosen package in the right column: what it is, where it comes from, what it sends. */
function Detail({
  entry,
  t,
  language,
  name,
  users,
  update,
  busy,
  onUpdate,
  onRemove,
  children,
}: {
  entry: Entry;
  t: Translate;
  language: Language;
  name: (pkg: { name: Record<string, string> }) => string;
  users: readonly string[];
  update: string | undefined;
  busy: boolean;
  onUpdate: () => void;
  onRemove: (record: PackageRecord) => void;
  children?: ComponentChildren;
}) {
  const about = entry.record?.manifest ?? entry.pkg;
  if (!about) return null;
  const label = name(about);
  const latest = entry.pkg?.versions[0];
  const network = entry.record?.manifest.network ?? latest?.network ?? [];
  return (
    <>
      <p class="packages__over">{t("packages.package")}</p>
      <h2 class="packages__name">{label}</h2>
      <p class="packages__lead">{about.description[language] ?? about.description.en}</p>
      <div class="packages__card">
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
        </p>
        {users.length > 0 && (
          <p id={`needed-${entry.id}`} class="setup__hint">
            {t("packages.stillNeeded", { names: formatList(language, users) })}
          </p>
        )}
        {entry.record && <p class="setup__hint">{t("packages.removeHint")}</p>}
      </div>
      {children}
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
