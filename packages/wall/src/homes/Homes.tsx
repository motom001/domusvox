import {
  activeHome,
  addHome,
  localize,
  adoptHome,
  openHome,
  removeHome,
  renameHome,
  undoRemove,
  type HomeEntry,
  type HomeIndex,
  type VersionInfo,
  type House,
  type VersionSource,
} from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";
import {
  loadHomes,
  saveHomes,
  setPageTitle,
  setupKey,
  touch,
  versionStore,
  type HomeSnapshot,
} from "./store.ts";
import {
  mirrorToServer,
  nameOnServer,
  serverExportUrl,
  serverHistory,
  serverHomes,
  serverHouse,
  type ServerHome,
  type ServerVersion,
  onServerSave,
  serverKeeps,
} from "./server-versions.ts";
import { Result } from "../components/Result.tsx";
import { homeFileName, homeFileText, readHomeFile } from "./home-file.ts";

const SOURCE_KEY: Record<VersionSource, MessageKey> = {
  setup: "homes.source.setup",
  editor: "homes.source.editor",
  walk: "homes.source.walk",
  openplan3d: "homes.source.openplan3d",
  laserlog: "homes.source.laserlog",
  restore: "homes.source.restore",
  import: "homes.source.import",
  devices: "homes.source.devices",
  memory: "homes.source.memory",
  electrical: "homes.source.electrical",
  network: "homes.source.network",
  zones: "homes.source.zones",
  pipes: "homes.source.pipes",
  ai: "homes.source.ai",
  device: "homes.source.device",
  kept: "homes.source.kept",
  heating: "homes.source.heating",
  topics: "homes.source.topics",
};

/** Remembers that the person chose the demo house; a new home should start empty instead. */
const DEMO_KEY = "domusvox.home";

function formatTime(iso: string, language: Language): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(
    date,
  );
}

function now(): string {
  return new Date().toISOString();
}

type Notice =
  | { readonly kind: "removed"; readonly home: HomeEntry }
  | { readonly kind: "renamed"; readonly home: HomeEntry }
  | { readonly kind: "opened"; readonly home: HomeEntry }
  | { readonly kind: "examples"; readonly count: number }
  | { readonly kind: "examplesFailed" }
  | { readonly kind: "imported"; readonly home: HomeEntry }
  | { readonly kind: "importFailed" };

