import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";
import { FLAT_VIEWS, ViewsNav, WorkbenchNav, type Area, type ViewId } from "./AppHeader.tsx";
import type { SubViews } from "./subviews.ts";
import { mayDo, setsUpFlat, useMe } from "../access.ts";
import {
  onMoved,
  onRefusal,
  onServerSave,
  takeMovedNote,
  unsentHomes,
  type Refusal,
} from "../homes/server-versions.ts";
import { currentHome } from "../homes/store.ts";
import { Result } from "./Result.tsx";
import { lockWorkbench, TabletError, unlockWithPin } from "@domusvox/hub";
import { ThreeColumns, type ThreeColumnsTexts } from "@basis-app/ui";
import "@basis-app/ui/three-columns.css";
import "@basis-app/ui/parts.css";

const WIDTH_KEY = "domusvox.viewsWidth";
/** Width of the views column in rem: the default, the narrowest and the widest. */
const DEFAULT = 14;
const MIN = 10;
const MAX = 28;
const STEP = 1;

/**
 * The kept width and the width to open to. A folded column is kept as the
 * negative open width (e.g. "-16"), so it opens again as wide as before.
 */
function saved(): { width: number; open: number } {
  try {
    const raw = localStorage.getItem(WIDTH_KEY);
    const n = Number(raw);
    if (raw === null || !Number.isFinite(n)) return { width: DEFAULT, open: DEFAULT };
    if (n <= 0) return { width: 0, open: n < 0 ? clamp(-n) : DEFAULT };
    return { width: clamp(n), open: clamp(n) };
  } catch {
    return { width: DEFAULT, open: DEFAULT };
  }
}

function clamp(rem: number): number {
  return Math.min(MAX, Math.max(MIN, Math.round(rem)));
}

