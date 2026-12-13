import {
  applySuggestion,
  assistantChecks,
  boundingRect,
  localize,
  moduleLabel,
  newFindings,
  roomOutline,
  suggestionChanges,
  type House,
  type Point,
  type AssistantFinding,
  type SuggestionChanges,
} from "@domusvox/core";
import {
  createAiKey,
  listAiConnections,
  listAiKeys,
  mcpClientConfig,
  removeAiConnection,
  removeAiKey,
  type AiHidden,
  type AiKeyInfo,
  type AiLogEntry,
  type AiRight,
  type OAuthConnection,
} from "@domusvox/hub";
import { useEffect, useMemo, useState } from "preact/hooks";
import { useMe } from "../access.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { pieceName, useElementNames } from "../components/element-names.ts";
import { currentHome, setPageTitle } from "../homes/store.ts";
import {
  dropSuggestion,
  serverHouse,
  serverSuggestions,
  type ServerSuggestion,
} from "../homes/server-versions.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";
import { createTranslator, type Language, type MessageKey, type Translate } from "../i18n/index.ts";

const RIGHT_KEY: Record<AiRight, MessageKey> = {
  read: "ai.right.read",
  suggest: "ai.right.suggest",
};
const RIGHT_HINT: Record<AiRight, MessageKey> = {
  read: "ai.right.readHint",
  suggest: "ai.right.suggestHint",
};
const HIDE_KEY: Record<AiHidden, MessageKey> = {
  devices: "ai.hide.devices",
  state: "ai.hide.state",
};
/** How long a new key works: never, a month, three months, a year. */
const EXPIRY_DAYS = [0, 30, 90, 365] as const;
/** Log entries shown. */
const LOG_SHOWN = 20;

function when(iso: string | undefined, language: Language, t: Translate): string {
  if (!iso) return t("ai.never");
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(iso),
  );
}

/**
 * AI assistants in the Workbench (#497, D68): the suggestions an AI made for
 * the open home, to look at and accept or discard; the keys AIs use for the
 * MCP server; and what they did lately.
 */
