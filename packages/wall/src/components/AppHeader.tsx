import { useEffect, useRef, useState } from "preact/hooks";
import { languageName, LANGUAGES, type Language, type Translate } from "../i18n/index.ts";
import { loadSettings, pickLanguage, saveSettings } from "../settings.ts";

/** The two areas of DomusVox (decision D49): everyday life and setting the home up. */
export type Area = "home" | "workbench";

/** The views of an area, shown as links next to the work area. */
export type ViewId = "plan" | "list" | "3d" | "setup" | "plan-edit" | "scan";

export interface AppHeaderProps {
  readonly area: Area;
  readonly t: Translate;
  readonly language: Language;
  readonly onLanguage: (language: Language) => void;
  /**
   * Also shows larger text and high contrast as buttons right in the bar, so
   * they are one tap away on the wall (R3); they stay in the Display menu too.
   */
  readonly quickDisplay?: boolean;
}

/**
 * The header bar on every page: name, the switch between Home and Workbench
 * (links, the current one marked), and the display options. Larger text and
 * high contrast are kept here, so every page shows them the same way.
 */
export function AppHeader({ area, t, language, onLanguage, quickDisplay }: AppHeaderProps) {
  const [display, setDisplay] = useState(() => {
    const { largeText, highContrast } = loadSettings();
    return { largeText, highContrast };
  });

  useEffect(() => {
    saveSettings({ language, ...display });
    const root = document.documentElement;
    root.lang = language;
    root.classList.toggle("large-text", display.largeText);
    root.classList.toggle("high-contrast", display.highContrast);
  }, [language, display]);

  return (
    <header class="appbar">
      <p class="appbar__brand">
        <img src="./icon.svg" alt="" width={32} height={32} />
        <span>DomusVox</span>
      </p>
      <nav class="appbar__areas" aria-label={t("nav.areas")}>
        <a href="./" aria-current={area === "home" ? "page" : undefined}>
          {t("nav.home")}
        </a>
        <a href="./setup.html" aria-current={area === "workbench" ? "page" : undefined}>
          {t("nav.workbench")}
        </a>
      </nav>
      {quickDisplay && (
        <div class="appbar__quick">
          <button
            type="button"
            class="toggle"
            aria-pressed={display.largeText}
            onClick={() => {
              setDisplay({ ...display, largeText: !display.largeText });
            }}
          >
            {t("settings.largeText")}
          </button>
          <button
            type="button"
            class="toggle"
            aria-pressed={display.highContrast}
            onClick={() => {
              setDisplay({ ...display, highContrast: !display.highContrast });
            }}
          >
            {t("settings.highContrast")}
          </button>
        </div>
      )}
      <DisplayMenu
        t={t}
        language={language}
        largeText={display.largeText}
        highContrast={display.highContrast}
        onLanguage={(code) => {
          pickLanguage(code);
          onLanguage(code);
        }}
        onLargeText={(largeText) => {
          setDisplay({ ...display, largeText });
        }}
        onHighContrast={(highContrast) => {
          setDisplay({ ...display, highContrast });
        }}
      />
    </header>
  );
}

interface DisplayMenuProps {
  readonly t: Translate;
  readonly language: Language;
  readonly largeText: boolean;
  readonly highContrast: boolean;
  readonly onLanguage: (language: Language) => void;
  readonly onLargeText: (on: boolean) => void;
  readonly onHighContrast: (on: boolean) => void;
}

/** Language, larger text and high contrast, folded away behind one line. */
function DisplayMenu(props: DisplayMenuProps) {
  const { t, language } = props;
  const box = useRef<HTMLDetailsElement>(null);

  // Closes when someone taps elsewhere or presses Escape, and gives the focus back.
  useEffect(() => {
    const close = (event: Event) => {
      const el = box.current;
      if (!el?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        el.open = false;
        el.querySelector("summary")?.focus();
      } else if (!el.contains(event.target as Node)) {
        el.open = false;
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <details class="menu appbar__display" ref={box}>
      <summary>{t("nav.display")}</summary>
      <div class="menu__panel">
        {LANGUAGES.length > 1 && (
          <div class="segmented" role="group" aria-label={t("settings.language")}>
            {LANGUAGES.map((code) => (
              <button
                key={code}
                type="button"
                lang={code}
                aria-pressed={code === language}
                onClick={() => {
                  props.onLanguage(code);
                }}
              >
                {languageName(code)}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          class="toggle"
          aria-pressed={props.largeText}
          onClick={() => {
            props.onLargeText(!props.largeText);
          }}
        >
          {t("settings.largeText")}
        </button>
        <button
          type="button"
          class="toggle"
          aria-pressed={props.highContrast}
          onClick={() => {
            props.onHighContrast(!props.highContrast);
          }}
        >
          {t("settings.highContrast")}
        </button>
      </div>
    </details>
  );
}

/**
 * The views of each area, in the order shown. A new view (for example the
 * floor plan editor in the Workbench) gets an id here, a text in VIEW_KEY and
 * its address in viewHref; every page then shows it in the same place.
 */
const VIEWS: Record<Area, readonly ViewId[]> = {
  home: ["plan", "list", "3d"],
  workbench: ["setup", "plan-edit", "scan"],
};

const VIEW_KEY = {
  plan: "view.plan",
  list: "view.list",
  "3d": "view.3d",
  setup: "view.setup",
  "plan-edit": "view.planEdit",
  scan: "view.scan",
} as const;

/** Where a view lives; plan and list are views of the Hallway View page. */
function viewHref(view: ViewId, onHallway: boolean): string {
  switch (view) {
    case "plan":
    case "list":
      return onHallway ? `#${view}` : `./#${view}`;
    case "3d":
      return "./house-3d.html";
    case "setup":
      return "./setup.html";
    case "plan-edit":
      return "./plan-editor.html";
    case "scan":
      return "./scan-check.html";
  }
}

export interface ViewsNavProps {
  readonly area: Area;
  readonly current: ViewId;
  readonly t: Translate;
}

/** The views of an area as links, the current one marked. */
export function ViewsNav({ area, current, t }: ViewsNavProps) {
  const onHallway = current === "plan" || current === "list";
  return (
    <nav class="views" aria-label={t("nav.views")}>
      <ul>
        {VIEWS[area].map((view) => (
          <li key={view}>
            <a
              href={viewHref(view, onHallway)}
              aria-current={view === current ? "page" : undefined}
            >
              {t(VIEW_KEY[view])}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
