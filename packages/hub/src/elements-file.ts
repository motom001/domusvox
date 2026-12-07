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
