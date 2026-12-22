import { detectLanguage, isLanguage, type Language } from "./i18n/index.ts";
import { notePrefs } from "./prefs.ts";

/** "glance" is the one large plan for the hallway tablet (#850). */
export type View = "glance" | "plan" | "list";

/** Appearance as in Ablago (#272): follow the device, light, dark, or high contrast (light, stronger). */
export type Appearance = "auto" | "light" | "dark" | "contrast";
export const APPEARANCES: readonly Appearance[] = ["auto", "light", "dark", "contrast"];
/** Text size as in Ablago: 0.9, 1 and 1.15 times the normal size. */
export type TextSize = "small" | "normal" | "large";
export const TEXT_SIZES: readonly TextSize[] = ["small", "normal", "large"];

export interface Settings {
  readonly language: Language;
  readonly appearance: Appearance;
  readonly textSize: TextSize;
}

const isAppearance = (value: unknown): value is Appearance =>
  APPEARANCES.includes(value as Appearance);
const isTextSize = (value: unknown): value is TextSize => TEXT_SIZES.includes(value as TextSize);

const STORAGE_KEY = "domusvox.wall.settings";
/** The language someone picked with the language buttons; without it, the browser decides. */
const LANGUAGE_KEY = "domusvox.language";

/**
 * The language to show: the one picked with the language buttons on any
 * page, otherwise the first of the browser's languages that DomusVox speaks,
 * otherwise English.
 */
export function chosenLanguage(): Language {
  try {
    const picked = localStorage.getItem(LANGUAGE_KEY);
    if (isLanguage(picked)) return picked;
  } catch {
    // Storage blocked: the browser's languages decide.
  }
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- older wall tablets lack navigator.languages
  return detectLanguage(navigator.languages ?? [navigator.language]);
}

/** Remembers a language picked by hand; it then wins over the browser's languages on every page. */
export function pickLanguage(language: Language): void {
  try {
    localStorage.setItem(LANGUAGE_KEY, language);
    notePrefs();
  } catch {
    // Private mode or storage blocked: the pick lasts for this visit only.
  }
}

/** Settings live on this device and, with a DomusVox server, follow the person there (prefs.ts). */
// Older wall tablets may lack navigator.languages or matchMedia, although the
// DOM types say they always exist; the fallbacks stay on purpose.
/* eslint-disable @typescript-eslint/no-unnecessary-condition */
export function loadSettings(): Settings {
  const fallback: Settings = {
    language: chosenLanguage(),
    appearance: window.matchMedia?.("(prefers-contrast: more)").matches ? "contrast" : "auto",
    textSize: "normal",
  };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return fallback;
    const s = stored as Record<string, unknown>;
    // Older versions kept two switches, larger text and high contrast; they become the choices.
    const appearance = isAppearance(s.appearance)
      ? s.appearance
      : s.highContrast === true
        ? "contrast"
        : s.highContrast === false
          ? "auto"
          : fallback.appearance;
    const textSize = isTextSize(s.textSize)
      ? s.textSize
      : s.largeText === true
        ? "large"
        : fallback.textSize;
    // An older version stored the language with the other settings even when
    // nobody picked it; it no longer counts, so the browser's languages decide.
    return { language: fallback.language, appearance, textSize };
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    // The language is kept apart, and only when picked by hand (see pickLanguage).
    const { appearance, textSize } = settings;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ appearance, textSize }));
    notePrefs();
  } catch {
    // Private mode or storage blocked: settings then last for this visit only.
  }
}

/** Whether the page shows dark colours: chosen, or following the device. */
export function isDark(appearance: Appearance = loadSettings().appearance): boolean {
  if (appearance === "dark") return true;
  if (appearance !== "auto") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

/** Told on the page whenever the appearance or text size changes, e.g. to recolour the 3D view. */
export const DISPLAY_EVENT = "domusvox:display";

/** Puts appearance and text size on the page as classes on the root element. */
export function applyDisplay(settings: Pick<Settings, "appearance" | "textSize">): void {
  const root = document.documentElement.classList;
  root.toggle("theme-light", settings.appearance === "light");
  root.toggle("theme-dark", settings.appearance === "dark");
  root.toggle("high-contrast", settings.appearance === "contrast");
  root.toggle("text-small", settings.textSize === "small");
  root.toggle("text-large", settings.textSize === "large");
  document.dispatchEvent(new Event(DISPLAY_EVENT));
}

/**
 * A tablet on the wall starts with the home at a glance (#850); small screens
 * start with the list, which reads better than a tiny floor plan.
 */
export function initialView(wall = false): View {
  if (wall) return "glance";
  return (window.matchMedia?.("(max-width: 599px)").matches ?? false) ? "list" : "plan";
}
/* eslint-enable @typescript-eslint/no-unnecessary-condition */
