import type { ComponentChildren } from "preact";
import { SideNav, type SideNavItem } from "@basis-app/ui";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  languageName,
  LANGUAGES,
  type Language,
  type MessageKey,
  type Translate,
} from "../i18n/index.ts";
import {
  APPEARANCES,
  applyDisplay,
  loadSettings,
  pickLanguage,
  saveSettings,
  TEXT_SIZES,
  type Appearance,
  type TextSize,
} from "../settings.ts";
import type { SubViews } from "./subviews.ts";
import { currentHome, loadHomes, saveHomes } from "../homes/store.ts";
import { LOOKS, type LookId } from "../house-3d/looks.ts";
import { mayDo, setsUpFlat, useMe } from "../access.ts";
import { knownTopics, shownHere } from "../topics.ts";
import { localize, openHome, topicOfView } from "@domusvox/core";

/** True in the online demo at app.domusvox.de (DOMUSVOX_ONLINE_DEMO=true at build time). */
const ONLINE_DEMO = (import.meta.env.DOMUSVOX_ONLINE_DEMO as boolean | undefined) === true;

/** Where the online demo points to for installing DomusVox at home. */
function installGuide(language: Language): string {
  return language === "en"
    ? "https://app.domusvox.de/help/guides/install-nas/"
    : `https://app.domusvox.de/help/${language}/guides/install-nas/`;
}

/** The two areas of DomusVox (decision D49): everyday life and setting the home up. */
export type Area = "home" | "workbench";

/** The views of an area, shown as links next to the work area. */
export type ViewId =
  | "glance"
  | "plan"
  | "list"
  | "3d"
  | "homes"
  | "setup"
  | "plan-edit"
  | "devices"
  | "packages"
  | "tablets"
  | "persons"
  | "backup"
  | "ai"
  | "fuse-box"
  | "fuse-box-home"
  | "power"
  | "electrical-checks"
  | "flats"
  | "water"
  | "water-home"
  | "gas"
  | "gas-home"
  | "network"
  | "heating"
  | "heating-home"
  | "customise"
  | "scan";

export interface AppHeaderProps {
  readonly area: Area;
  readonly t: Translate;
  readonly language: Language;
  readonly onLanguage: (language: Language) => void;
  /**
   * Also shows large text and high contrast as buttons right in the bar, so
   * they are one tap away on the wall (R3); they stay in the Display menu too.
   */
  readonly quickDisplay?: boolean;
  /** Small print that has no place on the wall (demo notice, source code), shown in the Display menu. */
  readonly about?: ComponentChildren;
  /**
   * The name of the home shown, as the name of the Home area (#214). Without
   * it, the name of the open home; null shows "Home".
   */
  readonly homeName?: string | null | undefined;
  /** The name is the demo house's, which is no home of one's own to switch from. */
  readonly demoHome?: boolean | undefined;
  /** The look of the floor plan and the 3D view (#192), offered in the Display menu when given. */
  readonly look?: LookId | undefined;
  readonly onLook?: ((look: LookId) => void) | undefined;
  /** The search of the page (#127), shown in the bar after the areas. */
  readonly search?: ComponentChildren;
  /**
   * What can be shown over the picture, each switched on and off on its own
   * (the roof, the sun, the air in 3D), offered in the Layers menu when given.
   */
  readonly layers?: readonly Layer[] | undefined;
  readonly onLayer?: ((id: string) => void) | undefined;
}

/** One layer of the Layers menu: shown or not. */
export interface Layer {
  readonly id: string;
  readonly label: string;
  readonly shown: boolean;
}

/**
 * The header bar on every page: name, the switch between Home and Workbench
 * (framed tabs, the current one filled), and the display options. Appearance
 * and text size are kept here, so every page shows them the same way.
 */
