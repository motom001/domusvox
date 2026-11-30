import { detectLanguage, isLanguage, type Language } from "./i18n/index.ts";

export type View = "plan" | "list";

export interface Settings {
  readonly language: Language;
  readonly largeText: boolean;
  readonly highContrast: boolean;
}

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
  } catch {
    // Private mode or storage blocked: the pick lasts for this visit only.
  }
}

/** Settings live only on this device; nothing is sent anywhere. */
// Older wall tablets may lack navigator.languages or matchMedia, although the
// DOM types say they always exist; the fallbacks stay on purpose.
/* eslint-disable @typescript-eslint/no-unnecessary-condition */
export function loadSettings(): Settings {
  const fallback: Settings = {
    language: chosenLanguage(),
    largeText: false,
    highContrast: window.matchMedia?.("(prefers-contrast: more)").matches ?? false,
  };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return fallback;
    const s = stored as Record<string, unknown>;
    return {
      // An older version stored the language with the other settings even when
      // nobody picked it; it no longer counts, so the browser's languages decide.
      language: fallback.language,
      largeText: typeof s.largeText === "boolean" ? s.largeText : fallback.largeText,
      highContrast: typeof s.highContrast === "boolean" ? s.highContrast : fallback.highContrast,
    };
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    // The language is kept apart, and only when picked by hand (see pickLanguage).
    const { largeText, highContrast } = settings;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ largeText, highContrast }));
  } catch {
    // Private mode or storage blocked: settings then last for this visit only.
  }
}

/** Small screens start with the list, which reads better than a tiny floor plan. */
export function initialView(): View {
  return (window.matchMedia?.("(max-width: 599px)").matches ?? false) ? "list" : "plan";
}
/* eslint-enable @typescript-eslint/no-unnecessary-condition */
