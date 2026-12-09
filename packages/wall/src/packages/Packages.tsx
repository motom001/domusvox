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
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import {
  Button,
  ButtonRow,
  Card,
  ColumnHead,
  Disclosure,
  EntryList,
  Facts,
  ListEntry,
  Notice,
  SectionTitle,
  Tag,
} from "@basis-app/ui";
import { currentHome, setPageTitle } from "../homes/store.ts";
import { createTranslator, formatList, type Language, type Translate } from "../i18n/index.ts";
import { setPackageTopics } from "../topics.ts";
import type { PackageRecord } from "./archive.ts";
import { acceptBundled, declineBundled, DOMUSVOX_VERSION, installBundled } from "./bundled.ts";
import { BUILD, builtAt, channelOf, shortCommit } from "./version.ts";
import {
  BundleError,
  bundlePlan,
  fromBundle,
  makeBundle,
  readBundleFile,
} from "./offline-bundle.ts";
import {
  asInstalled,
  fetchCatalog,
  installAll,
  InstallError,
  installFailure,
  fetchBytes,
  listInstalled,
  removePackage,
} from "./store.ts";

type Busy =
  | { readonly kind: "catalog" }
  | { readonly kind: "bundle" }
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
export function Packages({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [installed, setInstalled] = useState<PackageRecord[] | undefined>();
  const [catalog, setCatalog] = useState<Catalog | undefined>();
  const [busy, setBusy] = useState<Busy | undefined>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [focus, setFocus] = useState<string | undefined>();
  const [expert, setExpert] = useState(false);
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
    await installPlan(catalog, planInstall(catalog, ids, current, DOMUSVOX_VERSION));
  };

  const installPlan = async (
    from: Catalog,
    todo: InstallPlan,
    get?: Parameters<typeof installAll>[2],
  ) => {
    if (todo.problems.length > 0 || todo.steps.length === 0) return;
    setError("");
    try {
      await installAll(
        todo.steps,
        (done, total) => {
          setBusy({ kind: "install", done, total });
          setMessage(t("packages.progress", { done, total }));
        },
        get,
      );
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
      const pkg = from.packages.find((p) => p.id === id);
      setError(t(installFailure(failure), { name: pkg ? name(pkg) : id }));
    } finally {
      setBusy(undefined);
      await reload();
    }
  };

  // For a DomusVox without internet (#173): the installed packages in one file, and back.
  const offlinePlan = catalog
    ? bundlePlan(
        catalog,
        current.filter((p) => catalog.packages.some((c) => c.id === p.id)).map((p) => p.id),
        DOMUSVOX_VERSION,
      )
    : [];
  const saveBundle = async () => {
    if (!catalog || offlinePlan.length === 0) return;
    setBusy({ kind: "bundle" });
    setError("");
    try {
      const bytes = await makeBundle(catalog, offlinePlan, fetchBytes, (done, total) => {
        setMessage(t("packages.bundle.progress", { done, total }));
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([bytes.slice()], { type: "application/zip" }));
      link.download = `domusvox-packages-${new Date().toISOString().slice(0, 10)}.zip`;
      link.click();
      setTimeout(() => {
        URL.revokeObjectURL(link.href);
      }, 10_000);
      setMessage(t("packages.bundle.saved", { count: offlinePlan.length }));
    } catch {
      setMessage("");
      setError(t("packages.bundle.downloadFailed"));
    } finally {
      setBusy(undefined);
    }
  };
  const loadBundle = async (file: File) => {
    setError("");
    setMessage("");
    let bundle;
    try {
      bundle = readBundleFile(new Uint8Array(await file.arrayBuffer()));
    } catch (failure) {
      const reason = failure instanceof BundleError ? failure.reason : "format";
      setError(t(`packages.bundle.refused.${reason}`));
      return;
    }
    const todo = fromBundle(bundle.catalog, current, DOMUSVOX_VERSION);
    if (todo.problems.length > 0) {
      setError(
        formatList(
          language,
          todo.problems.map((p) => problemText(p, t)),
        ),
      );
      return;
    }
    if (todo.steps.length === 0) {
      setMessage(t("packages.bundle.nothingNew"));
      return;
    }
    await installPlan(bundle.catalog, todo, bundle.get);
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
    const update = updates.find((u) => u.id === entry.id);
    return (
      <ListEntry
        key={entry.id}
        title={name(entry.record?.manifest ?? entry.pkg ?? { name: {} })}
        id={entry.id}
        tag={
          update ? (
            <Tag tone="warn" small title={t("packages.updateAvailable", { version: update.to })}>
              {update.to}
            </Tag>
          ) : undefined
        }
        sub={
          entry.record
            ? t("packages.versionLine", {
                version: entry.record.version,
                count: entry.record.elements.length,
              })
            : t(`packages.kind.${entry.kind}`)
        }
        current={entry.id === focus}
        onSelect={() => {
          setFocus(entry.id);
        }}
      />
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
      {/* As in Ablago (#356): views, the list and the chosen package in the shared three columns. */}
      <Workspace
        area="workbench"
        current="packages"
        t={t}
        columns={{
          open: focused?.id ?? "domusvox",
          list: (
            <section class="packages__list" aria-labelledby="packages-title">
              <ColumnHead
                id="packages-title"
                title={t("view.packages")}
                lead={t("packages.intro")}
              />
              <UpdateNotice t={t} />
              <ButtonRow>
                <Button
                  busy={busy?.kind === "catalog"}
                  disabled={busy !== undefined}
                  onClick={() => void lookUp()}
                >
                  {t(catalog ? "packages.catalogAgain" : "packages.catalogButton")}
                </Button>
              </ButtonRow>
              {message && <Notice>{message}</Notice>}
              {error && <Notice tone="bad">{error}</Notice>}
              {/* Expert mode as in Ablago: what most people never need, behind a framed fold. */}
              <div class="packages__expert">
                <Disclosure
                  framed
                  open={expert}
                  controls="packages-expert"
                  hint={t("packages.expertHint")}
                  onToggle={() => {
                    setExpert(!expert);
                  }}
                >
                  {t("packages.expert")}
                </Disclosure>
                {expert && (
                  <div id="packages-expert" class="ba-disclosure-body">
                    <Notice tone="warn">{t("packages.expertWarning")}</Notice>
                    <h3 class="packages__expert-title">{t("packages.bundle.heading")}</h3>
                    <p class="packages__expert-text">{t("packages.bundle.text")}</p>
                    <ButtonRow>
                      <Button
                        busy={busy?.kind === "bundle"}
                        disabled={busy !== undefined || offlinePlan.length === 0}
                        aria-describedby="packages-bundle-hint"
                        onClick={() => void saveBundle()}
                      >
                        {offlinePlan.length > 0
                          ? t("packages.bundle.save", { count: offlinePlan.length })
                          : t("packages.bundle.saveNone")}
                      </Button>
                    </ButtonRow>
                    <p id="packages-bundle-hint" class="form-hint">
                      {t(catalog ? "packages.bundle.saveHint" : "packages.bundle.needsCatalog")}
                    </p>
                    <label class="packages__expert-title" for="packages-bundle-file">
                      {t("packages.bundle.upload")}
                    </label>
                    <input
                      id="packages-bundle-file"
                      type="file"
                      accept=".zip,application/zip"
                      aria-describedby="packages-upload-hint"
                      disabled={busy !== undefined}
                      onChange={(event) => {
                        const input = event.currentTarget;
                        const file = input.files?.[0];
                        input.value = "";
                        if (file) void loadBundle(file);
                      }}
                    />
                    <p id="packages-upload-hint" class="form-hint">
                      {t("packages.bundle.uploadHint")}
                    </p>
                  </div>
                )}
              </div>
              {/* DomusVox itself comes first: which version runs here (#687 follow-up). */}
              <EntryList label="DomusVox">
                <ListEntry
                  title="DomusVox"
                  sub={versionLine(t)}
                  current={!focused}
                  onSelect={() => {
                    setFocus(undefined);
                  }}
                />
              </EntryList>
              <SectionTitle
                id="packages-installed"
                action={
                  updates.length > 0 && (
                    <Button
                      kind="primary"
                      disabled={busy !== undefined}
                      onClick={() => void install(updates.map((u) => u.id))}
                    >
                      {t("packages.updateAll", { count: updates.length })}
                    </Button>
                  )
                }
              >
                {t("packages.area.installed")}
              </SectionTitle>
              {installed === undefined ? (
                <p class="packages__empty">{t("packages.reading")}</p>
              ) : installed.length === 0 ? (
                <p class="packages__empty">{t("packages.none")}</p>
              ) : (
                <EntryList label={t("packages.area.installed")}>
                  {entries.filter((e) => e.record).map(line)}
                </EntryList>
              )}
              <SectionTitle id="packages-available">{t("packages.area.available")}</SectionTitle>
              {!catalog ? (
                <p class="packages__empty">{t("packages.catalogHint")}</p>
              ) : available.length === 0 ? (
                <p class="packages__empty">{t("packages.allInstalled")}</p>
              ) : (
                <EntryList label={t("packages.area.available")}>
                  {entries.filter((e) => !e.record).map(line)}
                </EntryList>
              )}
            </section>
          ),
          detail: (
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
                    <ButtonRow>
                      <Button
                        kind="create"
                        disabled={busy !== undefined || plan.problems.length > 0}
                        onClick={() => void install([focused.id])}
                      >
                        {t("packages.install", { count: plan.steps.length })}
                      </Button>
                    </ButtonRow>
                  )}
                </Detail>
              ) : (
                <DomusVox t={t} language={language} />
              )}
            </section>
          ),
        }}
      />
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
      <ColumnHead over={t("version.over")} title="DomusVox" lead={t("version.lead")} />
      <Facts
        rows={[
          { label: t("packages.fact.version"), value: BUILD.version },
          {
            label: t("version.channel"),
            value: BUILD.onlineDemo
              ? t("version.channelDemo")
              : channel
                ? t(`version.channel.${channel}`)
                : t("version.channelOwn"),
          },
          { label: t("version.built"), value: built },
          {
            label: t("version.openPlan3D"),
            value: BUILD.openPlan3D ? <code>{shortCommit(BUILD.openPlan3D)}</code> : undefined,
          },
        ]}
      />
      {!BUILD.onlineDemo && (
        <Card>
          <h2 class="packages__card-title">{t("version.updateHeading")}</h2>
          <p>{t("version.updateText")}</p>
          <pre>
            <code>{UPDATE_COMMAND}</code>
          </pre>
          <p>{t("version.channels")}</p>
        </Card>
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
      <ColumnHead
        over={t("packages.package")}
        title={label}
        aside={entry.id}
        lead={about.description[language] ?? about.description.en}
      />
      <Card>
        <Facts
          framed={false}
          rows={[
            { label: t("packages.fact.kind"), value: t(`packages.kind.${entry.kind}`) },
            {
              label: t(entry.record ? "packages.fact.installed" : "packages.fact.version"),
              value: entry.record
                ? t("packages.versionLine", {
                    version: entry.record.version,
                    count: entry.record.elements.length,
                  })
                : latest
                  ? `${t("packages.versionLine", { version: latest.version, count: latest.elements })} · ${size(latest.size.download, language)}`
                  : "",
            },
            {
              label: t("packages.fact.inCatalog"),
              value: entry.record && latest ? latest.version : undefined,
            },
            { label: t("packages.fact.licence"), value: about.licence },
            {
              label: t("packages.fact.authors"),
              value:
                about.authors.length > 0
                  ? formatList(
                      language,
                      about.authors.map((a) => a.name),
                    )
                  : undefined,
            },
            { label: t("packages.fact.credit"), value: about.attribution },
            {
              label: t("packages.fact.network"),
              value:
                network.length === 0
                  ? t("packages.sendsNothing")
                  : t("packages.sendsTo", { hosts: formatList(language, network) }),
            },
          ]}
        />
        {entry.record && (
          <ButtonRow>
            {update && (
              <Button kind="primary" disabled={busy} onClick={onUpdate}>
                {t("packages.update", { name: label })}
              </Button>
            )}
            <Button
              kind="danger"
              icon={<TrashIcon />}
              disabled={busy || users.length > 0}
              aria-describedby={users.length > 0 ? `needed-${entry.id}` : undefined}
              onClick={() => {
                if (entry.record) onRemove(entry.record);
              }}
            >
              {t("packages.remove", { name: label })}
            </Button>
          </ButtonRow>
        )}
        {users.length > 0 && (
          <p id={`needed-${entry.id}`} class="setup__hint">
            {t("packages.stillNeeded", { names: formatList(language, users) })}
          </p>
        )}
        {entry.record && <p class="setup__hint">{t("packages.removeHint")}</p>}
      </Card>
      {children}
    </>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path
        d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v4.5M9.2 6.5v4.5"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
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
