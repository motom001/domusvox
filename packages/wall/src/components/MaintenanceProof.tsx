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
        <table class="proof__table">
          <thead>
            <tr>
              <th scope="col">{t("proof.col.maintenance")}</th>
              <th scope="col">{t("proof.col.where")}</th>
              <th scope="col">{t("proof.col.done")}</th>
              <th scope="col">{t("proof.col.next")}</th>
            </tr>
          </thead>
          <tbody>
            {proof.rows.map((row) => (
              <tr key={row.id} class={`proof__row proof__row--${row.status}`}>
                <th scope="row">
                  {localize(row.title, language)}
                  <span class="memory__when">{intervalText(row.everyMonths, t)}</span>
                </th>
                <td>
                  {row.about === "house"
                    ? scopeText.house
                    : partName(house, row.about, language, t)}
                  {row.about !== "house" && proof.flatId !== "house" && (
                    <span class="memory__when">{scopeText[row.scope]}</span>
                  )}
                </td>
                <td>
                  {row.done.length === 0 ? (
                    t("proof.never")
                  ) : (
                    <ul class="proof__done">
                      {row.done.map((d) => {
                        const href = d.proof ? documentHref(d.proof, ablagoAddress) : undefined;
                        return (
                          <li key={d.date}>
                            {formatDay(language, d.date)}
                            {d.proof &&
                              (href ? (
                                <>
                                  {" · "}
                                  <a href={href} target="_blank" rel="noopener noreferrer">
                                    {t("memory.proof")}
                                  </a>
                                </>
                              ) : (
                                ` · ${t("proof.proofInAblago")}`
                              ))}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </td>
                <td>
                  {row.next === undefined
                    ? t("proof.dueNow")
                    : row.status === "due"
                      ? t("proof.dueSince", { date: formatDay(language, row.next) })
                      : formatDay(language, row.next)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
