import {
  cableText,
  circuitsOf,
  localize,
  upstreamOf,
  type BoardModule,
  type House,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { partText } from "./CircuitsPanel.tsx";
import { feedParts } from "./parts.ts";
import { PartCard } from "./PartCard.tsx";
import { moduleText } from "./texts.ts";

/** What the circuits behind a breaker feed, in words: "Kitchen (whole room), Socket 2 · Hallway". */
export function feedsText(
  house: House,
  moduleId: string,
  language: Language,
  t: Translate,
): string {
  const parts = feedParts(house, language);
  return circuitsOf(house, moduleId)
    .flatMap((c) => c.feeds)
    .flatMap((id) => {
      const part = parts.find((p) => p.id === id);
      return part ? [partText(part, t)] : [];
    })
    .join(", ");
}

/**
 * A part of the box, only read (Home, #440): what it is, what is behind
 * it and in front of it. For Mara in front of the open box.
 */
export function ModuleInfo({
  house,
  module,
  language,
  t,
  onSelect,
}: {
  readonly house: House;
  readonly module: BoardModule;
  readonly language: Language;
  readonly t: Translate;
  readonly onSelect?: (id: string) => void;
}) {
  const circuits = circuitsOf(house, module.id);
  const parts = feedParts(house, language);
  const upstream = upstreamOf(house, module.id)[0];
  return (
    <section class="fuse-box__details" aria-labelledby="fuse-info">
      <PartCard
        house={house}
        module={module}
        language={language}
        t={t}
        headingId="fuse-info"
        {...(onSelect && { onSelect })}
      />
      {upstream && (
        <p>{t("fuse.behindText", { what: moduleText(house, upstream, t, language) })}</p>
      )}
      {circuits.length === 0 ? (
        <p class="note">{t("fuse.nothingKnown")}</p>
      ) : (
        circuits.map((c) => {
          const fed = c.feeds.flatMap((id) => parts.find((p) => p.id === id) ?? []);
          return (
            <div key={c.id} class="fuse-box__circuit">
              <h3>{localize(c.name, language)}</h3>
              {fed.length > 0 && (
                <ul>
                  {fed.map((p) => (
                    <li key={p.id}>{partText(p, t)}</li>
                  ))}
                </ul>
              )}
              {c.cable && <p>{t("fuse.cableText", { cable: cableText(c.cable, language) })}</p>}
            </div>
          );
        })
      )}
    </section>
  );
}
