import { moveSource, removeSource, saveSource, type SourceSetupView } from "@domusvox/hub";
import { useState } from "preact/hooks";
import type { MessageKey, Translate } from "../i18n/index.ts";

const PROBLEM_KEY: Record<"unauthorized" | "unreachable" | "error", MessageKey> = {
  unauthorized: "smart.problem.unauthorized",
  unreachable: "smart.problem.unreachable",
  error: "smart.problem.error",
};

/** Words that differ between systems: Homey has an API key, Home Assistant a token. */
interface SourceWords {
  readonly fields: Readonly<Record<string, MessageKey>>;
  readonly addressHint: MessageKey;
  readonly secretHint: MessageKey;
  readonly secretKeep: MessageKey;
  readonly unauthorized: MessageKey;
  readonly guide: string;
}

const HOMEY: SourceWords = {
  fields: { address: "smart.address", apiKey: "smart.apiKey" },
  addressHint: "smart.addressHint",
  secretHint: "smart.apiKeyHint",
  secretKeep: "smart.apiKeyKeep",
  unauthorized: "smart.problem.unauthorized",
  guide: "https://app.domusvox.de/help/guides/homey/",
};

const WORDS: Readonly<Record<string, SourceWords>> = {
  homey: HOMEY,
  homeassistant: {
    fields: { address: "smart.address", token: "smart.ha.token" },
    addressHint: "smart.ha.addressHint",
    secretHint: "smart.ha.tokenHint",
    secretKeep: "smart.ha.tokenKeep",
    unauthorized: "smart.ha.unauthorized",
    guide: "https://app.domusvox.de/help/guides/home-assistant/",
  },
};

/**
 * A system found in the home network and handed over by the Workbench (#366):
 * `?connect=homey&address=host:port` opens that system's form with the address in.
 */
export function connectRequest(search: string): { id: string; address: string } | undefined {
  const query = new URLSearchParams(search);
  const id = query.get("connect");
  const address = query.get("address");
  if (!id || !address || !/^[a-z-]+$/u.test(id) || !/^[\w.:[\]-]{1,100}$/u.test(address)) {
    return undefined;
  }
  return { id, address };
}

/**
 * The smart home systems of the open home (D53, #47): add Homey with its
 * address and API key, or Home Assistant with its address and a token; change
 * or remove them. Each home has its own; one set up for another home can be
 * taken over. Keys and tokens go to the server and never come back to a browser.
 */
export function SourcesPanel({
  setups,
  home,
  homeName,
  t,
  onChanged,
}: {
  readonly setups: readonly SourceSetupView[];
  /** The open home; none before the first home. */
  readonly home: string | undefined;
  /** The name of a home, by id, for "set up for …". */
  readonly homeName: (id: string) => string;
  readonly t: Translate;
  /** Called after a system was added, changed or removed. */
  readonly onChanged: () => void;
}) {
  const request = typeof location === "undefined" ? undefined : connectRequest(location.search);
  return (
    <section class="smart-home__systems" aria-labelledby="smart-systems">
      <h2 id="smart-systems">{t("smart.systems")}</h2>
      {setups.map((setup) => {
        const found = request?.id === setup.id && !setup.set ? request : undefined;
        return (
          <SourceCard
            key={setup.id}
            setup={setup}
            home={home}
            homeName={homeName}
            t={t}
            onChanged={onChanged}
            found={found?.address}
          />
        );
      })}
    </section>
  );
}