/** Hands a file to the browser to save; nothing leaves the device. */
function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/** The house of a home as this device keeps it, or undefined. */
function storedHouse(id: string): unknown {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(setupKey(id)) ?? "null");
    return typeof stored === "object" && stored !== null
      ? (stored as { house?: unknown }).house
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The homes in this browser (#214): add, rename, open, delete with undo, and
 * go back to an earlier version of each (#215). Where DomusVox runs on its own
 * server, the versions are kept there too (#52) and can be brought back from there.
 */
export function Homes({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [index, setIndexState] = useState<HomeIndex>(loadHomes);
  const [changing, setChanging] = useState<string | undefined>();
  const sort = useTableSort<HomeIndex["homes"][number]>({
    name: (h) => h.name,
    changed: (h) => h.changedAt,
  });
  const [notice, setNotice] = useState<Notice | undefined>();
  const [newName, setNewName] = useState("");
  /** Whether this page came from a DomusVox server, which keeps the versions too. */
  const [onServer, setOnServer] = useState(false);
  /** The server has no data folder: what it keeps is gone after a restart. */
  const [inMemory, setInMemory] = useState(false);

  const setIndex = (next: HomeIndex) => {
    saveHomes(next);
    setIndexState(next);
  };
  const open = activeHome(index);
  const openName = open?.name ?? null;

  /** The homes on the server, also those set up on another device; none without a server. */
  const [fromServer, setFromServer] = useState<readonly ServerHome[]>([]);
  const [takingOver, setTakingOver] = useState<string | undefined>();
  const [takeOverFailed, setTakeOverFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const read = () =>
      void serverHomes().then((homes) => {
        if (!live) return;
        setOnServer(homes !== undefined);
        setInMemory(serverKeeps() === "memory");
        setFromServer(homes ?? []);
      });
    read();
    // A home this browser sent while the page is open shows up as on the server.
    const stop = onServerSave(read);
    return () => {
      live = false;
      stop();
    };
  }, []);
  /** Homes the server does not have yet: only this browser keeps them. */
  const onlyHere = (id: string) =>
    onServer && !fromServer.some((h) => h.id === id && h.newest !== undefined);
  const elsewhere = fromServer.filter(
    (h) => h.newest !== undefined && !index.homes.some((own) => own.id === h.id),
  );

  /** Takes over a home from the server with its newest house, and opens it. */
  const takeOver = async (home: ServerHome) => {
    if (!home.newest) return;
    setTakingOver(home.id);
    setTakeOverFailed(false);
    try {
      const house = await serverHouse(home.id, home.newest.id);
      const content: HomeSnapshot = { step: "done", example: false, house };
      const next = adoptHome(index, home, now());
      localStorage.setItem(setupKey(home.id), JSON.stringify(content));
      setIndex(next);
      await versionStore().save(home.id, content, { source: "import" });
      const entry = next.homes.find((h) => h.id === home.id);
      if (entry) setNotice({ kind: "opened", home: entry });
    } catch {
      setTakeOverFailed(true);
    } finally {
      setTakingOver(undefined);
    }
  };

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("homes.title"), openName);
  }, [language, t, openName]);

  const [loadingExamples, setLoadingExamples] = useState(false);
  /**
   * Adds the example homes, each fully planned (power, network, water, heating,
   * gas), as homes of their own. The open home stays open.
   */
  const loadExamples = async () => {
    setLoadingExamples(true);
    setNotice(undefined);
    try {
      const { exampleHomes } = await import("@domusvox/openplan3d/examples");
      let next = index;
      const added: HomeEntry[] = [];
      for (const example of exampleHomes()) {
        const result = addHome(next, localize(example.name, language), now());
        next = result.index;
        added.push(result.home);
        const content: HomeSnapshot = { step: "done", example: false, house: example.house };
        localStorage.setItem(setupKey(result.home.id), JSON.stringify(content));
        await versionStore().save(result.home.id, content, { source: "import" });
      }
      setIndex(index.active ? { ...next, active: index.active } : next);
      setNotice({ kind: "examples", count: added.length });
    } catch {
      setNotice({ kind: "examplesFailed" });
    } finally {
      setLoadingExamples(false);
    }
  };

  /** Adds a home from a file (#806): a home file or a DomusVox house. The open home stays open. */
  const importFile = async (file: File) => {
    setNotice(undefined);
    try {
      const { name, house } = readHomeFile(await file.text(), language);
      const result = addHome(index, name || t("homes.newDefaultName"), now());
      const content: HomeSnapshot = { step: "done", example: false, house };
      localStorage.setItem(setupKey(result.home.id), JSON.stringify(content));
      await versionStore().save(result.home.id, content, { source: "import" });
      setIndex(index.active ? { ...result.index, active: index.active } : result.index);
      setNotice({ kind: "imported", home: result.home });
    } catch {
      setNotice({ kind: "importFailed" });
    }
  };

  const add = (event: Event) => {
    event.preventDefault();
    const name = newName.trim() || t("homes.newDefaultName");
    const added = addHome(index, name, now());
    setIndex(added.index);
    try {
      localStorage.removeItem(DEMO_KEY);
    } catch {
      // Not stored.
    }
    // A new home starts with setting it up.
    window.location.href = "./setup.html";
  };

  return (
    <>
      <AppHeader
        area="workbench"
        t={t}
        language={language}
        onLanguage={setLanguage}
        homeName={open?.name ?? null}
      />
      <Workspace area="workbench" current="homes" t={t}>
        <div class="homes">
          <h1>{t("homes.title")}</h1>
          <UpdateNotice t={t} />
          <p>{t("homes.intro")}</p>
          <p class="note">{t(onServer ? "homes.privacyServer" : "homes.privacy")}</p>
          {inMemory && <Result tone="warn">{t("homes.serverInMemory")}</Result>}

          {index.homes.some((h) => onlyHere(h.id)) && (
            <Result tone="warn">{t("homes.onlyHereNote")}</Result>
          )}

          {index.homes.length === 0 ? (
            <p>{t("homes.none")}</p>
          ) : (
            <div class="homes__table-wrap">
              <table class="homes__table">
                <caption class="visually-hidden">{t("homes.title")}</caption>
                <thead>
                  <tr>
                    <SortHeader sort={sort} column="name" t={t}>
                      {t("homes.name")}
                    </SortHeader>
                    <SortHeader sort={sort} column="changed" t={t}>
                      {t("homes.changed")}
                    </SortHeader>
                    <th scope="col">
                      <span class="visually-hidden">{t("homes.actions")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sort.apply(index.homes).map((home) => (
                    <HomeRow
                      key={home.id}
                      home={home}
                      isOpen={home.id === open?.id}
                      onlyHere={onlyHere(home.id)}
                      changing={changing === home.id}
                      t={t}
                      language={language}
                      onChange={() => {
                        setChanging(changing === home.id ? undefined : home.id);
                      }}
                      onOpen={() => {
                        // Stays here, so it is clear what happened; the way on is right in the message.
                        setIndex(openHome(index, home.id));
                        setChanging(undefined);
                        setNotice({ kind: "opened", home });
                      }}
                      onRename={(name) => {
                        const next = renameHome(index, home.id, name);
                        setIndex(next);
                        const renamed = next.homes.find((h) => h.id === home.id);
                        if (renamed) {
                          setNotice({ kind: "renamed", home: renamed });
                          void nameOnServer(renamed.id, renamed.name);
                        }
                      }}
                      onRemove={() => {
                        setIndex(removeHome(index, home.id, now()));
                        setChanging(undefined);
                        setNotice({ kind: "removed", home });
                      }}
                      onRestored={() => {
                        setIndexState(loadHomes());
                      }}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p role="status" class="homes__status result result--info">
            {notice?.kind === "removed" && (
              <>
                {t("homes.removed", { name: notice.home.name })}{" "}
                <button
                  type="button"
                  class="toggle"
                  onClick={() => {
                    setIndex(undoRemove(index, notice.home.id));
                    setNotice(undefined);
                  }}
                >
                  {t("homes.undo")}
                </button>
              </>
            )}
            {notice?.kind === "renamed" && t("homes.renamed", { name: notice.home.name })}
            {notice?.kind === "examples" && t("homes.examplesAdded", { count: notice.count })}
            {notice?.kind === "examplesFailed" && t("homes.examplesFailed")}
            {notice?.kind === "imported" && t("homes.imported", { name: notice.home.name })}
            {notice?.kind === "importFailed" && (
              <span class="homes__error">{t("homes.importFailed")}</span>
            )}
            {notice?.kind === "opened" && (
              <>
                {t("homes.opened", { name: notice.home.name })}{" "}
                <a href="./">{t("homes.goHome", { name: notice.home.name })}</a>
                {" · "}
                <a href="./setup.html">{t("view.setup")}</a>
                {" · "}
                <a href="./plan-editor.html">{t("view.planEdit")}</a>
              </>
            )}
          </p>

          {elsewhere.length > 0 && (
            <section class="homes__elsewhere" aria-labelledby="homes-elsewhere">
              <h2 id="homes-elsewhere">{t("homes.elsewhere")}</h2>
              <p class="note">{t("homes.elsewhereHint")}</p>
              <ul class="homes__version-list">
                {elsewhere.map((home) => (
                  <li key={home.id}>
                    <span>
                      <strong>{home.name}</strong>
                      {home.newest && formatTime(home.newest.at, language)}
                    </span>
                    <button
                      type="button"
                      disabled={takingOver !== undefined}
                      onClick={() => {
                        void takeOver(home);
                      }}
                    >
                      {takingOver === home.id
                        ? t("homes.working")
                        : t("homes.takeOver", { name: home.name })}
                    </button>
                  </li>
                ))}
              </ul>
              <p role="status">
                {takeOverFailed && <span class="homes__error">{t("homes.takeOverFailed")}</span>}
              </p>
            </section>
          )}

          <section class="homes__examples" aria-labelledby="homes-examples">
            <h2 id="homes-examples">{t("homes.examples")}</h2>
            <p class="note">{t("homes.examplesHint")}</p>
            <button
              type="button"
              disabled={loadingExamples}
              onClick={() => {
                void loadExamples();
              }}
            >
              {t(loadingExamples ? "homes.examplesLoading" : "homes.examplesLoad")}
            </button>
          </section>

          <section class="homes__examples" aria-labelledby="homes-file">
            <h2 id="homes-file">{t("homes.fromFile")}</h2>
            <p class="note" id="homes-file-hint">
              {t("homes.fromFileHint")}
            </p>
            <label class="homes__load">
              {t("homes.fromFileLoad")}
              <input
                type="file"
                accept=".json,application/json"
                aria-describedby="homes-file-hint"
                onChange={(event) => {
                  const input = event.currentTarget;
                  const file = input.files?.[0];
                  input.value = "";
                  if (file) void importFile(file);
                }}
              />
            </label>
          </section>

          <form class="homes__new" onSubmit={add}>
            <h2>{t("homes.add")}</h2>
            <label class="homes__field">
              <span>{t("homes.newName")}</span>
              <input
                type="text"
                value={newName}
                maxLength={60}
                autoComplete="off"
                onInput={(event) => {
                  setNewName(event.currentTarget.value);
                }}
              />
            </label>
            <p class="note">{t("homes.newHint")}</p>
            <button type="submit" class="primary">
              {t("homes.create")}
            </button>
          </form>
        </div>
      </Workspace>
    </>
  );
}

interface HomeRowProps {
  readonly home: HomeEntry;
  readonly isOpen: boolean;
  /** The server does not have this home yet. */
  readonly onlyHere: boolean;
  readonly changing: boolean;
  readonly t: Translate;
  readonly language: Language;
  readonly onChange: () => void;
  readonly onOpen: () => void;
  readonly onRename: (name: string) => void;
  readonly onRemove: () => void;
  readonly onRestored: () => void;
}

/** One home: its name, when it changed, and below it, once asked for, what can be done with it. */
function HomeRow(props: HomeRowProps) {
  const { home, isOpen, changing, t, language } = props;
  const panel = `home-${home.id}`;
  return (
    <>
      <tr>
        <th scope="row">
          {home.name}
          {isOpen && <span class="tag homes__open">{t("homes.isOpen")}</span>}
          {props.onlyHere && <span class="tag homes__only-here">{t("homes.onlyHere")}</span>}
        </th>
        <td>{formatTime(home.changedAt, language)}</td>
        <td class="homes__row-actions">
          {!isOpen && (
            <button type="button" onClick={props.onOpen}>
              {t("homes.open")}
            </button>
          )}
          <button
            type="button"
            aria-expanded={changing}
            aria-controls={panel}
            aria-label={t("homes.changeOne", { name: home.name })}
            onClick={props.onChange}
          >
            {t("homes.change")}
          </button>
          {/* Right in the row, so it is found; "Undo" in the message brings the home back. */}
          <button
            type="button"
            aria-label={t("homes.remove", { name: home.name })}
            onClick={props.onRemove}
          >
            {t("homes.delete")}
          </button>
        </td>
      </tr>
      {changing && (
        <tr id={panel} class="homes__panel">
          <td colSpan={3}>
            <HomeActions {...props} />
          </td>
        </tr>
      )}
    </>
  );
}

function HomeActions({ home, t, language, onRename, onRestored }: HomeRowProps) {
  const [name, setName] = useState(home.name);
  const [versions, setVersions] = useState<readonly VersionInfo[] | undefined>();
  const [busy, setBusy] = useState<number | undefined>();
  const [failed, setFailed] = useState(false);
  const [restored, setRestored] = useState<string | undefined>();
  const [onServer, setOnServer] = useState<readonly ServerVersion[] | undefined>();
  const [busyServer, setBusyServer] = useState<string | undefined>();

  useEffect(() => {
    let live = true;
    void serverHistory(home.id).then((list) => {
      if (live) setOnServer(list);
    });
    return () => {
      live = false;
    };
  }, [home.id]);

  useEffect(() => {
    let live = true;
    versionStore()
      .list(home.id)
      .then((list) => {
        if (live) setVersions(list);
      })
      .catch(() => {
        if (live) setVersions([]);
      });
    return () => {
      live = false;
    };
  }, [home.id]);

  const restore = async (version: VersionInfo) => {
    setBusy(version.version);
    setFailed(false);
    setRestored(undefined);
    try {
      const store = versionStore();
      const content = await store.load(home.id, version.version);
      if (!content) throw new Error("missing");
      await store.save(home.id, content, { source: "restore" });
      writeSetup(home.id, content);
      setVersions(await store.list(home.id));
      setRestored(version.savedAt);
      onRestored();
    } catch {
      setFailed(true);
    } finally {
      setBusy(undefined);
    }
  };

  /** Brings back the house of a version on the server; the rest of the setup stays as it is. */
  const restoreFromServer = async (version: ServerVersion) => {
    setBusyServer(version.id);
    setFailed(false);
    setRestored(undefined);
    try {
      const house = await serverHouse(home.id, version.id);
      const stored: unknown = JSON.parse(localStorage.getItem(setupKey(home.id)) ?? "null");
      const current =
        typeof stored === "object" && stored !== null ? (stored as HomeSnapshot) : { step: "done" };
      const content: HomeSnapshot = { ...current, house };
      const store = versionStore();
      await store.save(home.id, content, { source: "restore" });
      writeSetup(home.id, content);
      mirrorToServer(home.id, house, "restore");
      setVersions(await store.list(home.id));
      setRestored(version.at);
      onRestored();
    } catch {
      setFailed(true);
    } finally {
      setBusyServer(undefined);
    }
  };

  const [exportFailed, setExportFailed] = useState(false);
  /** Saves the home with everything in its house as one file (#806). */
  const exportFile = () => {
    const house = storedHouse(home.id);
    if (house === undefined) {
      setExportFailed(true);
      return;
    }
    setExportFailed(false);
    download(homeFileText(home.name, house as House), homeFileName(home.name));
  };

  return (
    <div class="homes__actions">
      <p class="homes__export">
        <button type="button" onClick={exportFile} aria-describedby={`${home.id}-export-hint`}>
          {t("homes.exportFile")}
        </button>
        <span class="note" id={`${home.id}-export-hint`}>
          {exportFailed ? t("homes.exportEmpty") : t("homes.exportFileHint")}
        </span>
      </p>
      <form
        class="homes__rename"
        onSubmit={(event) => {
          event.preventDefault();
          onRename(name);
        }}
      >
        <label class="homes__field">
          <span>{t("homes.name")}</span>
          <input
            type="text"
            value={name}
            maxLength={60}
            autoComplete="off"
            onInput={(event) => {
              setName(event.currentTarget.value);
            }}
          />
        </label>
        <button type="submit" disabled={!name.trim() || name.trim() === home.name}>
          {t("homes.rename")}
        </button>
      </form>

      <details class="homes__versions">
        <summary>
          {versions === undefined
            ? t("homes.versionsLoading")
            : t("homes.versions", { count: versions.length })}
        </summary>
        {versions?.length === 0 && <p>{t("homes.versionsNone")}</p>}
        {versions !== undefined && versions.length > 0 && (
          <ol class="homes__version-list">
            {versions.map((v, i) => (
              <li key={v.version}>
                <span>
                  {formatTime(v.savedAt, language)} · {t(SOURCE_KEY[v.source])}
                  {i === 0 && <span class="tag">{t("homes.latest")}</span>}
                </span>
                {i > 0 && (
                  <button
                    type="button"
                    disabled={busy !== undefined}
                    onClick={() => {
                      void restore(v);
                    }}
                  >
                    {busy === v.version ? t("homes.working") : t("homes.restore")}
                    <span class="visually-hidden"> ({formatTime(v.savedAt, language)})</span>
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
        {onServer !== undefined && onServer.length > 0 && (
          <>
            <h3 class="homes__server-title">
              {t("homes.serverVersions", { count: onServer.length })}
            </h3>
            <ol class="homes__version-list">
              {onServer.map((v, i) => (
                <li key={v.id}>
                  <span>
                    {formatTime(v.at, language)} · {sourceLabel(v.origin, t)}
                    {i === 0 && <span class="tag">{t("homes.latest")}</span>}
                  </span>
                  <span class="homes__version-actions">
                    <a href={serverExportUrl(home.id, v.id)} download>
                      {t("homes.exportIfcx")}
                      <span class="visually-hidden"> ({formatTime(v.at, language)})</span>
                    </a>
                    {i > 0 && (
                      <button
                        type="button"
                        disabled={busy !== undefined || busyServer !== undefined}
                        onClick={() => {
                          void restoreFromServer(v);
                        }}
                      >
                        {busyServer === v.id ? t("homes.working") : t("homes.restore")}
                        <span class="visually-hidden"> ({formatTime(v.at, language)})</span>
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
        <p role="status">
          {failed && <span class="homes__error">{t("homes.restoreFailed")}</span>}
          {restored &&
            t("homes.restored", { name: home.name, time: formatTime(restored, language) })}
        </p>
        <p class="note">{t("homes.versionsHint")}</p>
      </details>
    </div>
  );
}

/** What a version's origin is called; an origin from another program shows as it is. */
function sourceLabel(origin: string, t: Translate): string {
  return origin in SOURCE_KEY ? t(SOURCE_KEY[origin as VersionSource]) : origin;
}

/** Puts a version back as the working state of a home. */
function writeSetup(homeId: string, content: HomeSnapshot): void {
  localStorage.setItem(setupKey(homeId), JSON.stringify(content));
  touch(homeId);
}
