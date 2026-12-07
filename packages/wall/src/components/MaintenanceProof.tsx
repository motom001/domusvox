import { localize, maintenanceProof, proofFlats, type House } from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { documentHref, formatDay, intervalText, partName } from "./memory-text.ts";
import { proofCsv } from "./proof-text.ts";

/**
 * The maintenance proof of a flat (#411): every maintenance with the days it
 * was done and its proof, to print or to save as a table for a tenant, an
 * insurer or the next owner. Notes, other documents and other flats stay out;
 * the page says so before anything is printed.
 */
export function MaintenanceProof({
  house,
  today,
  language,
  t,
  ablagoAddress,
  onBack,
}: {
  readonly house: House;
  readonly today: string;
  readonly language: Language;
  readonly t: Translate;
  readonly ablagoAddress: string | undefined;
  readonly onBack: () => void;
}) {
  const flats = proofFlats(house);
  const [flatId, setFlatId] = useState(flats[0]?.id ?? "house");
  const proof = maintenanceProof(house, flatId, today);
  const flatName = proof.flatName ? localize(proof.flatName, language) : undefined;
  const scopeText = {
    flat: flatName ?? t("proof.scope.flat"),
    shared: t("proof.scope.shared"),
    house: t("memory.wholeHouse"),
  } as const;

  const save = () => {
    const csv = proofCsv(house, proof, language, t, ablagoAddress);
    // A BOM so spreadsheets read the umlauts right.
    const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `maintenance-proof-${proof.flatId}-${today}.csv`;
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  };

  return (
    <section class="proof" aria-labelledby="proof-title">
      <h3 id="proof-title">
        {flatName ? t("proof.headingFlat", { flat: flatName }) : t("proof.heading")}
      </h3>
      <p class="proof__made">{t("proof.made", { date: formatDay(language, today) })}</p>
      <p class="memory__hint proof__hint">{t("proof.what")}</p>
      {flats.length > 1 && (
        <label class="proof__flat">
          {t("proof.flat")}{" "}
          <select
            value={flatId}
            onChange={(event) => {
              setFlatId(event.currentTarget.value);
            }}
          >
            {flats.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name ? localize(f.name, language) : f.id}
              </option>
            ))}
          </select>
        </label>
      )}
      {proof.rows.length === 0 ? (
        <p class="memory__empty">{t("proof.empty")}</p>
      ) : (
        <ul class="memory__list proof__list">
          {proof.rows.map((row) => (
            <li key={row.id} class={`memory__item proof__row proof__row--${row.status}`}>
              <div class="memory__main">
                <strong>{localize(row.title, language)}</strong>
                <span class="memory__when">
                  {row.about === "house"
                    ? scopeText.house
                    : partName(house, row.about, language, t)}
                  {row.about !== "house" &&
                    proof.flatId !== "house" &&
                    ` (${scopeText[row.scope]})`}
                  {" · "}
                  {intervalText(row.everyMonths, t)}
                </span>
                <span class="proof__line">
                  {t("proof.col.done")}:{" "}
                  {row.done.length === 0
                    ? t("proof.never")
                    : row.done.map((d, i) => {
                        const href = d.proof ? documentHref(d.proof, ablagoAddress) : undefined;
                        return (
                          <span key={d.date}>
                            {i > 0 && ", "}
                            {formatDay(language, d.date)}
                            {d.proof &&
                              (href ? (
                                <>
                                  {" ("}
                                  <a href={href} target="_blank" rel="noopener noreferrer">
                                    {t("memory.proof")}
                                  </a>
                                  {")"}
                                </>
                              ) : (
                                ` (${t("proof.proofInAblago")})`
                              ))}
                          </span>
                        );
                      })}
                </span>
                <span class="proof__line proof__next">
                  {t("proof.col.next")}:{" "}
                  {row.next === undefined
                    ? t("proof.dueNow")
                    : row.status === "due"
                      ? t("proof.dueSince", { date: formatDay(language, row.next) })
                      : formatDay(language, row.next)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div class="memory__buttons proof__actions">
        <button
          type="button"
          class="primary"
          disabled={proof.rows.length === 0}
          onClick={() => {
            window.print();
          }}
        >
          {t("proof.print")}
        </button>
        <button type="button" class="secondary" disabled={proof.rows.length === 0} onClick={save}>
          {t("proof.csv")}
        </button>
        <button type="button" class="secondary" onClick={onBack}>
          {t("proof.back")}
        </button>
      </div>
    </section>
  );
}
