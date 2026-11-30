import de from "./de.json" with { type: "json" };
import en from "./en.json" with { type: "json" };

/**
 * Translations. English is the source language, German must always be complete
 * (checked in CI by scripts/check-i18n.mjs). More languages: add a JSON file
 * with the same keys and register it here.
 */
export const LANGUAGES = ["en", "de"] as const;
export type Language = (typeof LANGUAGES)[number];

type Plural = { readonly one: string; readonly other: string } & Readonly<Record<string, string>>;
type Messages = Readonly<Record<string, string | Plural>>;
export type MessageKey = keyof typeof en;

const catalogs: Record<Language, Messages> = { en, de };

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

/** Picks German or English from the browser's preferred languages. */
export function detectLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split("-")[0];
    if (isLanguage(base)) return base;
  }
  return "en";
}

export type Params = Readonly<Record<string, string | number>>;
export type Translate = (key: MessageKey, params?: Params) => string;

export function createTranslator(language: Language): Translate {
  const messages = catalogs[language];
  const plurals = new Intl.PluralRules(language);
  return (key, params = {}) => {
    const entry = messages[key] ?? catalogs.en[key] ?? key;
    let text: string;
    if (typeof entry === "string") {
      text = entry;
    } else {
      const count = Number(params["count"] ?? 0);
      text = entry[plurals.select(count)] ?? entry.other;
    }
    return text.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  };
}

/** "Kitchen, Hallway and Bathroom" in the right language. */
export function formatList(language: Language, items: readonly string[]): string {
  return new Intl.ListFormat(language, { style: "long", type: "conjunction" }).format(items);
}

export function formatTemperature(language: Language, celsius: number): string {
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: "celsius",
    maximumFractionDigits: 1,
  }).format(celsius);
}
