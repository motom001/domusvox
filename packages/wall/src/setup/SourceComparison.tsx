import {
  compareSources,
  isRoofShape,
  sourceDeviations,
  type BuildingCandidate,
} from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";

/**
 * The chosen house from every data source side by side (#59): size, floors,
 * height, roof and how far the outlines lie apart, as a table, with the sides
 * where they differ in plain words. People choose which outline to use; the
 * other sources still add what they know. Shows nothing with only one source.
 */
export function SourceComparison({
  t,
  language,
  candidate,
  chosen,
  onChoose,
}: {
  t: Translate;
  language: Language;
  candidate: BuildingCandidate;
  /** The source whose outline is used; missing means the first one. */
  chosen: string | undefined;
  onChoose: (source: string) => void;
}) {
  const versions = compareSources(candidate);
  if (versions.length < 2) return null;
  const metres = (n: number) => n.toLocaleString(language, { maximumFractionDigits: 1 });
  const unknown = t("setup.compareUnknown");
  const current = chosen ?? versions[0]?.source;
  const rows: { what: string; values: string[] }[] = [
    {
      what: t("setup.sourcesSize"),
      values: versions.map((v) =>
        t("setup.compareSizeValue", { a: metres(v.width), b: metres(v.depth), area: v.area }),
      ),
    },
    {
      what: t("setup.compareLevels"),
      values: versions.map((v) => (v.levels !== undefined ? String(v.levels) : unknown)),
    },
    {
      what: t("setup.sourcesHeight"),
      values: versions.map((v) =>
        v.height !== undefined ? t("setup.sourcesMetres", { m: metres(v.height) }) : unknown,
      ),
    },
    {
      what: t("setup.sourcesRoof"),
      values: versions.map((v) =>
        v.roof === undefined
          ? unknown
          : isRoofShape(v.roof)
            ? t(`roof.${v.roof}` as MessageKey)
            : v.roof,
      ),
    },
    {
      what: t("setup.sourcesShift"),
      values: versions.map((v, i) =>
        i === 0 ? t("setup.sourcesReference") : t("setup.sourcesMetres", { m: metres(v.shift) }),
      ),
    },
  ];
  const deviations = sourceDeviations(versions);

  return (
    <section class="setup__facts" aria-labelledby="setup-sources-compare">
      <h3 id="setup-sources-compare">{t("setup.sourcesHeading")}</h3>
      <p class="setup__hint">{t("setup.sourcesIntro")}</p>
      <table class="setup__table">
        <thead>
          <tr>
            <td />
            {versions.map((v) => (
              <th key={v.source} scope="col">
                {v.source}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.what}>
              <th scope="row">{row.what}</th>
              {row.values.map((value, i) => (
                <td key={versions[i]?.source ?? i}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {deviations.length === 0 ? (
        <p>{t("setup.sourcesAgree")}</p>
      ) : (
        <ul class="setup__deviations">
          {deviations.map((d) => (
            <li key={`${d.source}-${d.facing}`}>
              {t(d.difference < 0 ? "setup.sourcesShorter" : "setup.sourcesLonger", {
                source: d.source,
                against: d.against,
                m: metres(Math.abs(d.difference)),
                direction: t(`compass.${d.facing}` as MessageKey),
              })}
            </li>
          ))}
        </ul>
      )}
      <fieldset class="setup__choices">
        <legend>{t("setup.sourcesOutline")}</legend>
        {versions.map((v) => (
          <label key={v.source} class="setup__choice">
            <input
              type="radio"
              name="setup-outline-source"
              checked={current === v.source}
              onChange={() => {
                onChoose(v.source);
              }}
            />
            <span>{v.source}</span>
          </label>
        ))}
      </fieldset>
      <p class="setup__hint">{t("setup.sourcesOutlineHint")}</p>
    </section>
  );
}
