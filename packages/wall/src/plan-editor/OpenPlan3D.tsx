import { localize, type House, type LocalizedName } from "@domusvox/core";
import {
  applyOpenPlan,
  houseToOpenPlan,
  OPENPLAN3D_APP,
  openPlanFileName,
  openPlanLink,
  OpenPlanLinkError,
  readOpenPlanFile,
  sortedJson,
  trimChar,
} from "@domusvox/openplan3d";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";

const ADDRESS_KEY = "domusvox.openplan3d.origin";
/** openPlan3D's own project, kept so furniture and materials are there again next time (#195). */
const PROJECT_KEY = "domusvox.openplan3d.project";
/** Where the container serves openPlan3D (bin/domusvox.js --openplan3d). */
const EMBED_PATH = "/plan/editor?embed=1";

/** A short fingerprint of the plan DomusVox would hand over: has the house changed since? */
function fingerprint(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = (hash * 33) ^ text.charCodeAt(i);
  return `${String(text.length)}:${(hash >>> 0).toString(36)}`;
}

interface KeptProject {
  readonly plan: string;
  readonly project: unknown;
}

function loadKept(): KeptProject | undefined {
  try {
    const text = localStorage.getItem(PROJECT_KEY);
    return text ? (JSON.parse(text) as KeptProject) : undefined;
  } catch {
    return undefined;
  }
}

function keep(kept: KeptProject): void {
  try {
    localStorage.setItem(PROJECT_KEY, JSON.stringify(kept));
  } catch {
    // Storage full or blocked: next time openPlan3D starts from the plan alone.
  }
}

interface EditorMessage {
  type: "openplan3d";
  version: number;
  kind: "ready" | "changed" | "done";
  project?: unknown;
}

function editorMessage(data: unknown): EditorMessage | undefined {
  const m = data as Partial<EditorMessage> | null;
  return m?.type === "openplan3d" && m.version === 1 ? (m as EditorMessage) : undefined;
}