export function AppHeader({
  area,
  t,
  language,
  onLanguage,
  quickDisplay,
  about,
  homeName,
  demoHome,
  look,
  onLook,
  search,
  layers,
  onLayer,
}: AppHeaderProps) {
  const name = homeName === undefined ? currentHome()?.name : (homeName ?? undefined);
  // A tablet that may not set up (#414) does not offer the Workbench.
  // With a PIN (#129) it does, and asks for the PIN there.
  const access = useMe();
  // The tablet of a flat (#506) opens it at placing furniture and devices.
  const flat = setsUpFlat(access);
  const mayOpenWorkbench = mayDo(access, "setup") || access?.pin === true || flat;
  const [display, setDisplay] = useState(() => {
    const { appearance, textSize } = loadSettings();
    return { appearance, textSize };
  });

  useEffect(() => {
    saveSettings({ language, ...display });
    document.documentElement.lang = language;
    applyDisplay(display);
  }, [language, display]);

  return (
    <header class="appbar">
      <p class="appbar__brand">
        <img src="./icon.svg" alt="" width={32} height={32} />
        <span>DomusVox</span>
      </p>
      {/* Which home is open, and the way to the others (#214, #356). */}
      {name !== undefined &&
        (demoHome ? <p class="appbar__home">{name}</p> : <HomesMenu t={t} name={name} />)}
      <nav class="appbar__areas" aria-label={t("nav.areas")}>
        <a href="./" aria-current={area === "home" ? "page" : undefined}>
          {t("nav.home")}
        </a>
        {(mayOpenWorkbench || area === "workbench") && (
          <a
            href={flat ? "./plan-editor.html" : "./setup.html"}
            aria-current={area === "workbench" ? "page" : undefined}
          >
            {t("nav.workbench")}
          </a>
        )}
      </nav>
      {search}
      {quickDisplay && (
        <div class="appbar__quick">
          <button
            type="button"
            class="toggle"
            aria-pressed={display.textSize === "large"}
            onClick={() => {
              setDisplay({
                ...display,
                textSize: display.textSize === "large" ? "normal" : "large",
              });
            }}
          >
            {t("settings.largeText")}
          </button>
          <button
            type="button"
            class="toggle"
            aria-pressed={display.appearance === "contrast"}
            onClick={() => {
              setDisplay({
                ...display,
                appearance: display.appearance === "contrast" ? "auto" : "contrast",
              });
            }}
          >
            {t("settings.highContrast")}
          </button>
        </div>
      )}
      {layers && layers.length > 0 && onLayer && (
        <LayersMenu t={t} layers={layers} onLayer={onLayer} />
      )}
      <DisplayMenu
        t={t}
        about={about}
        look={look}
        onLook={onLook}
        language={language}
        appearance={display.appearance}
        textSize={display.textSize}
        onLanguage={(code) => {
          pickLanguage(code);
          onLanguage(code);
        }}
        onAppearance={(appearance) => {
          setDisplay({ ...display, appearance });
        }}
        onTextSize={(textSize) => {
          setDisplay({ ...display, textSize });
        }}
      />
      {/* The person signed in on this browser (#683): their account is one tap away. */}
      {access?.person && (
        <a
          class="appbar__person"
          href="./account.html"
          aria-label={t("account.of", { name: access.person.name })}
        >
          {access.person.name}
        </a>
      )}
      {ONLINE_DEMO && (
        <p class="appbar__online-demo" role="note">
          {t("app.onlineDemo")} <a href={installGuide(language)}>{t("app.onlineDemoLink")}</a>
        </p>
      )}
    </header>
  );
}

interface DisplayMenuProps {
  readonly t: Translate;
  readonly language: Language;
  readonly appearance: Appearance;
  readonly textSize: TextSize;
  readonly onLanguage: (language: Language) => void;
  readonly onAppearance: (appearance: Appearance) => void;
  readonly onTextSize: (size: TextSize) => void;
  readonly about?: ComponentChildren;
  readonly look?: LookId | undefined;
  readonly onLook?: ((look: LookId) => void) | undefined;
}

/** Looks offered for the floor plan; high contrast is an appearance of its own. */
const PLAN_LOOKS = LOOKS.filter((id) => id !== "contrast");

interface Choice {
  readonly id: string;
  readonly label: string;
  readonly lang?: string;
}

/**
 * One group of the menu (after Ablago's menu, #272): a small grey heading and
 * plain rows, the chosen one with a tick. Each row is a toggle button, so
 * screen readers say which one is chosen.
 */
