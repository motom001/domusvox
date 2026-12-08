import {
  BUILDING_STANDARDS,
  LOOP_MAX_LENGTH,
  LOOP_PIPES,
  LOOP_PRESSURE_LIMIT,
  applyBalance,
  loopPressureLoss,
  putManifold,
  type LoopPipe,
  heatingBalance,
  heatingOf,
  localize,
  putHeatingDesign,
  type BuildingStandard,
  type House,
} from "@domusvox/core";
import { useMemo } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { heatPartName } from "./texts.ts";

/**
 * The rough hydraulic balancing (#480): heat load per room, flow per loop of
 * each manifold and per radiator, always called a rough estimate. In the
 * Workbench the assumptions can be set and the loop flows written to the
 * manifold; in Home it is only shown.
 */
export function Balance({
  house,
  language,
  t,
  atHome,
  onSave,
}: {
  readonly house: House;
  readonly language: Language;
  readonly t: Translate;
  readonly atHome: boolean;
  /** Saves the house; the text says what changed. */
  readonly onSave: (next: House, message: string) => void;
}) {
  const balance = useMemo(() => heatingBalance(house), [house]);
  const losses = useMemo(() => loopPressureLoss(house, balance), [house, balance]);
  if (balance.rooms.length === 0) return null;
  const a = balance.assumptions;
  const design = heatingOf(house).design ?? {};
  const number = (value: number, digits = 0) =>
    new Intl.NumberFormat(language, {
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    }).format(value);
  const roomName = (id: string) =>
    localize(house.apartment.rooms.find((r) => r.id === id)?.name ?? id, language);
  const name = (id: string) => heatPartName(house, id, language, t);
  const radiators = balance.rooms.flatMap((r) =>
    r.emitters.filter((e) => e.kind === "radiator" || e.kind === "electric"),
  );
  const short = balance.rooms.filter((r) => r.short > 0);
  const setFlows = balance.manifolds.some((m) =>
    m.outlets.some((o) => {
      const set = heatingOf(house)
        .manifolds.find((x) => x.id === m.id)
        ?.outlets.find((x) => x.number === o.outlet)?.flow;
      return set !== o.flow;
    }),
  );

  return (
    <section class="fuse-box__legend" aria-labelledby="heating-balance">
      <h2 id="heating-balance">{t("heating.balance")}</h2>
      <p class="note">{t("heating.balance.rough")}</p>

      {atHome ? (
        <p>
          {t("heating.balance.assumptions", {
            standard: t(`heating.standard.${a.standard}`),
            outside: number(a.outsideTemperature),
          })}
          {a.standardFromYear !== undefined &&
            ` ${t("heating.balance.fromYear", { year: a.standardFromYear })}`}
          {(a.standardAssumed || a.outsideAssumed) && ` ${t("heating.balance.assumed")}`}
        </p>
      ) : (
        <div class="fuse-box__bar">
          <label class="fuse-box__field">
            {t("heating.standardField")}
            <select
              value={design.standard ?? ""}
              onChange={(e) => {
                const value = e.currentTarget.value as BuildingStandard | "";
                const rest = Object.fromEntries(
                  Object.entries(design).filter(([k]) => k !== "standard"),
                ) as typeof design;
                onSave(
                  putHeatingDesign(house, value === "" ? rest : { ...rest, standard: value }),
                  t("heating.balance.saved"),
                );
              }}
            >
              <option value="">
                {a.standardFromYear === undefined
                  ? t("heating.standard.unknown", {
                      standard: t(`heating.standard.${a.standard}`),
                    })
                  : t("heating.standard.fromYear", {
                      standard: t(`heating.standard.${a.standard}`),
                      year: a.standardFromYear,
                    })}
              </option>
              {BUILDING_STANDARDS.map((s) => (
                <option key={s} value={s}>
                  {t(`heating.standard.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <label class="fuse-box__field">
            {t("heating.outsideField")}
            <input
              type="number"
              min={-30}
              max={10}
              step={1}
              value={a.outsideTemperature}
              onChange={(e) => {
                const value = e.currentTarget.valueAsNumber;
                if (!Number.isFinite(value) || value < -30 || value > 10) return;
                onSave(
                  putHeatingDesign(house, { ...design, outsideTemperature: value }),
                  t("heating.balance.saved"),
                );
              }}
            />
          </label>
        </div>
      )}

      <table>
        <caption>{t("heating.balance.rooms", { watts: number(balance.load) })}</caption>
        <thead>
          <tr>
            <th scope="col">{t("heating.room")}</th>
            <th scope="col">{t("heating.balance.area")}</th>
            <th scope="col">{t("heating.balance.inside")}</th>
            <th scope="col">{t("heating.balance.load")}</th>
          </tr>
        </thead>
        <tbody>
          {balance.rooms.map((r) => (
            <tr key={r.roomId}>
              <td>{roomName(r.roomId)}</td>
              <td>{t("heating.balance.squareMetres", { m2: number(r.area, 1) })}</td>
              <td>{t("heating.balance.celsius", { c: number(r.insideTemperature) })}</td>
              <td>{t("heating.balance.watts", { w: number(r.load) })}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {balance.manifolds
        .filter((m) => m.outlets.length > 0)
        .map((m) => (
          <table key={m.id}>
            <caption>
              {t("heating.balance.manifold", {
                manifold: name(m.id),
                flow: number(m.flow, 1),
              })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("heating.loop")}</th>
                <th scope="col">{t("heating.heats")}</th>
                <th scope="col">{t("heating.balance.load")}</th>
                <th scope="col">{t("heating.balance.flow")}</th>
                <th scope="col">{t("heating.balance.set")}</th>
                <th scope="col">{t("heating.loss.pressure")}</th>
              </tr>
            </thead>
            <tbody>
              {m.outlets.map((o) => {
                const set = heatingOf(house)
                  .manifolds.find((x) => x.id === m.id)
                  ?.outlets.find((x) => x.number === o.outlet)?.flow;
                const loss = losses
                  .find((x) => x.id === m.id)
                  ?.loops.find((x) => x.outlet === o.outlet)?.pressure;
                return (
                  <tr key={o.id}>
                    <td>{o.outlet}</td>
                    <td>{roomName(o.roomId)}</td>
                    <td>{t("heating.balance.watts", { w: number(o.load) })}</td>
                    <td>{t("heating.balance.perMinute", { l: number(o.flow ?? 0, 1) })}</td>
                    <td>
                      {set === undefined
                        ? "–"
                        : t("heating.balance.perMinute", { l: number(set, 1) })}
                    </td>
                    <td>
                      {loss === undefined ? "–" : t("heating.loss.kpa", { kpa: number(loss, 1) })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ))}

      {losses
        .filter((l) => l.loops.length > 0)
        .map((l) => (
          <div key={`loss-${l.id}`}>
            <p>
              {l.limiting === undefined
                ? t("heating.loss.unknown", { manifold: name(l.id) })
                : t(l.tooHigh ? "heating.loss.limitingHigh" : "heating.loss.limiting", {
                    manifold: name(l.id),
                    loop: l.limiting,
                    kpa: number(l.pressure ?? 0, 1),
                    mbar: number((l.pressure ?? 0) * 10),
                    limit: LOOP_PRESSURE_LIMIT,
                  })}{" "}
              {l.pipeAssumed && t("heating.loss.pipeAssumed")}
            </p>
            {l.loops
              .filter((x) => x.tooLong)
              .map((x) => (
                <p key={x.outlet}>
                  {t("heating.loss.tooLong", {
                    loop: x.outlet,
                    length: number(x.length ?? 0),
                    max: LOOP_MAX_LENGTH[l.pipe],
                  })}
                </p>
              ))}
            {!atHome && (
              <label class="fuse-box__field">
                {t("heating.loss.pipeOf", { manifold: name(l.id) })}
                <select
                  value={l.pipeAssumed ? "" : l.pipe}
                  onChange={(e) => {
                    const m = heatingOf(house).manifolds.find((x) => x.id === l.id);
                    if (!m) return;
                    const value = e.currentTarget.value as LoopPipe | "";
                    const rest = Object.fromEntries(
                      Object.entries(m).filter(([k]) => k !== "pipe"),
                    ) as typeof m;
                    onSave(
                      putManifold(house, value === "" ? rest : { ...rest, pipe: value }),
                      t("heating.loss.pipeSaved"),
                    );
                  }}
                >
                  <option value="">{t("heating.loss.pipeUnknown")}</option>
                  {LOOP_PIPES.map((p) => (
                    <option key={p} value={p}>
                      {t("heating.loss.pipeValue", { pipe: p.replace("x", " × ") })}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        ))}

      {radiators.length > 0 && (
        <table>
          <caption>{t("heating.balance.radiators", { kpa: a.valvePressure })}</caption>
          <thead>
            <tr>
              <th scope="col">{t("heating.balance.radiator")}</th>
              <th scope="col">{t("heating.balance.load")}</th>
              <th scope="col">{t("heating.balance.flow")}</th>
              <th scope="col">{t("heating.balance.kv")}</th>
            </tr>
          </thead>
          <tbody>
            {radiators.map((r) => (
              <tr key={r.id}>
                <td>{name(r.id)}</td>
                <td>{t("heating.balance.watts", { w: number(r.load) })}</td>
                <td>
                  {r.kind === "electric"
                    ? t("heating.balance.electric")
                    : t("heating.balance.perHour", { l: number(r.flowPerHour ?? 0) })}
                </td>
                <td>{r.kv === undefined ? "–" : number(r.kv, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <ul>
        {balance.sources.map((s) => (
          <li key={s.id}>
            {s.power === undefined
              ? t("heating.balance.sourceNoPower", {
                  source: name(s.id),
                  kw: number(s.load / 1000, 1),
                })
              : t(s.tooSmall ? "heating.balance.sourceTooSmall" : "heating.balance.source", {
                  source: name(s.id),
                  kw: number(s.load / 1000, 1),
                  power: number(s.power / 1000, 1),
                })}
          </li>
        ))}
        {short.map((r) => (
          <li key={r.roomId}>
            {t("heating.balance.short", { room: roomName(r.roomId), w: number(r.short) })}
          </li>
        ))}
        {balance.rooms
          .filter((r) => r.stove)
          .map((r) => (
            <li key={`stove-${r.roomId}`}>
              {t("heating.balance.stove", { room: roomName(r.roomId) })}
            </li>
          ))}
      </ul>

      {!atHome && balance.manifolds.length > 0 && (
        <div class="fuse-box__bar">
          <button
            type="button"
            disabled={!setFlows}
            onClick={() => {
              onSave(applyBalance(house, balance), t("heating.balance.applied"));
            }}
          >
            {t("heating.balance.apply")}
          </button>
        </div>
      )}
    </section>
  );
}
