import { detectLanguage, isLanguage, type Language } from "./i18n/index.ts";

export type View = "plan" | "list";

export interface Settings {
  readonly language: Language;
  readonly largeText: boolean;
  readonly highContrast: boolean;
}

const STORAGE_KEY = "domusvox.wall.settings";

/** Settings live only on this device; nothing is sent anywhere. */
// Older wall tablets may lack navigator.languages or matchMedia, although the
// DOM types say they always exist; the fallbacks stay on purpose.
/* eslint-disable @typescript-eslint/no-unnecessary-condition */
export function loadSettings(): Settings {
  const fallback: Settings = {
    language: detectLanguage(navigator.languages ?? [navigator.language]),
    largeText: false,
    highContrast: window.matchMedia?.("(prefers-contrast: more)").matches ?? false,
  };
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return fallback;
    const s = stored as Record<string, unknown>;
    return {
      language: isLanguage(s.language) ? s.language : fallback.language,
      largeText: typeof s.largeText === "boolean" ? s.largeText : fallback.largeText,
      highContrast: typeof s.highContrast === "boolean" ? s.highContrast : fallback.highContrast,
    };
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Private mode or storage blocked: settings then last for this visit only.
  }
}

/** Small screens start with the list, which reads better than a tiny floor plan. */
export function initialView(): View {
  return (window.matchMedia?.("(max-width: 599px)").matches ?? false) ? "list" : "plan";
}
/* eslint-enable @typescript-eslint/no-unnecessary-condition */