function MenuGroup(props: {
  readonly heading: string;
  readonly choices: readonly Choice[];
  readonly chosen: string;
  readonly onChoose: (id: string) => void;
}) {
  return (
    <div class="menu__group" role="group" aria-label={props.heading}>
      <p class="menu__heading" aria-hidden="true">
        {props.heading}
      </p>
      {props.choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          class="menu__row"
          lang={choice.lang}
          aria-pressed={choice.id === props.chosen}
          onClick={() => {
            props.onChoose(choice.id);
          }}
        >
          {/* The tick comes from the style sheet, so the row's name stays just its words. */}
          <span class="menu__tick" aria-hidden="true" />
          <span>{choice.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A menu that closes when someone taps elsewhere or presses Escape, giving the focus back. */
function useMenuBox() {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const el = box.current;
      if (!el?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        el.open = false;
        el.querySelector("summary")?.focus();
      } else if (
        !el.contains(event.target as Node) ||
        (event.target as Element).matches(".menu__scrim")
      ) {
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
  return box;
}

/**
 * The open home, as a menu at its name (#356): switch to another home or manage them all.
 * Shown once there is a home of one's own.
 */
function HomesMenu({ t, name }: { readonly t: Translate; readonly name: string }) {
  const box = useMenuBox();
  const index = loadHomes();
  return (
    <details class="menu appbar__homes" ref={box}>
      <summary aria-label={t("nav.homesMenu", { name })}>{name}</summary>
      <div class="menu__scrim" aria-hidden="true" />
      <div class="menu__panel">
        <MenuGroup
          heading={t("view.homes")}
          choices={index.homes.map((home) => ({ id: home.id, label: home.name }))}
          chosen={index.active ?? ""}
          onChoose={(id) => {
            if (id === index.active) {
              if (box.current) box.current.open = false;
              return;
            }
            saveHomes(openHome(index, id));
            window.location.reload();
          }}
        />
        <div class="menu__group">
          <a class="menu__row" href="./homes.html">
            <span class="menu__tick" aria-hidden="true" />
            <span>{t("nav.manageHomes")}</span>
          </a>
        </div>
      </div>
    </details>
  );
}

/** The layers of the picture, each one a switch with a tick when shown, behind one line. */
function LayersMenu(props: {
  readonly t: Translate;
  readonly layers: readonly Layer[];
  readonly onLayer: (id: string) => void;
}) {
  const { t } = props;
  const box = useMenuBox();
  return (
    <details class="menu appbar__layers" ref={box}>
      <summary>{t("nav.layers")}</summary>
      <div class="menu__scrim" aria-hidden="true" />
      <div class="menu__panel">
        <div class="menu__group" role="group" aria-label={t("nav.layersHeading")}>
          <p class="menu__heading" aria-hidden="true">
            {t("nav.layersHeading")}
          </p>
          {props.layers.map((layer) => (
            <button
              key={layer.id}
              type="button"
              class="menu__row"
              aria-pressed={layer.shown}
              onClick={() => {
                props.onLayer(layer.id);
              }}
            >
              <span class="menu__tick" aria-hidden="true" />
              <span>{layer.label}</span>
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}

/** Language, appearance, text size and the look, folded away behind one line. */
function DisplayMenu(props: DisplayMenuProps) {
  const { t, language } = props;
  const box = useMenuBox();

  return (
    <details class="menu appbar__display" ref={box}>
      <summary>{t("nav.display")}</summary>
      {/* On narrow screens the menu is a sheet from the bottom over a dimmed page. */}
      <div class="menu__scrim" aria-hidden="true" />
      <div class="menu__panel">
        {LANGUAGES.length > 1 && (
          <MenuGroup
            heading={t("settings.language")}
            choices={LANGUAGES.map((code) => ({ id: code, label: languageName(code), lang: code }))}
            chosen={language}
            onChoose={(id) => {
              props.onLanguage(id);
            }}
          />
        )}
        <MenuGroup
          heading={t("settings.appearance")}
          choices={APPEARANCES.map((id) => ({ id, label: t(`settings.appearance.${id}`) }))}
          chosen={props.appearance}
          onChoose={(id) => {
            props.onAppearance(id as Appearance);
          }}
        />
        <MenuGroup
          heading={t("settings.textSize")}
          choices={TEXT_SIZES.map((id) => ({ id, label: t(`settings.textSize.${id}`) }))}
          chosen={props.textSize}
          onChoose={(id) => {
            props.onTextSize(id as TextSize);
          }}
        />
        {props.onLook && (
          <MenuGroup
            heading={t("house3d.lookLabel")}
            choices={PLAN_LOOKS.map((id) => ({ id, label: t(`house3d.look.${id}`) }))}
            chosen={props.look === "contrast" || props.look === undefined ? "natural" : props.look}
            onChoose={(id) => {
              props.onLook?.(id as LookId);
            }}
          />
        )}
        {props.about && <div class="menu__about">{props.about}</div>}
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
  home: [
    "glance",
    "plan",
    "list",
    "3d",
    "fuse-box-home",
    "power",
    "water-home",
    "heating-home",
    "gas-home",
  ],
  // Three steps to a home on the wall, in groups (one editor, #356); see WORKBENCH_GROUPS.
  // The homes are switched and managed from the menu at the home's name (#356).
  workbench: [
    "setup",
    "plan-edit",
    "flats",
    "fuse-box",
    "electrical-checks",
    "water",
    "gas",
    "heating",
    "network",
    "devices",
    "ai",
    "persons",
    "tablets",
    "packages",
    "backup",
    "customise",
  ],
};

/**
 * The Workbench views of a tablet that sets up its own flat (#506): the
 * floor plan for furniture and the smart home for devices. The rest of the
 * Workbench belongs to a tablet for the whole house.
 */
export const FLAT_VIEWS: readonly ViewId[] = ["plan-edit", "devices"];

/**
 * Views of the Home area that show a view of a topic (#502): they appear only
 * while that topic is shown.
 */
const HOME_TOPIC_VIEW: Partial<Record<ViewId, string>> = {
  "fuse-box-home": "fuse-box",
  // The electrical plan with its switch-off simulation, a view of its own for those who work on it.
  power: "fuse-box",
  "water-home": "water",
  "gas-home": "gas",
  "heating-home": "heating",
};

/**
 * The groups of the Workbench (#356): the home itself, then the topics of the
 * house under their own names, then what connects it to other systems, then
 * the settings. Each group stands under its heading, below a line.
 */
const WORKBENCH_GROUPS: readonly { heading: MessageKey; views: readonly ViewId[] }[] = [
  { heading: "nav.group.home", views: ["setup", "plan-edit", "flats"] },
  { heading: "nav.group.connect", views: ["devices", "ai"] },
  {
    heading: "nav.group.settings",
    views: ["persons", "tablets", "packages", "backup", "customise"],
  },
];

/** One line of the views column: a view, with the heading of a group or a topic standing over it. */
interface ViewLine {
  readonly view: ViewId;
  /** The name of a topic (#502), already in the page's language. */
  readonly topic?: string;
  /** The heading of a Workbench group (#356). */
  readonly heading?: MessageKey;
  readonly after?: boolean;
}

/**
 * The views of an area as shown here (#502): views of a topic only while it
 * is shown, grouped under the topic's name below the steps (as Ablago groups
 * its Workbench); "Customise the Workbench" stands last, below a line. The
 * page open now always stays, with its topic.
 */
export function viewLines(
  area: Area,
  language: string,
  current?: ViewId,
  only?: readonly ViewId[],
): ViewLine[] {
  const known = knownTopics();
  const owner = (view: ViewId) => topicOfView(HOME_TOPIC_VIEW[view] ?? view, known);
  // The page open now stays in the column, with its topic, even while that topic is hidden.
  const openTopic = current ? owner(current)?.id : undefined;
  const shown = new Set([
    ...shownHere().map((topic) => topic.id),
    ...(openTopic ? [openTopic] : []),
  ]);
  const visible = VIEWS[area].filter((view) => {
    const topic = owner(view);
    return (!topic || shown.has(topic.id)) && (!only || only.includes(view));
  });
  if (area === "home") return visible.map((view) => ({ view }));
  const group = (views: readonly ViewId[], heading: MessageKey, after: boolean): ViewLine[] =>
    visible
      .filter((view) => views.includes(view))
      .map((view, n) => (n === 0 ? { view, heading, ...(after && { after }) } : { view }));
  const [home, connect, settings] = WORKBENCH_GROUPS;
  const lines: ViewLine[] = home ? group(home.views, home.heading, false) : [];
  for (const topic of known.filter((k) => shown.has(k.id))) {
    visible
      .filter((view) => owner(view)?.id === topic.id)
      .forEach((view, n) => {
        lines.push({
          view,
          ...(n === 0 && { topic: localize(topic.name, language), after: true }),
        });
      });
  }
  for (const next of [connect, settings]) {
    if (next) lines.push(...group(next.views, next.heading, lines.length > 0));
  }
  return lines;
}

/**
 * The Workbench is a short path: these views are its numbered steps, in this
 * order, each with a line on what it holds. The views after them stand below a
 * line, as in Ablago.
 */
const STEPS: readonly ViewId[] = ["setup", "plan-edit", "devices"];

const STEP_HINT = {
  setup: "view.setupHint",
  "plan-edit": "view.planEditHint",
  devices: "view.smartHomeHint",
} as const;

/**
 * Pages that are a way into a view rather than a view of their own: the room
 * scan check makes the floor plan, so the floor plan stays marked while it is open.
 */
const PART_OF: Partial<Record<ViewId, ViewId>> = {
  scan: "plan-edit",
};

const VIEW_KEY = {
  glance: "view.glance",
  plan: "view.plan",
  list: "view.list",
  "3d": "view.3d",
  homes: "view.homes",
  setup: "view.setup",
  "plan-edit": "view.planEdit",
  devices: "view.smartHome",
  packages: "view.packages",
  tablets: "view.tablets",
  persons: "view.persons",
  backup: "view.backup",
  ai: "view.ai",
  "fuse-box": "view.fuseBox",
  "fuse-box-home": "view.fuseBox",
  power: "view.power",
  "electrical-checks": "view.electricalChecks",
  flats: "view.flats",
  water: "view.water",
  "water-home": "view.water",
  gas: "view.gas",
  "gas-home": "view.gas",
  network: "view.network",
  heating: "view.heating",
  "heating-home": "view.heating",
  customise: "view.customise",
  scan: "view.scan",
} as const;

/** Where a view lives; plan and list are views of the Hallway View page. */
function viewHref(view: ViewId, onHallway: boolean): string {
  switch (view) {
    case "glance":
    case "plan":
    case "list":
    case "power":
      return onHallway ? `#${view}` : `./#${view}`;
    case "3d":
      return "./house-3d.html";
    case "homes":
      return "./homes.html";
    case "setup":
      return "./setup.html";
    case "plan-edit":
      return "./plan-editor.html";
    case "devices":
      return "./smart-home.html";
    case "packages":
      return "./packages.html";
    case "tablets":
      return "./tablets.html";
    case "persons":
      return "./persons.html";
    case "backup":
      return "./backup.html";
    case "ai":
      return "./ai.html";
    case "fuse-box":
      return "./fuse-box.html";
    case "fuse-box-home":
      return "./fuse-box.html?home";
    case "electrical-checks":
      return "./electrical-checks.html";
    case "flats":
      return "./flats.html";
    case "water":
      return "./pipes.html?water";
    case "water-home":
      return "./pipes.html?water&home";
    case "gas":
      return "./pipes.html?gas";
    case "gas-home":
      return "./pipes.html?gas&home";
    case "network":
      return "./network.html";
    case "heating":
      return "./heating.html";
    case "heating-home":
      return "./heating.html?home";
    case "customise":
      return "./customise.html";
    case "scan":
      return "./scan-check.html";
  }
}

export interface ViewsNavProps {
  readonly area: Area;
  readonly current: ViewId;
  readonly t: Translate;
  /** Entries under some views (floors, setup steps), shown as a tree on wide screens. */
  readonly sub?: SubViews | undefined;
}

const OPEN_KEY = "domusvox.viewsClosed";

function closedViews(): readonly string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The views of an area as links, the current one marked (D49). Views with
 * entries of their own (the floors of the floor plan, the steps of the setup)
 * show them indented below, with a line that holds them together; an arrow
 * folds them away and back, and the choice is kept on this device. On narrow
 * screens only the views show, as a row; the pages keep their own choice there.
 */
export function ViewsNav({ area, current: page, t, sub }: ViewsNavProps) {
  const language = typeof document === "undefined" ? "en" : document.documentElement.lang || "en";
  const onHallway = page === "plan" || page === "list" || page === "power";
  const current = PART_OF[page] ?? page;
  const [closed, setClosed] = useState(closedViews);
  const flat = area === "workbench" && setsUpFlat(useMe());
  const toggle = (view: string) => {
    const next = closed.includes(view) ? closed.filter((v) => v !== view) : [...closed, view];
    setClosed(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      // Not kept; the choice holds for this visit.
    }
  };
  return (
    <nav class="views" aria-label={t("nav.views")}>
      {/* The Workbench names its groups instead (#356). */}
      {area !== "workbench" && (
        <p class="views__title" aria-hidden="true">
          {t("nav.views")}
        </p>
      )}
      <ul>
        {viewLines(area, language, current, flat ? FLAT_VIEWS : undefined).map(
          ({ view, topic, heading, after }) => {
            const label = t(VIEW_KEY[view]);
            const step = area === "workbench" ? STEPS.indexOf(view) : -1;
            const firstAfterSteps = after === true;
            const kids = sub?.[view as keyof SubViews] ?? [];
            const open = !closed.includes(view);
            const childCurrent = kids.some((k) => k.current);
            return (
              <li
                key={view}
                class={
                  [kids.length > 0 && "views__group", firstAfterSteps && "views__after-steps"]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
              >
                {(topic ?? heading) && (
                  <p class="views__topic">{topic ?? (heading && t(heading))}</p>
                )}
                <div class="views__row">
                  {kids.length > 0 ? (
                    <button
                      type="button"
                      class="views__toggle"
                      aria-expanded={open}
                      aria-controls={`views-${view}`}
                      aria-label={t("nav.subviews", { view: label })}
                      onClick={() => {
                        toggle(view);
                      }}
                    />
                  ) : (
                    step < 0 && <span class="views__spacer" aria-hidden="true" />
                  )}
                  <a
                    href={viewHref(view, onHallway)}
                    aria-current={view === current ? "page" : undefined}
                    class={view === current && childCurrent ? "is-within" : undefined}
                  >
                    {step >= 0 && (
                      <span class="views__step" aria-hidden="true">
                        {step + 1}
                      </span>
                    )}
                    {step >= 0 ? (
                      <span class="views__label">
                        {label}
                        <span class="views__hint">
                          {t(STEP_HINT[view as keyof typeof STEP_HINT])}
                        </span>
                      </span>
                    ) : (
                      label
                    )}
                  </a>
                </div>
                {kids.length > 0 && (
                  <ul id={`views-${view}`} class="views__sub" hidden={!open}>
                    {kids.map((k) => (
                      <li key={k.id}>
                        {k.href ? (
                          <a href={k.href} aria-current={k.current ? "location" : undefined}>
                            {k.label}
                            {k.note && <span class="views__note"> · {k.note}</span>}
                          </a>
                        ) : (
                          <span class="views__later">
                            {k.label}
                            <span class="visually-hidden"> ({t("nav.later")})</span>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          },
        )}
      </ul>
    </nav>
  );
}

/**
 * The Workbench bar in the Workbench look shared with Ablago (basis-app's SideNav): a search on
 * top, the views in their groups, the steps with their circles and hints, and a box below that
 * says how many topics are hidden and leads to "Customise the Workbench".
 */
export function WorkbenchNav({ current: page, t, sub }: Omit<ViewsNavProps, "area">) {
  const language = typeof document === "undefined" ? "en" : document.documentElement.lang || "en";
  const current = PART_OF[page] ?? page;
  const flat = setsUpFlat(useMe());
  const groups: { title?: string; items: SideNavItem[] }[] = [];
  for (const { view, topic, heading } of viewLines(
    "workbench",
    language,
    current,
    flat ? FLAT_VIEWS : undefined,
  )) {
    // "Customise the Workbench" stands in the box below the groups, as in Ablago.
    if (view === "customise") continue;
    const title = topic ?? (heading && t(heading));
    if (title || groups.length === 0) groups.push(title ? { title, items: [] } : { items: [] });
    const step = STEPS.indexOf(view);
    const kids = sub?.[view as keyof SubViews] ?? [];
    groups[groups.length - 1]?.items.push({
      id: view,
      label: t(VIEW_KEY[view]),
      href: viewHref(view, false),
      ...(step >= 0 && {
        step: step + 1,
        hint: t(STEP_HINT[view as keyof typeof STEP_HINT]),
      }),
      ...(kids.length > 0 && { children: kids }),
    });
  }
  const hidden = flat ? 0 : knownTopics().length - shownHere().length;
  return (
    <SideNav
      groups={groups}
      current={current}
      locale={language}
      texts={{
        label: t("nav.views"),
        search: t("nav.search"),
        nothing: t("nav.nothing"),
        parts: t("nav.subviews", { view: "{view}" }),
        later: t("nav.later"),
      }}
      closed={closedViews()}
      onFold={(closed) => {
        try {
          localStorage.setItem(OPEN_KEY, JSON.stringify(closed));
        } catch {
          // Not kept; the choice holds for this visit.
        }
      }}
      note={
        flat ? undefined : (
          <p class="workbench-nav__customise">
            {hidden > 0 && <>{t("nav.hidden", { count: hidden })} · </>}
            <a
              href={viewHref("customise", false)}
              aria-current={current === "customise" ? "page" : undefined}
            >
              {t("view.customise")}
            </a>
          </p>
        )
      }
    />
  );
}