/** Is openPlan3D shipped next to this page? Only then can it open inside DomusVox. */
function useEmbedAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(new URL(EMBED_PATH, window.location.origin), { method: "HEAD" }).then(
      (answer) => {
        // openPlan3D's own pages say so; a page that only falls back to index.html does not.
        if (live) setAvailable(answer.ok && answer.headers.get("x-sveltekit-page") === "true");
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return available;
}

/**
 * openPlan3D inside DomusVox: it gets the plan as a message, and what is drawn
 * there comes back the same way. Nothing is downloaded or uploaded, and nothing
 * leaves this server.
 */
function EmbeddedOpenPlan({
  house,
  language,
  t,
  newName,
  onLoad,
  onClose,
}: {
  house: House;
  language: Language;
  t: Translate;
  newName: (n: number) => LocalizedName;
  onLoad: (house: House, said: string) => void;
  onClose: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  // The house as it was handed over; later messages are applied to it.
  const start = useRef(house);

  useEffect(() => {
    const plan = houseToOpenPlan(start.current, { language });
    const planText = sortedJson(plan);
    const kept = loadKept();
    const finish = (project: unknown) => {
      const result = applyOpenPlan(start.current, project, { newName, language });
      keep({ plan: fingerprint(sortedJson(houseToOpenPlan(result.house, { language }))), project });
      onLoad(
        result.house,
        t("edit.saidOpenPlanBack", {
          walls: result.walls,
          openings: result.openings,
          rooms: result.rooms,
          furniture: result.furniture,
        }),
      );
    };
    const onMessage = (event: MessageEvent) => {
      const target = frame.current?.contentWindow;
      if (!target || event.origin !== window.location.origin || event.source !== target) return;
      const message = editorMessage(event.data);
      if (!message) return;
      if (message.kind === "ready") {
        const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        target.postMessage(
          {
            type: "openplan3d",
            version: 1,
            kind: "load",
            // openPlan3D's own project while the house is as it was then: furniture and materials stay.
            ...(kept?.plan === fingerprint(planText)
              ? { project: kept.project }
              : { roomPlan: plan }),
            name: localize(house.building.name, language),
            language,
            theme: dark ? "dark" : "light",
          },
          window.location.origin,
        );
      } else if (message.kind === "changed") {
        // Kept as it is drawn: left without "Done", openPlan3D starts here again next time.
        keep({ plan: fingerprint(planText), project: message.project });
      } else {
        try {
          finish(message.project);
        } catch {
          // A plan that cannot be read stays in openPlan3D; nothing in the house changes.
        }
        onClose();
      }
    };
    window.addEventListener("message", onMessage);
    frame.current?.focus();
    return () => {
      window.removeEventListener("message", onMessage);
    };
    // Runs once per opening: the house handed over is the one at that moment.
  }, []);

  return (
    <div class="openplan" role="dialog" aria-modal="true" aria-label={t("edit.openPlanTitle")}>
      <iframe
        ref={frame}
        class="openplan__frame"
        src={EMBED_PATH}
        title={t("edit.openPlanTitle")}
      />
    </div>
  );
}

function loadAddress(): string {
  try {
    return localStorage.getItem(ADDRESS_KEY) ?? OPENPLAN3D_APP;
  } catch {
    return OPENPLAN3D_APP;
  }
}

/** An address openPlan3D can run at: http or https, nothing else. */
function validAddress(text: string): string | undefined {
  try {
    const url = new URL(text.trim());
    return url.protocol === "https:" || url.protocol === "http:"
      ? `${url.origin}${trimChar(url.pathname, "/", false)}`
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Hands the plan to openPlan3D (#187) and takes plans saved there back. The
 * plan travels in the link after the #, which the browser never sends to a
 * server; openPlan3D keeps it in the browser too. openPlan3D adds furniture,
 * 3D, materials, DXF and PDF.
 */
export function OpenPlan3D({
  house,
  language,
  t,
  newName,
  onLoad,
  onSay,
}: {
  house: House;
  language: Language;
  t: Translate;
  newName: (n: number) => LocalizedName;
  onLoad: (house: House, said: string) => void;
  onSay: (said: string) => void;
}) {
  const [problem, setProblem] = useState("");
  const embedAvailable = useEmbedAvailable();
  const [embedded, setEmbedded] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const [address, setAddress] = useState(loadAddress);
  const [draft, setDraft] = useState(address);
  const draftOk = validAddress(draft) !== undefined;

  const open = () => {
    // Opened at once, so the browser does not take it for a pop-up; filled when the link is made.
    const tab = window.open("about:blank", "_blank");
    const plan = houseToOpenPlan(house, { language });
    openPlanLink(plan, address).then(
      (link) => {
        if (tab) {
          tab.opener = null;
          tab.location.href = link;
        } else window.location.href = link;
        onSay(t("edit.saidOpenPlan"));
      },
      (error: unknown) => {
        tab?.close();
        // Too big for a link, or no compression here: as a file to open there.
        const name = openPlanFileName(localize(house.building.name, language));
        const url = URL.createObjectURL(new Blob([sortedJson(plan)], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 1000);
        onSay(
          t(
            error instanceof OpenPlanLinkError && error.reason === "too-large"
              ? "edit.saidOpenPlanFileBig"
              : "edit.saidOpenPlanFile",
            { name },
          ),
        );
      },
    );
  };

  return (
    <section class="editor__file" aria-labelledby="editor-openplan">
      <h2 id="editor-openplan">{t("edit.openPlanTitle")}</h2>
      <p class="editor__keys">{t("edit.openPlanNote")}</p>
      {embedAvailable && <p class="editor__keys">{t("edit.openPlanHere")}</p>}
      <div class="toolbar">
        {embedAvailable && (
          <button
            type="button"
            class="primary"
            ref={opener}
            onClick={() => {
              setEmbedded(true);
            }}
          >
            {t("edit.openPlanEdit")}
          </button>
        )}
        <button type="button" onClick={open}>
          {t(embedAvailable ? "edit.openPlanOpenTab" : "edit.openPlanOpen")}
        </button>
        <label class="editor__load">
          {t("edit.openPlanBack")}
          <input
            type="file"
            accept=".json,.zip,application/json,application/zip"
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              input.value = "";
              if (!file) return;
              void file
                .arrayBuffer()
                .then((buffer) => readOpenPlanFile(new Uint8Array(buffer)))
                .then((plan) => {
                  const result = applyOpenPlan(house, plan, { newName, language });
                  setProblem("");
                  onLoad(
                    result.house,
                    t("edit.saidOpenPlanBack", {
                      walls: result.walls,
                      openings: result.openings,
                      rooms: result.rooms,
                      furniture: result.furniture,
                    }),
                  );
                })
                .catch(() => {
                  setProblem(t("edit.openPlanProblem"));
                  onSay(t("edit.openPlanProblem"));
                });
            }}
          />
        </label>
      </div>
      <details class="editor__numbers">
        <summary>{t("edit.openPlanWhere")}</summary>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const valid = validAddress(draft);
            if (!valid) return;
            setAddress(valid);
            setDraft(valid);
            try {
              localStorage.setItem(ADDRESS_KEY, valid);
            } catch {
              // Storage blocked: the address lasts for this visit.
            }
            onSay(t("edit.saidOpenPlanWhere", { address: valid }));
          }}
        >
          <label>
            {t("edit.openPlanAddress")}
            <input
              type="url"
              value={draft}
              aria-invalid={!draftOk}
              onInput={(event) => {
                setDraft(event.currentTarget.value);
              }}
            />
          </label>
          <button type="submit" disabled={!draftOk}>
            {t("edit.apply")}
          </button>
        </form>
      </details>
      {embedded && (
        <EmbeddedOpenPlan
          house={house}
          language={language}
          t={t}
          newName={newName}
          onLoad={onLoad}
          onClose={() => {
            setEmbedded(false);
            opener.current?.focus();
          }}
        />
      )}
      {problem && (
        <p class="editor__problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
