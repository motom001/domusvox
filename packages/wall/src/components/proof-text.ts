import { csvCell, localize, type House, type MaintenanceProof } from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { documentHref, intervalText, partName } from "./memory-text.ts";

/**
 * The maintenance proof (#411) as a table for a spreadsheet: one line per
 * maintenance, the days it was done newest first, and where each proof is.
 * Days stay YYYY-MM-DD so every spreadsheet sorts them right.
 */
export function proofCsv(
  house: House,
  proof: MaintenanceProof,
  language: Language,
  t: Translate,
  ablagoAddress: string | undefined,
): string {
  const head = [
    t("proof.col.maintenance"),
    t("proof.col.where"),
    t("proof.col.every"),
    t("proof.col.done"),
    t("proof.col.proofs"),
    t("proof.col.next"),
  ];
  const lines = proof.rows.map((row) => [
    localize(row.title, language),
    row.about === "house" ? t("memory.wholeHouse") : partName(house, row.about, language, t),
    intervalText(row.everyMonths, t),
    row.done.map((d) => d.date).join(", "),
    row.done
      .flatMap((d) =>
        d.proof ? [documentHref(d.proof, ablagoAddress) ?? t("proof.proofInAblago")] : [],
      )
      .join(" "),
    row.next ?? t("proof.dueNow"),
  ]);
  return [head, ...lines].map((cells) => cells.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
