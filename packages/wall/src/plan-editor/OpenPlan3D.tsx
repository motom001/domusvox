import { localize, type House, type LocalizedName } from "@domusvox/core";
import {
  applyOpenPlan,
  houseToOpenPlan,
  parcelRings,
  OPENPLAN3D_APP,
  openPlanFileName,
  openPlanLink,
  OpenPlanLinkError,
  readOpenPlan,
  readOpenPlanFile,
  reverseTurn,
  sortedJson,
  straighteningTurn,
  turnPlan,
  turnPoints,
  type PlanTurn,
  trimChar,
  withEditorExtras,
  type EditorExtras,
} from "@domusvox/openplan3d";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { currentHome } from "../homes/store.ts";
import { findingTexts } from "../setup/Findings.tsx";

const ADDRESS_KEY = "domusvox.openplan3d.origin";
/** openPlan3D's own project, kept so furniture and materials are there again next time (#195). */
const PROJECT_KEY = "domusvox.openplan3d.project";
/** Where the container serves openPlan3D (bin/domusvox.js --openplan3d). */
const EMBED_PATH = "/plan/editor?embed=1";
/**
 * The id openPlan3D keeps the open home under (#214). Always the same for a
 * home, so its version history (the clock) holds the earlier states even after
 * leaving and coming back. The example house, which belongs to no home, has its own.
 */
export function embedProjectId(homeId = currentHome()?.id): string {
  return homeId ? `domusvox-${homeId}`.slice(0, 64) : "domusvox-house";
}

/** Where openPlan3D's project of the open home is kept. */
function projectKey(homeId = currentHome()?.id): string {
  return homeId ? `${PROJECT_KEY}.${homeId}` : PROJECT_KEY;
}

/** A short fingerprint of the plan DomusVox would hand over: has the house changed since? */
function fingerprint(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = (hash * 33) ^ text.charCodeAt(i);
  return `${String(text.length)}:${(hash >>> 0).toString(36)}`;
}

interface KeptProject {
  /** Fingerprint of the plan DomusVox hands over (before it is laid straight). */
  readonly plan: string;
  readonly project: unknown;
  /** How the plan was laid straight for openPlan3D; its project is in that frame. */
  readonly turn?: PlanTurn | undefined;
}

function loadKept(): KeptProject | undefined {
  try {
    // Kept before there were several homes: then under one key for all.
    const text = localStorage.getItem(projectKey()) ?? localStorage.getItem(PROJECT_KEY);
    return text ? (JSON.parse(text) as KeptProject) : undefined;
  } catch {
    return undefined;
  }
}

function keep(kept: KeptProject): void {
  try {
    localStorage.setItem(projectKey(), JSON.stringify(kept));
  } catch {
    // Storage full or blocked: next time openPlan3D starts from the plan alone.
  }
}

