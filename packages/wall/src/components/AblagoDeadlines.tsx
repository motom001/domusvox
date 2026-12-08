import {
  deadlinesAtParts,
  linkedFolders,
  type FolderDeadline,
  type House,
  type MemoryEntry,
} from "@domusvox/core";
import { useEffect, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { ablagoDeadlines, type AblagoInfo } from "./ablago-client.ts";
import { documentHref, formatDay, partName } from "./memory-text.ts";

/** At most this many linked folders are asked at once, so a big house stays quick. */
const MOST_FOLDERS = 12;

/**
 * Deadlines Ablago already knows for the linked folders (#412), e.g. the end
 * of a warranty or a maintenance contract, shown at the device. Calm: Ablago
 * reminds of them, so they never enter the status line, and a deadline on the
 * day a maintenance of the same part is due is not shown twice.
 */
export function AblagoDeadlines({
  house,
  entries,
  today,
  language,
  t,
  ablago,
  showPart,
  idPrefix,
}: {
  readonly house: House;
  readonly entries: readonly MemoryEntry[];
  readonly today: string;
  readonly language: Language;
  readonly t: Translate;
  readonly ablago: AblagoInfo | undefined;
  readonly showPart: (about: string) => boolean;
  readonly idPrefix: string;
}) {
  const folders = ablago?.set ? linkedFolders(entries).slice(0, MOST_FOLDERS) : [];
  const key = folders.join(" ");
  const [byFolder, setByFolder] = useState<ReadonlyMap<string, readonly FolderDeadline[]>>(
    () => new Map(),
  );
  useEffect(() => {
    if (key === "") return;
    let live = true;
    void Promise.all(
      key.split(" ").map((id) =>
        ablagoDeadlines(id).then(
          (list) => [id, list] as const,
          // A folder Ablago cannot answer for just shows nothing.
          () => [id, [] as FolderDeadline[]] as const,
        ),
      ),
    ).then((pairs) => {
      if (live) setByFolder(new Map(pairs));
    });
    return () => {
      live = false;
    };
  }, [key]);

  const deadlines = deadlinesAtParts(entries, byFolder, today);
  if (deadlines.length === 0) return null;
  return (
    <section class="memory__deadlines" aria-labelledby={`${idPrefix}-deadlines`}>
      <h4 id={`${idPrefix}-deadlines`}>{t("memory.deadlines")}</h4>
      <ul class="memory__list">
        {deadlines.map((d) => {
          const href = documentHref({ ablago: { folderId: d.folderId } }, ablago?.address);
          const what = d.text || t("memory.deadlineNoText");
          return (
            <li key={`${d.folderId}-${d.date}-${d.text}`} class="memory__item">
              <div class="memory__main">
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {what}
                  </a>
                ) : (
                  <strong>{what}</strong>
                )}
                {showPart(d.about) && (
                  <span class="memory__part">{partName(house, d.about, language, t)}</span>
                )}
                <span class="memory__when">
                  {formatDay(language, d.date)} · {t("memory.inAblago")}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <p class="memory__hint">{t("memory.deadlinesHint")}</p>
    </section>
  );
}