function SourceCard({
  setup,
  home,
  homeName,
  t,
  onChanged,
  found,
}: {
  readonly setup: SourceSetupView;
  readonly home: string | undefined;
  readonly homeName: (id: string) => string;
  readonly t: Translate;
  readonly onChanged: () => void;
  /** The address the Workbench found in the home network; the form opens with it (#366). */
  readonly found?: string | undefined;
}) {
  const [editing, setEditing] = useState(found !== undefined && !setup.locked);
  const [values, setValues] = useState<Record<string, string>>(
    found === undefined ? { ...setup.values } : { ...setup.values, address: found },
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const source = setup.name;
  const formId = `source-${setup.id}`;
  const words = WORDS[setup.id] ?? HOMEY;

  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const saved = await saveSource(setup.id, values, { base: ".", home });
      const status = saved.status;
      // A problem shows in the line above; the form stays open to try again.
      if (status?.connected) {
        setEditing(false);
        setValues({ ...saved.values });
      }
      onChanged();
    } catch {
      setMessage(t("smart.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await removeSource(setup.id, { base: ".", home });
      setValues({});
      setEditing(false);
      onChanged();
    } catch {
      setMessage(t("smart.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const takeOver = async (from: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await moveSource(setup.id, from, { base: ".", home });
      onChanged();
    } catch {
      setMessage(t("smart.saveFailed"));
    } finally {
      setBusy(false);
    }
  };
  // Set up for other homes only: it can be taken over into this one (#47).
  const elsewhere = !setup.set && home !== undefined ? (setup.elsewhere ?? []) : [];

  const statusText = !setup.set
    ? t("smart.notAdded", { source })
    : setup.status?.connected
      ? t("smart.isConnected", { source })
      : setup.status?.problem === "unauthorized"
        ? t(words.unauthorized, { source })
        : t(PROBLEM_KEY[setup.status?.problem ?? "unreachable"], { source });

  return (
    <div class="smart-home__system">
      <p>
        <strong>{source}</strong>
        {setup.values.address ? ` · ${setup.values.address}` : ""} · {statusText}
      </p>
      {setup.locked && <p class="note">{t("smart.locked")}</p>}
      {elsewhere.map((other) => (
        <div key={other} class="smart-home__actions">
          <p class="note">{t("smart.elsewhere", { source, name: homeName(other) })}</p>
          <button type="button" class="toggle" disabled={busy} onClick={() => void takeOver(other)}>
            {t("smart.takeOver", { name: homeName(other) })}
          </button>
        </div>
      ))}
      {!setup.locked && !editing && (
        <div class="smart-home__actions">
          <button
            type="button"
            class="toggle"
            onClick={() => {
              setEditing(true);
            }}
          >
            {setup.set ? t("smart.change") : t("smart.add", { source })}
          </button>
          {setup.set && (
            <button type="button" class="toggle" disabled={busy} onClick={() => void remove()}>
              {t("smart.remove")}
            </button>
          )}
        </div>
      )}
      {!setup.locked && editing && (
        <form id={formId} class="smart-home__form" onSubmit={(event) => void submit(event)}>
          {found !== undefined && <p class="note">{t("smart.foundHere", { source })}</p>}
          {setup.fields.map((field) => {
            const id = `${formId}-${field}`;
            const secret = field === "apiKey" || field === "token";
            const hint = field === "address" ? words.addressHint : undefined;
            return (
              <div key={field} class="smart-home__field">
                <label for={id}>{t(words.fields[field] ?? "smart.address")}</label>
                {secret ? (
                  <input
                    id={id}
                    type="password"
                    autoComplete="off"
                    required={!setup.set}
                    value={values[field] ?? ""}
                    aria-describedby={`${id}-hint`}
                    onInput={(event) => {
                      const value = event.currentTarget.value;
                      setValues((v) => ({ ...v, [field]: value }));
                    }}
                  />
                ) : (
                  <input
                    id={id}
                    type="text"
                    autoComplete="off"
                    spellcheck={false}
                    required
                    value={values[field] ?? ""}
                    aria-describedby={hint ? `${id}-hint` : undefined}
                    onInput={(event) => {
                      const value = event.currentTarget.value;
                      setValues((v) => ({ ...v, [field]: value }));
                    }}
                  />
                )}
                {hint && (
                  <p id={`${id}-hint`} class="note">
                    {t(hint)}
                  </p>
                )}
                {secret && (
                  <p id={`${id}-hint`} class="note">
                    {setup.set ? t(words.secretKeep) : t(words.secretHint)}{" "}
                    <a href={words.guide}>{t("smart.guide", { source })}</a>
                  </p>
                )}
              </div>
            );
          })}
          <div class="smart-home__actions">
            <button type="submit" class="toggle" disabled={busy}>
              {busy ? t("smart.connecting") : t("smart.connect")}
            </button>
            <button
              type="button"
              class="toggle"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setMessage(null);
                setValues({ ...setup.values });
              }}
            >
              {t("smart.cancel")}
            </button>
          </div>
          <p class="note">{t("smart.keyStays")}</p>
        </form>
      )}
      {setup.set && setup.kept === "memory" && !setup.locked && (
        <p class="note">{t("smart.keptMemory")}</p>
      )}
      <p role="status" class={message ? "note" : "visually-hidden"}>
        {message}
      </p>
    </div>
  );
}
