import { useEffect, useState } from "preact/hooks";
import type { Language } from "../i18n/index.ts";

/**
 * The names of the bundled elements ("Einbaustrahler" for
 * electrical:recessed_spot), by "<package>:<key>", from the list the server's
 * AI tools use too. Empty until loaded, or where there is no such list.
 */
export type Names = ReadonlyMap<string, Readonly<Record<string, string>>>;

/** The names of the bundled elements, from the list the server's AI tools use too. */
export function useElementNames(): Names {
  const [names, setNames] = useState<Names>(new Map());
  useEffect(() => {
    fetch("./bundled/elements.json")
      .then((r) => (r.ok ? (r.json() as Promise<{ elements?: unknown }>) : { elements: [] }))
      .then(({ elements }) => {
        if (!Array.isArray(elements)) return;
        setNames(
          new Map(
            elements.flatMap((e: unknown) => {
              const { packageId, key, names: n } = (e ?? {}) as Record<string, unknown>;
              return typeof packageId === "string" && typeof key === "string" && n
                ? [[`${packageId}:${key}`, n as Record<string, string>] as const]
                : [];
            }),
          ),
        );
      })
      .catch(() => undefined);
  }, []);
  return names;
}

/** The element's name in the page's language; its key or category where it is not known. */
export function pieceName(
  names: Names,
  language: Language,
  element: string | undefined,
  category: string,
): string {
  const known = element ? names.get(element) : undefined;
  const name = known?.[language] ?? known?.en;
  if (name) return name;
  return (element?.split(":")[1] ?? category).replace(/_/gu, " ");
}