export function Ai({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const me = useMe();
  const [keys, setKeys] = useState<readonly AiKeyInfo[] | undefined>();
  const [log, setLog] = useState<readonly AiLogEntry[]>([]);
  const [connections, setConnections] = useState<readonly OAuthConnection[]>([]);
  const [round, setRound] = useState(0);
  const reload = () => {
    setRound((n) => n + 1);
  };

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.ai"), currentHome()?.name ?? null);
  }, [language, t]);

  useEffect(() => {
    if (!me?.server) return;
    let gone = false;
    listAiKeys({ base: "." })
      .then((found) => {
        if (gone) return;
        setKeys(found.keys);
        setLog(found.log);
      })
      .catch(() => {
        if (!gone) setKeys([]);
      });
    listAiConnections({ base: "." })
      .then((found) => {
        if (!gone) setConnections(found);
      })
      .catch(() => {
        if (!gone) setConnections([]);
      });
    return () => {
      gone = true;
    };
  }, [me, round]);

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="ai" t={t}>
        <div class="ai">
          <h1>{t("ai.title")}</h1>
          <p>{t("ai.intro")}</p>
          {me && !me.server && <p class="note">{t("ai.noServer")}</p>}
          {me?.server && <Suggestions t={t} language={language} round={round} />}
          {me?.server && (
            <Connections connections={connections} t={t} language={language} onChanged={reload} />
          )}
          {me?.server && keys && <Keys keys={keys} t={t} language={language} onChanged={reload} />}
          {me?.server && log.length > 0 && (
            <section class="ai__section" aria-labelledby="ai-log">
              <h2 id="ai-log">{t("ai.logTitle")}</h2>
              <ol class="ai__log">
                {log.slice(0, LOG_SHOWN).map((entry, i) => (
                  <li key={`${entry.at}-${String(i)}`}>
                    <span class="ai__log-time">{when(entry.at, language, t)}</span> {entry.key} ·{" "}
                    <code>{entry.tool}</code>
                    {entry.summary && <> · {entry.summary}</>}
                    {!entry.ok && <span class="tag">{t("ai.logAsked")}</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </Workspace>
    </>
  );
}

interface Loaded {
  readonly suggestion: ServerSuggestion;
  readonly before: House;
  readonly after: House;
  readonly changes: SuggestionChanges;
  /** The findings of the checks the suggestion brings in. */
  readonly findings: readonly AssistantFinding[];
}

/** The open suggestions of the open home, each with a sketch and accept or discard. */
function Suggestions({
  t,
  language,
  round,
}: {
  readonly t: Translate;
  readonly language: Language;
  readonly round: number;
}) {
  const home = currentHome();
  const [loaded, setLoaded] = useState<readonly Loaded[] | undefined>();
  const [busy, setBusy] = useState<string | undefined>();
  const [message, setMessage] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const names = useElementNames();
  const piece = (element: string | undefined, category: string) =>
    pieceName(names, language, element, category);

  useEffect(() => {
    if (!home) {
      setLoaded([]);
      return;
    }
    const live = { gone: false };
    void (async () => {
      const open = await serverSuggestions(home.id);
      const all = await Promise.all(
        open.map(async (suggestion): Promise<Loaded | undefined> => {
          try {
            const [before, after] = await Promise.all([
              serverHouse(home.id, suggestion.from),
              serverHouse(home.id, suggestion.head),
            ]);
            return {
              suggestion,
              before,
              after,
              changes: suggestionChanges(before, after),
              findings: newFindings(assistantChecks(before), assistantChecks(after)),
            };
          } catch {
            return undefined;
          }
        }),
      );
      if (!live.gone) setLoaded(all.filter((s): s is Loaded => s !== undefined));
    })();
    return () => {
      live.gone = true;
    };
  }, [home?.id, round, again]);

  if (!home) return null;

  const accept = async (item: Loaded) => {
    setBusy(item.suggestion.name);
    setMessage(null);
    try {
      const own = loadOwnHouse();
      if (own.kind !== "mine") {
        setMessage(t("ai.acceptNoHouse"));
        return;
      }
      saveSetup({ ...loadSetup(), house: applySuggestion(own.house, item.changes) }, "ai");
      await dropSuggestion(home.id, item.suggestion.name);
      setMessage(t("ai.accepted"));
      setAgain((n) => n + 1);
    } catch {
      setMessage(t("ai.failed"));
    } finally {
      setBusy(undefined);
    }
  };
  const discard = async (item: Loaded) => {
    setBusy(item.suggestion.name);
    setMessage(null);
    try {
      await dropSuggestion(home.id, item.suggestion.name);
      setMessage(t("ai.discarded"));
      setAgain((n) => n + 1);
    } catch {
      setMessage(t("ai.failed"));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <section class="ai__section" aria-labelledby="ai-suggestions">
      <h2 id="ai-suggestions">{t("ai.suggestionsTitle", { name: home.name })}</h2>
      {loaded === undefined && <p>{t("ai.loading")}</p>}
      {loaded?.length === 0 && <p class="note">{t("ai.suggestionsNone")}</p>}
      {loaded?.map((item) => {
        const number = item.suggestion.name.replace(/^\D+/u, "");
        const by = item.suggestion.origin?.replace(/^ai:\s*/u, "");
        return (
          <article class="ai__suggestion" key={item.suggestion.name}>
            <h3>
              {t("ai.suggestion", { number })}
              {by && <> · {by}</>}
              {item.suggestion.at && (
                <span class="ai__log-time"> · {when(item.suggestion.at, language, t)}</span>
              )}
            </h3>
            <ul class="ai__changes">
              {item.changes.added.map((f) => (
                <li key={`a-${f.id}`}>
                  {t("ai.added", {
                    what: piece(f.element, f.category),
                    room: roomName(item.after, f.roomId, language),
                  })}
                </li>
              ))}
              {item.changes.changed.map((f) => (
                <li key={`c-${f.id}`}>
                  {t("ai.changed", {
                    what: piece(f.element, f.category),
                    room: roomName(item.after, f.roomId, language),
                  })}
                </li>
              ))}
              {item.changes.removed.map((id) => {
                const f = item.before.apartment.furniture?.find((x) => x.id === id);
                return (
                  <li key={`r-${id}`}>
                    {t("ai.removed", {
                      what: f ? piece(f.element, f.category) : id,
                      room: f ? roomName(item.before, f.roomId, language) : "",
                    })}
                  </li>
                );
              })}
              <ElectricalChanges item={item} t={t} language={language} />
            </ul>
            {item.findings.length > 0 && <BroughtIn findings={item.findings} t={t} />}
            {affectedRooms(item).length > 0 && (
              <>
                <div class="ai__sketches">
                  {affectedRooms(item).map((roomId) => (
                    <RoomSketch
                      key={roomId}
                      item={item}
                      roomId={roomId}
                      t={t}
                      language={language}
                    />
                  ))}
                </div>
                <p class="ai__legend">
                  <span class="ai__swatch ai__swatch--new" aria-hidden="true" /> {t("ai.legendNew")}
                  {(item.changes.removed.length > 0 || item.changes.changed.length > 0) && (
                    <>
                      {" "}
                      <span class="ai__swatch ai__swatch--gone" aria-hidden="true" />{" "}
                      {t("ai.legendGone")}
                    </>
                  )}
                </p>
              </>
            )}
            <div class="ai__buttons">
              <button
                type="button"
                class="primary"
                disabled={busy !== undefined}
                onClick={() => {
                  void accept(item);
                }}
              >
                {t("ai.accept")}
                <span class="visually-hidden"> ({t("ai.suggestion", { number })})</span>
              </button>
              <button
                type="button"
                disabled={busy !== undefined}
                onClick={() => {
                  void discard(item);
                }}
              >
                {t("ai.discard")}
                <span class="visually-hidden"> ({t("ai.suggestion", { number })})</span>
              </button>
            </div>
          </article>
        );
      })}
      <p role="status" class={message ? "result result--info" : "visually-hidden"}>
        {message}
      </p>
    </section>
  );
}

/** The fuse box parts and circuits a suggestion adds, changes or removes, as list items. */
function ElectricalChanges({
  item,
  t,
  language,
}: {
  readonly item: Loaded;
  readonly t: Translate;
  readonly language: Language;
}) {
  const e = item.changes.electrical;
  if (!e) return null;
  const was = (id: string) => item.before.electrical?.modules.find((m) => m.id === id);
  const label = (house: House, id: string | undefined) => {
    const m = house.electrical?.modules.find((x) => x.id === id);
    return m ? moduleLabel(house, m) || t(`fuse.kind.${m.kind}` as MessageKey) : "";
  };
  const oldCircuit = (id: string) => item.before.electrical?.circuits.find((c) => c.id === id);
  return (
    <>
      {e.modules.put.map((m) => (
        <li key={`m-${m.id}`}>
          {t(was(m.id) ? "ai.partChanged" : "ai.partAdded", {
            what: t(`fuse.kind.${m.kind}` as MessageKey),
            label: moduleLabel(item.after, m),
            rating:
              m.ratedCurrent !== undefined
                ? `${m.characteristic ?? ""}${String(m.ratedCurrent)} A`
                : "",
          })}
        </li>
      ))}
      {e.modules.removed.map((id) => (
        <li key={`mr-${id}`}>{t("ai.partRemoved", { label: label(item.before, id) || id })}</li>
      ))}
      {e.circuits.put.map((c) => (
        <li key={`ci-${c.id}`}>
          {t(oldCircuit(c.id) ? "ai.circuitChanged" : "ai.circuitAdded", {
            name: localize(c.name, language),
            breaker: label(item.after, c.protectedBy) || "–",
            count: c.feeds.length,
          })}
        </li>
      ))}
      {e.circuits.removed.map((id) => {
        const c = oldCircuit(id);
        return (
          <li key={`cr-${id}`}>
            {t("ai.circuitRemoved", { name: c ? localize(c.name, language) : id })}
          </li>
        );
      })}
    </>
  );
}

/** What the checks find new in a suggestion, before a person accepts it. */
function BroughtIn({
  findings,
  t,
}: {
  readonly findings: readonly AssistantFinding[];
  readonly t: Translate;
}) {
  const electrical = findings.filter((f) => f.topic === "electrical");
  const plan = findings.filter((f) => f.topic === "plan");
  return (
    <div class="result result--warn ai__findings">
      <p>{t("ai.findingsNew", { count: findings.length })}</p>
      <ul>
        {electrical.map((f) => (
          <li key={f.key}>
            {t(`checks.${f.rule}.title` as MessageKey)}
            {typeof f.values.circuit === "string" && <> ({f.values.circuit})</>}
          </li>
        ))}
        {plan.length > 0 && (
          <li>
            <a href="./plan-editor.html">{t("ai.findingsPlan", { count: plan.length })}</a>
          </li>
        )}
      </ul>
    </div>
  );
}

function roomName(house: House, roomId: string, language: Language): string {
  const room = house.apartment.rooms.find((r) => r.id === roomId);
  return room ? localize(room.name, language) : roomId;
}

function affectedRooms(item: Loaded): string[] {
  const before = item.before.apartment.furniture ?? [];
  return [
    ...new Set([
      ...item.changes.added.map((f) => f.roomId),
      ...item.changes.changed.map((f) => f.roomId),
      ...item.changes.removed.flatMap((id) =>
        before.filter((f) => f.id === id).map((f) => f.roomId),
      ),
    ]),
  ];
}

/** Room sketch size in CSS pixels; the room is scaled to fit. */
const SKETCH = 220;
const PAD = 10;

/**
 * One room from above: its outline, doors and windows, the furniture as it
 * stays, what the suggestion adds or moves in the accent colour, and what it
 * takes out dashed. Enough to see before and after in one picture.
 */
function RoomSketch({
  item,
  roomId,
  t,
  language,
}: {
  readonly item: Loaded;
  readonly roomId: string;
  readonly t: Translate;
  readonly language: Language;
}) {
  const room = item.after.apartment.rooms.find((r) => r.id === roomId);
  if (!room) return null;
  const outline = roomOutline(room);
  const box = boundingRect(outline);
  const scale = (SKETCH - 2 * PAD) / Math.max(box.width, box.depth, 0.5);
  const width = box.width * scale + 2 * PAD;
  const height = box.depth * scale + 2 * PAD;
  const at = (p: Point) =>
    `${String((p.x - box.x) * scale + PAD)},${String((p.y - box.y) * scale + PAD)}`;
  const poly = (points: readonly Point[]) => points.map(at).join(" ");
  const fresh = new Set([...item.changes.added, ...item.changes.changed].map((f) => f.id));
  const gone = new Set([...item.changes.removed, ...item.changes.changed.map((f) => f.id)]);
  const stays = (item.after.apartment.furniture ?? []).filter(
    (f) => f.roomId === roomId && !fresh.has(f.id),
  );
  const added = (item.after.apartment.furniture ?? []).filter(
    (f) => f.roomId === roomId && fresh.has(f.id),
  );
  const removed = (item.before.apartment.furniture ?? []).filter(
    (f) => f.roomId === roomId && gone.has(f.id),
  );
  const openings = (item.after.apartment.openings ?? []).filter((o) => o.roomIds.includes(roomId));
  const name = localize(room.name, language);
  return (
    <figure class="ai__sketch">
      <svg
        viewBox={`0 0 ${String(width)} ${String(height)}`}
        width={width}
        height={height}
        role="img"
        aria-label={t("ai.sketchLabel", { room: name })}
      >
        <polygon points={poly(outline)} class="ai__room" />
        {openings.map((o) => (
          <polyline
            key={o.id}
            points={poly([o.start, o.end])}
            class={o.kind === "window" ? "ai__window" : "ai__door"}
          />
        ))}
        {stays.map((f) => (
          <polygon key={f.id} points={poly(f.footprint)} class="ai__piece" />
        ))}
        {removed.map((f) => (
          <polygon
            key={`gone-${f.id}`}
            points={poly(f.footprint)}
            class="ai__piece ai__piece--gone"
          />
        ))}
        {added.map((f) => (
          <polygon
            key={`new-${f.id}`}
            points={poly(f.footprint)}
            class="ai__piece ai__piece--new"
          />
        ))}
      </svg>
      <figcaption>{name}</figcaption>
    </figure>
  );
}

/** Apps persons connected with their own account (OAuth), e.g. Claude as a connector. */
function Connections({
  connections,
  t,
  language,
  onChanged,
}: {
  readonly connections: readonly OAuthConnection[];
  readonly t: Translate;
  readonly language: Language;
  readonly onChanged: () => void;
}) {
  const [removing, setRemoving] = useState<string | undefined>();
  const [message, setMessage] = useState<string | null>(null);
  const sort = useTableSort<OAuthConnection>({
    app: (c) => c.app,
    person: (c) => c.personName,
    right: (c) => t(RIGHT_KEY[c.right]),
    lastUsed: (c) => c.lastUsed,
  });
  return (
    <section class="ai__section" aria-labelledby="ai-connections">
      <h2 id="ai-connections">{t("ai.connectionsTitle")}</h2>
      <p>{t("ai.connectionsIntro", { url: `${window.location.origin}/mcp` })}</p>
      {connections.length === 0 && <p class="note">{t("ai.connectionsNone")}</p>}
      {connections.length > 0 && (
        <div class="homes__table-wrap">
          <table class="homes__table">
            <thead>
              <tr>
                <SortHeader sort={sort} column="app" t={t}>
                  {t("ai.app")}
                </SortHeader>
                <SortHeader sort={sort} column="person" t={t}>
                  {t("ai.person")}
                </SortHeader>
                <SortHeader sort={sort} column="right" t={t}>
                  {t("ai.right")}
                </SortHeader>
                <SortHeader sort={sort} column="lastUsed" t={t}>
                  {t("ai.lastUsed")}
                </SortHeader>
                <th scope="col">
                  <span class="visually-hidden">{t("ai.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sort.apply(connections).map((c) => (
                <tr key={c.id}>
                  <th scope="row">
                    {c.app} <span class="tag">{c.host}</span>
                  </th>
                  <td>{c.personName}</td>
                  <td>{t(RIGHT_KEY[c.right])}</td>
                  <td>{when(c.lastUsed, language, t)}</td>
                  <td class="homes__actions-cell">
                    {removing === c.id ? (
                      <>
                        <span>{t("ai.disconnectAsk", { name: c.app })}</span>
                        <button
                          type="button"
                          class="primary"
                          onClick={() => {
                            setRemoving(undefined);
                            removeAiConnection(c.id, { base: "." })
                              .then(() => {
                                setMessage(t("ai.disconnected", { name: c.app }));
                                onChanged();
                              })
                              .catch(() => {
                                setMessage(t("ai.failed"));
                              });
                          }}
                        >
                          {t("ai.disconnect")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRemoving(undefined);
                          }}
                        >
                          {t("ai.keep")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setRemoving(c.id);
                        }}
                      >
                        {t("ai.disconnect")}
                        <span class="visually-hidden"> ({c.app})</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p role="status" class={message ? "result result--info" : "visually-hidden"}>
        {message}
      </p>
    </section>
  );
}

/** The keys AIs use, a form for a new one, and the new key once. */
function Keys({
  keys,
  t,
  language,
  onChanged,
}: {
  readonly keys: readonly AiKeyInfo[];
  readonly t: Translate;
  readonly language: Language;
  readonly onChanged: () => void;
}) {
  const [removing, setRemoving] = useState<string | undefined>();
  const [message, setMessage] = useState<string | null>(null);
  const sort = useTableSort<AiKeyInfo>({
    name: (k) => k.name,
    right: (k) => t(RIGHT_KEY[k.right]),
    lastUsed: (k) => k.lastUsed,
    expires: (k) => k.expires,
  });
  const [created, setCreated] = useState<{ key: string; name: string } | undefined>();
  return (
    <section class="ai__section" aria-labelledby="ai-keys">
      <h2 id="ai-keys">{t("ai.keysTitle")}</h2>
      {keys.length === 0 && <p class="note">{t("ai.keysNone")}</p>}
      {keys.length > 0 && (
        <div class="homes__table-wrap">
          <table class="homes__table">
            <thead>
              <tr>
                <SortHeader sort={sort} column="name" t={t}>
                  {t("ai.name")}
                </SortHeader>
                <SortHeader sort={sort} column="right" t={t}>
                  {t("ai.right")}
                </SortHeader>
                <SortHeader sort={sort} column="lastUsed" t={t}>
                  {t("ai.lastUsed")}
                </SortHeader>
                <SortHeader sort={sort} column="expires" t={t}>
                  {t("ai.expires")}
                </SortHeader>
                <th scope="col">
                  <span class="visually-hidden">{t("ai.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sort.apply(keys).map((key) => (
                <tr key={key.id}>
                  <th scope="row">{key.name}</th>
                  <td>
                    {t(RIGHT_KEY[key.right])}
                    {key.hide.map((h) => (
                      <span class="tag" key={h}>
                        {t(HIDE_KEY[h])}
                      </span>
                    ))}
                    {(key.share ?? []).includes("electrical") && (
                      <span class="tag">{t("ai.shared.electrical")}</span>
                    )}
                  </td>
                  <td>{when(key.lastUsed, language, t)}</td>
                  <td>{key.expires ? when(key.expires, language, t) : t("ai.noExpiry")}</td>
                  <td class="homes__actions-cell">
                    {removing === key.id ? (
                      <>
                        <span>{t("ai.removeAsk", { name: key.name })}</span>
                        <button
                          type="button"
                          class="primary"
                          onClick={() => {
                            setRemoving(undefined);
                            removeAiKey(key.id, { base: "." })
                              .then(() => {
                                setMessage(t("ai.removedKey", { name: key.name }));
                                onChanged();
                              })
                              .catch(() => {
                                setMessage(t("ai.failed"));
                              });
                          }}
                        >
                          {t("ai.removeYes")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRemoving(undefined);
                          }}
                        >
                          {t("ai.keep")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setRemoving(key.id);
                        }}
                      >
                        {t("ai.remove")}
                        <span class="visually-hidden"> ({key.name})</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p role="status" class={message ? "result result--info" : "visually-hidden"}>
        {message}
      </p>
      {created ? (
        <NewKey
          created={created}
          t={t}
          onDone={() => {
            setCreated(undefined);
          }}
        />
      ) : (
        <AddKey
          t={t}
          onCreated={(key, name) => {
            setCreated({ key, name });
            onChanged();
          }}
        />
      )}
    </section>
  );
}

function AddKey({
  t,
  onCreated,
}: {
  readonly t: Translate;
  readonly onCreated: (key: string, name: string) => void;
}) {
  const [name, setName] = useState("");
  const [right, setRight] = useState<AiRight>("suggest");
  const [days, setDays] = useState<number>(0);
  const [hide, setHide] = useState<readonly AiHidden[]>([]);
  const [electrical, setElectrical] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <form
      class="ai__add tablets__form"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setFailed(false);
        createAiKey(
          { name, right, hide, share: electrical ? ["electrical"] : [], ...(days > 0 && { days }) },
          { base: "." },
        )
          .then(({ key, info }) => {
            setName("");
            onCreated(key, info.name);
          })
          .catch(() => {
            setFailed(true);
          })
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      <h3>{t("ai.addTitle")}</h3>
      <p>{t("ai.privacy")}</p>
      <label>
        {t("ai.name")}
        <input
          value={name}
          maxLength={60}
          required
          placeholder={t("ai.namePlaceholder")}
          onInput={(e) => {
            setName(e.currentTarget.value);
          }}
        />
      </label>
      <fieldset class="tablets__roles">
        <legend>{t("ai.right")}</legend>
        {(["read", "suggest"] as const).map((r) => (
          <label class="tablets__role" key={r}>
            <input
              type="radio"
              name="ai-right"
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
      <fieldset class="tablets__roles">
        <legend>{t("ai.hideTitle")}</legend>
        {(["devices", "state"] as const).map((h) => (
          <label class="tablets__role" key={h}>
            <input
              type="checkbox"
              checked={hide.includes(h)}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                setHide((list) => (on ? [...list, h] : list.filter((x) => x !== h)));
              }}
            />
            <span>{t(HIDE_KEY[h])}</span>
          </label>
        ))}
      </fieldset>
      <fieldset class="tablets__roles">
        <legend>{t("ai.shareTitle")}</legend>
        <label class="tablets__role">
          <input
            type="checkbox"
            checked={electrical}
            aria-describedby="ai-share-electrical-hint"
            onChange={(e) => {
              setElectrical(e.currentTarget.checked);
            }}
          />
          <span>{t("ai.share.electrical")}</span>
        </label>
        <p class="form-hint" id="ai-share-electrical-hint">
          {t("ai.share.electricalHint")}
        </p>
      </fieldset>
      <label>
        {t("ai.expiry")}
        <select
          value={String(days)}
          onChange={(e) => {
            setDays(Number(e.currentTarget.value));
          }}
        >
          {EXPIRY_DAYS.map((d) => (
            <option key={d} value={String(d)}>
              {d === 0 ? t("ai.noExpiry") : t("ai.days", { count: d })}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" class="primary" disabled={busy || !name.trim()}>
        {t("ai.create")}
      </button>
      {failed && <p class="result result--bad">{t("ai.failed")}</p>}
    </form>
  );
}

/** The new key, shown once, with what an MCP client needs. */
function NewKey({
  created,
  t,
  onDone,
}: {
  readonly created: { readonly key: string; readonly name: string };
  readonly t: Translate;
  readonly onDone: () => void;
}) {
  const server = new URL(".", window.location.href).href;
  const config = mcpClientConfig(server, created.key);
  const [copied, setCopied] = useState(false);
  return (
    <div class="ai__new" role="region" aria-labelledby="ai-new">
      <h3 id="ai-new">{t("ai.newTitle", { name: created.name })}</h3>
      <p>{t("ai.newOnce")}</p>
      <label class="ai__config">
        {t("ai.configLabel")}
        <textarea readOnly rows={9} value={config} spellcheck={false} />
      </label>
      <p class="note">{t("ai.configHint", { url: new URL("mcp", server).href })}</p>
      <div class="ai__buttons">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(config).then(() => {
              setCopied(true);
            });
          }}
        >
          {copied ? t("ai.copied") : t("ai.copy")}
        </button>
        <button type="button" class="primary" onClick={onDone}>
          {t("ai.done")}
        </button>
      </div>
    </div>
  );
}
