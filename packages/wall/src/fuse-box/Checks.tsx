import {
  CHECK_GROUPS,
  activeHome,
  electricalChecks,
  electricalOf,
  localize,
  moduleLabel,
  type CheckFinding,
  type CheckRule,
  type CheckSeverity,
  type House,
} from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type Translate } from "../i18n/index.ts";
import { loadOwnHouse } from "../setup/state.ts";

const SEVERITIES: readonly CheckSeverity[] = ["error", "warning", "hint"];
/** Rules about the whole house: no count of parts beside them when they pass. */
const WHOLE_HOUSE: ReadonlySet<CheckRule> = new Set(["surge", "singleRcd", "supplyLoad"]);

/** Where a finding leads: the part in the fuse box. */
function partHref(house: House, moduleId: string): string {
  const board = electricalOf(house).modules.find((m) => m.id === moduleId)?.boardId;
  const query = new URLSearchParams({ ...(board && { board }), part: moduleId });
  return `./fuse-box.html?${query.toString()}`;
}

/** The text of a finding, with its numbers in the page's language. */
export function findingText(
  house: House,
  finding: CheckFinding,
  t: Translate,
  language: Language,
): { title: string; text: string } {
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const e = electricalOf(house);
  const label = (id: unknown) => {
    const m = e.modules.find((x) => x.id === id);
    return m ? moduleLabel(house, m) || t("checks.unlabelled") : "";
  };
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(finding.values))
    values[key] =
      typeof value !== "number"
        ? value
        : key === "load" || key === "power"
          ? number.format(Math.round(value / 100) / 10) // kilowatts
          : number.format(value);
  values.upstreamName =
    "upstreamId" in finding.values ? label(finding.values.upstreamId) : t("checks.mainFuse");
  if ("installation" in finding.values)
    values.installation = t(`fuse.installation.${String(finding.values.installation)}` as never);
  if ("use" in finding.values) values.use = t(`fuse.use.${String(finding.values.use)}` as never);
  const v = finding.values;
  const key = ((): string => {
    switch (finding.rule) {
      case "selectivity":
        return `checks.selectivity.${finding.severity}`;
      case "cableCapacity":
        return v.assumed ? "checks.cableCapacity.assumed" : "checks.cableCapacity.text";
      case "rcdRequired":
        return v.outdoor
          ? "checks.rcdRequired.outdoor"
          : v.rcd
            ? "checks.rcdRequired.over30"
            : "checks.rcdRequired.text";
      case "circuitLoad":
        return `checks.circuitLoad.${finding.severity}`;
      case "supplyLoad":
        return `checks.supplyLoad.${finding.severity}`;
      case "wallboxRegister":
        return v.consent ? "checks.wallboxRegister.consent" : "checks.wallboxRegister.text";
      case "voltageDrop":
        return "better" in v ? "checks.voltageDrop.better" : "checks.voltageDrop.text";
      default:
        return `checks.${finding.rule}.text`;
    }
  })();
  return {
    title: t(`checks.${finding.rule}.title` as never),
    text: t(key as never, values),
  };
}

/**
 * Checks in the Workbench (fuse box): the boxes and circuits against the
 * basic German wiring rules. Counts, the load of the house against its
 * connection, the findings with the part they are about, the load of each
 * circuit, and what is checked how. Never a replacement for an electrician.
 */