interface EditorMessage {
  type: "openplan3d";
  version: number;
  kind: "ready" | "changed" | "done";
  project?: unknown;
  /** Room outlines and furniture sizes openPlan3D tells beside its project. */
  rooms?: EditorExtras["rooms"];
  furniture?: EditorExtras["furniture"];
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
 * openPlan3D inside DomusVox, in the work area: the header and the views stay,
 * so it is plainly still DomusVox. The plan goes over as a message, laid
 * straight along the axes (a house drawn after the map stands at the angle of
 * its street), and every save there comes back at once, turned again. Nothing
 * is downloaded or uploaded, and nothing leaves this server.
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
  onClose: (said: string | undefined) => void;
}) {
  const root = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // The house as it was handed over; every plan coming back replaces its floor plan.
  const start = useRef(house);
  const said = useRef<string | undefined>(undefined);
  const [place, setPlace] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  // Over the work area only: below the header, right of the views, following the divider.
  useLayoutEffect(() => {
    const main = root.current?.closest(".workspace__main");
    if (!main) return;
    window.scrollTo(0, 0);
    document.documentElement.classList.add("openplan-open");
    const measure = () => {
      const area = main.getBoundingClientRect();
      const header = document.querySelector(".appbar")?.getBoundingClientRect();
      setPlace({ top: Math.max(0, header?.bottom ?? area.top), left: Math.max(0, area.left) });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(main);
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", measure);
      document.documentElement.classList.remove("openplan-open");
    };
  }, []);

  useEffect(() => {
    const unturned = houseToOpenPlan(start.current, { language, plot: true });
    // What goes over: the plan with the plot's buildings, and the parcels around it.
    const handover = (h: House, plan = houseToOpenPlan(h, { language, plot: true })) =>
      fingerprint(sortedJson({ plan, parcels: parcelRings(h) }));
    const handedOver = handover(start.current, unturned);
    const kept = loadKept();
    // openPlan3D's own project while the house is as it was then: furniture and materials stay.
    const resume = kept?.plan === handedOver ? kept : undefined;
    const turn = resume ? resume.turn : straighteningTurn(unturned);
    let baseline: string | undefined;
    const take = (project: unknown, extras: EditorExtras = {}) => {
      const back = turnPlan(
        readOpenPlan(withEditorExtras(project, extras)),
        turn && reverseTurn(turn),
      );
      const result = applyOpenPlan(start.current, back, { newName, language });
      keep({
        plan: handover(result.house),
        project,
        turn,
      });
      said.current = t("edit.saidOpenPlanBack", {
        walls: result.walls,
        openings: result.openings,
        rooms: result.rooms,
        furniture: result.furniture,
      });
      // Quietly, as it is drawn: the summary is said once, on the way back.
      onLoad(result.house, "");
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
            ...(resume
              ? { project: resume.project }
              : {
                  roomPlan: turnPlan(unturned, turn),
                  // The parcels the plot stands on, drawn around the plan.
                  outlines: parcelRings(start.current).map((ring) => ({
                    label: t("edit.openPlanParcel"),
                    points: turnPoints(ring, turn),
                  })),
                  // Where north is once the plan is laid straight (degrees clockwise from up).
                  north: turn ? Math.round((turn.angle * 180) / Math.PI) : 0,
                }),
            id: embedProjectId(),
            name: localize(house.building.name, language),
            language,
            theme: dark ? "dark" : "light",
            // Walls, doors and windows measured face to face, as with a tape measure inside.
            wallMeasure: "edge",
            // The way back is DomusVox's own button above.
            done: false,
          },
          window.location.origin,
        );
        return;
      }
      // The first save only stores what was handed over; nothing to take yet.
      const text = JSON.stringify(message.project);
      if (baseline === undefined) {
        baseline = text;
        return;
      }
      if (text === baseline) return;
      baseline = text;
      try {
        take(message.project, {
          ...(Array.isArray(message.rooms) ? { rooms: message.rooms } : {}),
          ...(Array.isArray(message.furniture) ? { furniture: message.furniture } : {}),
        });
      } catch {
        // A plan that cannot be read stays in openPlan3D; nothing in the house changes.
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
    };
    // Runs once per opening: the house handed over is the one at that moment.
  }, []);

  return (
    <section
      ref={root}
      class="openplan"
      aria-labelledby="openplan-title"
      style={{ top: `${String(place.top)}px`, left: `${String(place.left)}px` }}
    >
      <div class="openplan__bar">
        <h2 id="openplan-title">{t("edit.openPlanLayer")}</h2>
        <p>{t("edit.openPlanLive")}</p>
        <LiveFindings t={t} language={language} house={house} />
        {/* Everything drawn is saved already: done goes home. */}
        <a class="primary" href="./">
          {t("edit.openPlanDone")}
        </a>
        <button
          type="button"
          onClick={() => {
            onClose(said.current);
          }}
        >
          {t("edit.openPlanClose")}
        </button>
      </div>
      <iframe
        ref={frame}
        class="openplan__frame"
        src={EMBED_PATH}
        // openPlan3D can read lengths from a Bluetooth laser meter (#249).
        allow="bluetooth"
        title={t("edit.openPlanLayer")}
        onLoad={() => frame.current?.focus()}
      />
    </section>
  );
}

/**
 * While drawing in openPlan3D: does everything fit together? The same hints as
 * in the floor plan frame (#63), checked again with every save that comes back.
 */
function LiveFindings({ t, language, house }: { t: Translate; language: Language; house: House }) {
  const findings = findingTexts(t, language, house);
  return (
    <div class="openplan__findings" aria-live="polite">
      {findings.length === 0 ? (
        <p class="openplan__fits">{t("edit.openPlanFits")}</p>
      ) : (
        <details>
          <summary>{t("edit.openPlanFindings", { count: findings.length })}</summary>
          <ul>
            {findings.map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </ul>
        </details>
      )}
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
  // Straight on from the setup's floor plan frame (#206): "?openplan3d" opens it at once.
  useEffect(() => {
    if (!embedAvailable) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("openplan3d")) return;
    url.searchParams.delete("openplan3d");
    window.history.replaceState(null, "", url);
    setEmbedded(true);
  }, [embedAvailable]);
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
      <p class="editor__keys">{t(embedAvailable ? "edit.openPlanHere" : "edit.openPlanNote")}</p>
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
          onClose={(said) => {
            setEmbedded(false);
            if (said) onSay(said);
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