function remInPx(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

export interface WorkspaceProps {
  readonly area: Area;
  readonly current: ViewId;
  readonly t: Translate;
  /** Entries under some views: floors, setup steps. */
  readonly sub?: SubViews | undefined;
  /** Starts with the views column folded away (the wall tablet), keeping its width for later. */
  readonly startFolded?: boolean;
  /**
   * A list and the chosen item beside the views: the page then uses the shared three-column frame
   * of basis-app (as in Ablago), with a grip on both lines. `open` names what is chosen, so a
   * folded right column opens again when it changes. `children` are not shown then.
   */
  readonly columns?: {
    readonly list: ComponentChildren;
    readonly detail: ComponentChildren;
    readonly open?: string | undefined;
  };
  readonly children?: ComponentChildren;
}

/**
 * The same frame on every page (D49): on a wide screen the views of the area
 * stand alone in a column on the left, everything else is in the work area on
 * the right. A divider with a grip between them moves by dragging or with the
 * arrow keys; Enter folds the column away and back. The width is remembered on
 * this device. On narrow screens the views are a row above the work area.
 */
export function Workspace({
  area,
  current,
  t,
  sub,
  startFolded,
  columns,
  children,
}: WorkspaceProps) {
  const [width, setWidth] = useState(() => (startFolded ? 0 : saved().width));
  const [lastOpen, setLastOpen] = useState(() => saved().open);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const folded = width === 0;
  // What this browser may do (#413, #414): the server refuses the rest anyway.
  const access = useMe();
  const notPaired = access?.server === true && access.role === undefined;
  // The tablet of a flat (#506) sets up furniture and devices in its rooms, nothing else.
  const flat = area === "workbench" && setsUpFlat(access);
  const noSetup =
    area === "workbench" &&
    !notPaired &&
    !mayDo(access, "setup") &&
    !(flat && FLAT_VIEWS.includes(current));

  // Kept right away (not after the next frame), so a page opened next already has it.
  useLayoutEffect(() => {
    try {
      localStorage.setItem(WIDTH_KEY, String(width > 0 ? width : -lastOpen));
    } catch {
      // Not kept; the width holds for this visit.
    }
    if (width > 0) setLastOpen(width);
  }, [width, lastOpen]);

  const toggle = () => {
    setWidth(folded ? lastOpen : 0);
  };

  if (columns && !notPaired && !noSetup) {
    const texts: ThreeColumnsTexts = {
      left: t("workspace.views"),
      right: t("workspace.detail"),
      fold: t("workspace.fold"),
      drag: t("workspace.drag"),
      open: t("workspace.open"),
      openTitled: t("workspace.openTitled"),
    };
    return (
      <main class="workspace workspace--three">
        <ThreeColumns
          place={area}
          person={access?.person?.id ?? ""}
          storagePrefix="domusvox"
          open={columns.open}
          narrowUpTo={899}
          texts={texts}
        >
          <div class="workspace__side">
            {area === "workbench" ? (
              <WorkbenchNav current={current} t={t} sub={sub} />
            ) : (
              <ViewsNav area={area} current={current} t={t} sub={sub} />
            )}
          </div>
          <>
            {area === "workbench" && access?.unlockedUntil && (
              <Unlocked t={t} until={access.unlockedUntil} />
            )}
            <MovedNote t={t} />
            <UnsentNote t={t} />
            {flat && <FlatNote t={t} />}
            {columns.list}
          </>
          {columns.detail}
        </ThreeColumns>
      </main>
    );
  }

  return (
    <main
      class={folded ? "workspace workspace--folded" : "workspace"}
      style={{ "--views-width": `${String(width)}rem` }}
    >
      <div class="workspace__side">
        {area === "workbench" ? (
          <WorkbenchNav current={current} t={t} sub={sub} />
        ) : (
          <ViewsNav area={area} current={current} t={t} sub={sub} />
        )}
      </div>
      {/* A focusable separator is the WAI-ARIA window splitter, an interactive widget. */}
      {/* eslint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
      <div
        class="workspace__divider"
        role="separator"
        aria-orientation="vertical"
        aria-label={t("workspace.divider")}
        aria-valuenow={width}
        aria-valuemin={0}
        aria-valuemax={MAX}
        aria-valuetext={folded ? t("workspace.folded") : t("workspace.width", { width })}
        tabIndex={0}
        title={t("workspace.dividerHint")}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft")
            setWidth(folded ? 0 : width - STEP < MIN ? 0 : width - STEP);
          else if (event.key === "ArrowRight") setWidth(folded ? MIN : clamp(width + STEP));
          else if (event.key === "Enter" || event.key === " ") toggle();
          else if (event.key === "Home") setWidth(0);
          else if (event.key === "End") setWidth(MAX);
          else return;
          event.preventDefault();
        }}
        onPointerDown={(event) => {
          drag.current = { startX: event.clientX, startWidth: width };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start) return;
          const rem = start.startWidth + (event.clientX - start.startX) / remInPx();
          // Dragged far to the left folds the column away.
          setWidth(rem < MIN / 2 ? 0 : clamp(rem));
        }}
        onPointerUp={(event) => {
          const start = drag.current;
          drag.current = null;
          // A tap without moving folds the column away or back.
          if (start && Math.abs(event.clientX - start.startX) < 4) toggle();
        }}
      >
        {/* A round handle with an arrow, after Ablago (#267): "‹" folds away, "›" opens. */}
        <span class="workspace__grip" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="16" height="16" focusable="false">
            <path
              d={folded ? "M6 3.5 10.5 8 6 12.5" : "M10 3.5 5.5 8 10 12.5"}
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
      </div>
      {/* eslint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
      <div class="workspace__main">
        {area === "workbench" && access?.unlockedUntil && (
          <Unlocked t={t} until={access.unlockedUntil} />
        )}
        {notPaired ? (
          <NotPaired t={t} />
        ) : noSetup ? (
          <NoSetup t={t} pin={access?.pin === true} />
        ) : (
          <>
            <MovedNote t={t} />
            <UnsentNote t={t} />
            {flat && <FlatNote t={t} />}
            {children}
          </>
        )}
      </div>
    </main>
  );
}

const REFUSAL_KEY = {
  outside: "flat.refused.outside",
  invalid: "flat.refused.invalid",
  noFlat: "flat.refused.noFlat",
  noHouse: "flat.refused.noHouse",
  branch: "flat.refused.outside",
} as const satisfies Record<Refusal, string>;

/**
 * What the tablet of a flat (#506) sets up here, and a calm word when the
 * server did not take a save because it changed something outside the flat.
 */
function FlatNote({ t }: { readonly t: Translate }) {
  const [refusal, setRefusal] = useState<Refusal | undefined>();
  useEffect(() => onRefusal(setRefusal), []);
  return (
    <div class="flat-note">
      <p class="note">{t("flat.setupNote")}</p>
      <Result tone={refusal ? "warn" : "info"}>
        {refusal ? t(REFUSAL_KEY[refusal]) : undefined}
      </Result>
    </div>
  );
}

/**
 * Another device saved the house first (#685): this page's change was kept as
 * a version and the page loads the newest; afterwards it says so once.
 */
function MovedNote({ t }: { readonly t: Translate }) {
  const [moved] = useState(takeMovedNote);
  useEffect(
    () =>
      onMoved(() => {
        window.location.reload();
      }),
    [],
  );
  return moved ? <Result tone="warn">{t("server.moved")}</Result> : null;
}

/**
 * The last save of the open home did not reach the DomusVox server (no answer
 * in time, or an error): said instead of swallowed, until a save gets through.
 */
function UnsentNote({ t }: { readonly t: Translate }) {
  const unsent = () => {
    const id = currentHome()?.id;
    return id !== undefined && unsentHomes().has(id);
  };
  const [shown, setShown] = useState(unsent);
  useEffect(
    () =>
      onServerSave(() => {
        setShown(unsent());
      }),
    [],
  );
  return shown ? <Result tone="warn">{t("server.unsent")}</Result> : null;
}

/** A browser the server does not know (#413): the way to pair it, nothing else. */
function NotPaired({ t }: { readonly t: Translate }) {
  return (
    <section class="access-note" aria-labelledby="access-title">
      <h1 id="access-title">{t("access.notPairedTitle")}</h1>
      <p>{t("access.notPaired")}</p>
      <p class="login__links">
        <a href="./login.html">{t("access.signIn")}</a>
        <a href="./pair.html">{t("access.pair")}</a>
      </p>
    </section>
  );
}

/** A tablet that may not set up opened a Workbench page (#414); with a PIN it can be unlocked (#129). */
function NoSetup({ t, pin }: { readonly t: Translate; readonly pin: boolean }) {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section class="access-note" aria-labelledby="access-title">
      <h1 id="access-title">{t(pin ? "pin.title" : "access.noSetupTitle")}</h1>
      <p>{t(pin ? "pin.intro" : "access.noSetup")}</p>
      {pin && (
        <form
          class="tablets__form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setProblem(null);
            unlockWithPin(value, { base: "." })
              .then(() => {
                window.location.reload();
              })
              .catch((error: unknown) => {
                setValue("");
                const reason = error instanceof TabletError ? error.reason : undefined;
                setProblem(t(reason === "locked" ? "pin.locked" : "pin.wrong"));
              })
              .finally(() => {
                setBusy(false);
              });
          }}
        >
          <label>
            {t("pin.label")}
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]{4,8}"
              maxLength={8}
              required
              value={value}
              onInput={(e) => {
                setValue(e.currentTarget.value.replace(/\D/gu, ""));
              }}
            />
          </label>
          <button type="submit" class="primary" disabled={busy}>
            {t("pin.unlock")}
          </button>
        </form>
      )}
      <p role="alert" class={problem ? "result result--bad" : "visually-hidden"}>
        {problem}
      </p>
      <p>
        <a href="./">{t("access.backHome")}</a>
      </p>
    </section>
  );
}

/** The Workbench is open on this tablet thanks to the PIN (#129): until when, and lock it now. */
function Unlocked({ t, until }: { readonly t: Translate; readonly until: string }) {
  const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(new Date(until));
  return (
    <p class="result result--info access-unlocked">
      {t("pin.unlockedUntil", { time })}{" "}
      <button
        type="button"
        onClick={() => {
          void lockWorkbench({ base: "." })
            .catch(() => undefined)
            .then(() => {
              window.location.assign("./");
            });
        }}
      >
        {t("pin.lockNow")}
      </button>
    </p>
  );
}