export function Checks({ initialLanguage }: { readonly initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const open = activeHome(useMemo(loadHomes, []));
  const [house] = useState<House | undefined>(() => {
    const own = loadOwnHouse();
    return own.kind === "mine" ? own.house : undefined;
  });
  const [showHints, setShowHints] = useState(true);
  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.electricalChecks"), open?.name ?? null);
  }, [language, t, open?.name]);
  const checks = useMemo(() => (house ? electricalChecks(house) : undefined), [house]);

  const header = (
    <AppHeader
      area="workbench"
      t={t}
      language={language}
      onLanguage={setLanguage}
      homeName={open?.name ?? null}
    />
  );
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const kw = (watts: number) => number.format(Math.round(watts / 100) / 10);

  if (!house || !checks || electricalOf(house).modules.length === 0)
    return (
      <>
        {header}
        <Workspace area="workbench" current="electrical-checks" t={t}>
          <div class="checks">
            <h1>{t("view.electricalChecks")}</h1>
            <p class="empty">
              {t("checks.nothing")} <a href="./fuse-box.html">{t("view.fuseBox")}</a>
            </p>
          </div>
        </Workspace>
      </>
    );

  const count = (s: CheckSeverity) => checks.findings.filter((f) => f.severity === s).length;
  const shown = checks.findings.filter((f) => showHints || f.severity !== "hint");
  const share = (n: number, of: number) => Math.min(100, Math.round((n / of) * 100));
  const level = (ratio: number) => (ratio > 1 ? "error" : ratio > 0.8 ? "warning" : "ok");
  const chip = (moduleId: string | undefined) => {
    const m = electricalOf(house).modules.find((x) => x.id === moduleId);
    if (!m || !moduleId) return null;
    return (
      <a class="checks__chip" href={partHref(house, moduleId)} title={t("checks.showPart")}>
        {moduleLabel(house, m) || t("checks.unlabelled")}
      </a>
    );
  };

  return (
    <>
      {header}
      <Workspace area="workbench" current="electrical-checks" t={t}>
        <div class="checks">
          <h1>{t("view.electricalChecks")}</h1>
          <UpdateNotice t={t} />
          <p>{t("checks.intro")}</p>
          <p class="result result--warn checks__disclaimer" role="note">
            {t("checks.disclaimer")}
          </p>

          <ul class="checks__counts" aria-label={t("checks.counts")}>
            {SEVERITIES.map((s) => (
              <li key={s} class={`checks__count checks__count--${s}`}>
                <strong>{count(s)}</strong> {t(`checks.count.${s}`, { count: count(s) })}
              </li>
            ))}
          </ul>

          <section class="checks__card" aria-labelledby="checks-supply">
            <div class="checks__supply-head">
              <h2 id="checks-supply">{t("checks.houseLoad")}</h2>
              <span class="checks__figure">
                {checks.supplyPower !== undefined
                  ? t("checks.kwOf", {
                      load: kw(checks.estimatedLoad),
                      power: kw(checks.supplyPower),
                    })
                  : t("checks.kw", { load: kw(checks.estimatedLoad) })}
              </span>
            </div>
            {checks.supplyPower !== undefined && (
              <div
                class={`checks__bar checks__bar--${level(checks.estimatedLoad / checks.supplyPower)}`}
                role="img"
                aria-label={t("checks.sharePercent", {
                  percent: share(checks.estimatedLoad, checks.supplyPower),
                })}
              >
                <span
                  style={{ width: `${String(share(checks.estimatedLoad, checks.supplyPower))}%` }}
                />
              </div>
            )}
            <p class="form-hint">
              {t("checks.houseLoadHint", { total: kw(checks.totalLoad) })}{" "}
              {checks.supply
                ? t("checks.supplyIs", {
                    phases: checks.supply.phases === 3 ? "3 ×" : "1 ×",
                    fuse: number.format(checks.supply.mainFuse),
                  })
                : t("checks.noSupply")}
            </p>
          </section>

          <section aria-labelledby="checks-findings">
            <div class="checks__findings-head">
              <h2 id="checks-findings">{t("checks.findings")}</h2>
              <label class="form-choice">
                <input
                  type="checkbox"
                  checked={showHints}
                  onChange={(e) => {
                    setShowHints(e.currentTarget.checked);
                  }}
                />
                {t("checks.showHints")}
              </label>
            </div>
            {shown.length === 0 ? (
              <p class="result result--good">{t("checks.allFine")}</p>
            ) : (
              <ul class="checks__findings">
                {shown.map((f, n) => {
                  const { title, text } = findingText(house, f, t, language);
                  const circuit = electricalOf(house).circuits.find((c) => c.id === f.circuitId);
                  return (
                    <li
                      key={`${f.rule}-${String(n)}`}
                      class={`checks__finding checks__finding--${f.severity}`}
                    >
                      <span class="checks__mark" aria-hidden="true">
                        {f.severity === "error" ? "✕" : f.severity === "warning" ? "!" : "i"}
                      </span>
                      <div>
                        <p class="checks__finding-title">
                          <span class="visually-hidden">
                            {t(`checks.severity.${f.severity}`)}:{" "}
                          </span>
                          {title} {chip(f.moduleId)}
                          {circuit && (
                            <span class="checks__circuit">{localize(circuit.name, language)}</span>
                          )}
                        </p>
                        <p>{text}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {checks.passed.length > 0 && (
            <section class="checks__passed" aria-labelledby="checks-passed">
              <h3 id="checks-passed">{t("checks.passed")}</h3>
              <ul>
                {checks.passed.map((p) => (
                  <li key={p.rule}>
                    <span class="checks__tick" aria-hidden="true">
                      ✓
                    </span>{" "}
                    {t(`checks.${p.rule}.passed` as never)}{" "}
                    {!WHOLE_HOUSE.has(p.rule) && (
                      <span class="checks__circuit">
                        · {t(`checks.passedCount.${p.rule}` as never, { count: p.count })}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="checks-loads">
            <h2 id="checks-loads">{t("checks.loads")}</h2>
            {checks.loads.length === 0 ? (
              <p class="empty">{t("checks.noLoads")}</p>
            ) : (
              <ul class="checks__card checks__loads">
                {checks.loads.map((l) => (
                  <li key={l.circuit.id} class="checks__load">
                    {chip(l.breaker?.id)}
                    <div class="checks__load-main">
                      <span>{localize(l.circuit.name, language)}</span>
                      <div
                        class={`checks__bar checks__bar--${level(l.current / l.rated)}`}
                        role="img"
                        aria-label={t("checks.sharePercent", {
                          percent: share(l.current, l.rated),
                        })}
                      >
                        <span style={{ width: `${String(share(l.current, l.rated))}%` }} />
                      </div>
                    </div>
                    <span class="checks__figure">
                      {t("checks.amps", {
                        current: number.format(l.current),
                        rated: number.format(l.rated),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="checks-how">
            <h2 id="checks-how">{t("checks.how")}</h2>
            <div class="checks__card checks__how">
              {CHECK_GROUPS.map((g) => (
                <details key={g.id}>
                  <summary>{t(`checks.group.${g.id}` as never)}</summary>
                  <p>{t(`checks.group.${g.id}.how` as never)}</p>
                </details>
              ))}
            </div>
          </section>

          <p class="checks__footnote">{t("checks.disclaimerShort")}</p>
        </div>
      </Workspace>
    </>
  );
}
