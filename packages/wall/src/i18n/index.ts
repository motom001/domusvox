import en from "./en.json" with { type: "json" };

/**
 * Translations. English (en.json) is the source language, German must always
 * be complete (checked in CI by scripts/check-i18n.mjs). A new language needs
 * only one new file next to en.json, named by its language code (e.g. fr.json):
 * it is picked up here automatically and offered in the language switch.
 */
type Plural = { readonly one: string; readonly other: string } & Readonly<Record<string, string>>;
type Messages = Readonly<Record<string, string | Plural>>;
export type MessageKey = keyof typeof en;

/** A language code with a message file, e.g. "en" or "de". */
export type Language = string;

const catalogs: Readonly<Record<Language, Messages>> = Object.fromEntries(
  Object.entries(import.meta.glob<Messages>("./*.json", { eager: true, import: "default" })).map(
    ([path, messages]) => [path.replace(/^.*\/|\.json$/g, ""), messages],
  ),
);

/** All languages, English first, then by code. */
export const LANGUAGES: readonly Language[] = Object.keys(catalogs).sort((a, b) =>
  a === "en" ? -1 : b === "en" ? 1 : a.localeCompare(b),
);

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && Object.hasOwn(catalogs, value);
}

/** The name of a language in that language, e.g. "Deutsch". */
export function languageName(language: Language): string {
  const name = catalogs[language]?.["language.name"];
  return typeof name === "string" ? name : language;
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
  const source: Messages = en;
  const messages: Messages = catalogs[language] ?? source;
  const plurals = new Intl.PluralRules(language);
  return (key, params = {}) => {
    const entry = messages[key] ?? source[key] ?? key;
    let text: string;
    if (typeof entry === "string") {
      text = entry;
    } else {
      const count = Number(params.count ?? 0);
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

/** "1,200 W": what a smart plug draws (#226). */
export function formatWatts(language: Language, watts: number): string {
  // "watt" is no unit Intl knows; W is the same in every language.
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(watts)}\u00a0W`;
}

/** Power for people: watts below 1 kW, else kilowatts with one decimal (#658). */
export function formatPower(language: Language, watts: number): string {
  const abs = Math.abs(watts);
  if (abs < 1000) return formatWatts(language, abs);
  return `${new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(abs / 1000)}\u00a0kW`;
}

/** "1,250 l": water a watering controller counted (#242). */
export function formatLitres(language: Language, litres: number): string {
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: "liter",
    unitDisplay: "short",
    maximumFractionDigits: 0,
  }).format(litres);
}

export function formatTemperature(language: Language, celsius: number): string {
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: "celsius",
    maximumFractionDigits: 1,
  }).format(celsius);
}
