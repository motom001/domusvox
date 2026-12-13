/**
 * The element types an AI may place (#497): the list the build writes next to
 * the pages (bundled/elements.json, from the bundled official packages). Read
 * once; entries without the fields the tools need are left out.
 */
/* The file is the server's own build output, a fixed path. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { readFile } from "node:fs/promises";
import type { AssistantElement } from "@domusvox/core";

const isTexts = (v: unknown): boolean =>
  typeof v === "object" && v !== null && typeof (v as { en?: unknown }).en === "string";

/** Checks one entry of the list; undefined if it lacks what the tools need. */
export function elementEntry(raw: unknown): AssistantElement | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const e = raw as Record<string, unknown>;
  const size = e.size as Record<string, unknown> | undefined;
  const placement = e.placement as Record<string, unknown> | undefined;
  if (
    typeof e.packageId !== "string" ||
    typeof e.key !== "string" ||
    typeof e.category !== "string" ||
    !isTexts(e.names) ||
    typeof size?.width !== "number" ||
    typeof size.depth !== "number" ||
    typeof size.height !== "number" ||
    typeof placement?.rule !== "string"
  ) {
    return undefined;
  }
  return {
    ...(e as unknown as AssistantElement),
    spoken: isTexts(e.spoken)
      ? (e.spoken as AssistantElement["spoken"])
      : (e.names as AssistantElement["names"]),
  };
}

/** Reads the list once; an empty list where the build left it out. */
export function elementsFromFile(file: string): () => Promise<readonly AssistantElement[]> {
  let loaded: Promise<readonly AssistantElement[]> | undefined;
  return () => {
    loaded ??= readFile(file, "utf8")
      .then((text) => {
        const list = (JSON.parse(text) as { elements?: unknown }).elements;
        return Array.isArray(list)
          ? list.flatMap((raw) => {
              const entry = elementEntry(raw);
              return entry ? [entry] : [];
            })
          : [];
      })
      .catch(() => []);
    return loaded;
  };
}

/** The texts of the checks per language (bundled/check-texts.json, #497); none where the build left it out. */
export function checkTextsFromFile(
  file: string,
): (language: string) => Promise<Readonly<Record<string, string>>> {
  let loaded: Promise<Record<string, Record<string, string>>> | undefined;
  return async (language) => {
    loaded ??= readFile(file, "utf8")
      .then((text) => {
        const data = JSON.parse(text) as unknown;
        if (typeof data !== "object" || data === null) return {};
        return Object.fromEntries(
          Object.entries(data as Record<string, unknown>).map(([lang, texts]) => [
            lang,
            typeof texts === "object" && texts !== null
              ? Object.fromEntries(
                  Object.entries(texts as Record<string, unknown>).filter(
                    (e): e is [string, string] => typeof e[1] === "string",
                  ),
                )
              : {},
          ]),
        );
      })
      .catch(() => ({}));
    const all = await loaded;
    return all[language] ?? all.en ?? {};
  };
}
