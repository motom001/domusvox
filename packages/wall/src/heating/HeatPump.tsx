import {
  FLOW_STEPS,
  HEAT_PUMP_GOOD,
  HEAT_PUMP_POSSIBLE,
  RADIATOR_TYPES,
  heatPumpReadiness,
  heatingOf,
  localize,
  putHeatingDesign,
  type House,
  type RadiatorSpec,
  type RadiatorType,
} from "@domusvox/core";
import { useMemo } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { heatPartName } from "./texts.ts";

/** A copy without one key. */
const omit = <T extends object>(item: T, key: keyof T): T =>
  Object.fromEntries(Object.entries(item).filter(([k]) => k !== key)) as T;

/** The flow temperatures shown as columns: what heat pumps are usually set to. */
const SHOWN = [55, 45, 35] as const;

/**
 * Ready for a heat pump? (#566): one sentence per room for Mara, a table for
 * Ben, the room that decides the lowest flow temperature and the radiator to
 * swap first, named in words. In the Workbench the type or the maker's rated
 * output of each radiator can be set; in Home it is only shown.
 */
export function HeatPump({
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
  readonly onSave: (next: House, message: string) => void;
}) {
  const ready = useMemo(() => heatPumpReadiness(house), [house]);
  if (ready.rooms.length === 0) return null;
  const number = (value: number) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(value);
  const roomName = (id: string) =>
    localize(house.apartment.rooms.find((r) => r.id === id)?.name ?? id, language);
  const name = (id: string) => heatPartName(house, id, language, t);
  const design = heatingOf(house).design ?? {};
  const radiators = ready.rooms.flatMap((r) => r.radiators);
  const verdict = (flow: number | undefined) =>
    flow === undefined
      ? "tooHot"
      : flow <= HEAT_PUMP_GOOD
        ? "good"
        : flow <= HEAT_PUMP_POSSIBLE
          ? "possible"
          : "hard";

  const saveSpec = (id: string, spec: RadiatorSpec) => {
    const others = omit(design.radiators ?? {}, id);
    const radiators = Object.keys(spec).length > 0 ? { ...others, [id]: spec } : others;
    const rest = omit(design, "radiators");
    onSave(
      putHeatingDesign(house, Object.keys(radiators).length > 0 ? { ...rest, radiators } : rest),
      t("heating.heatPump.saved", { radiator: name(id) }),
    );
  };

  return (
    <section class="fuse-box__legend" aria-labelledby="heating-heat-pump">
      <h2 id="heating-heat-pump">{t("heating.heatPump")}</h2>
      <p class="note">{t("heating.heatPump.rough")}</p>
      <p>
        <strong>
          {ready.lowestFlow === undefined
            ? t("heating.heatPump.house.tooHot", {
                rooms: ready.deciding.map(roomName).join(", "),
              })
            : t(`heating.heatPump.house.${verdict(ready.lowestFlow)}`, {
                flow: ready.lowestFlow,
                rooms: ready.deciding.map(roomName).join(", "),
              })}
        </strong>
      </p>

      <ul>
        {ready.rooms.map((r) => (
          <li key={r.roomId}>
            {r.lowestFlow === undefined
              ? t("heating.heatPump.room.tooHot", { room: roomName(r.roomId) })
              : t(
                  r.lowestFlow <= HEAT_PUMP_GOOD
                    ? "heating.heatPump.room"
                    : "heating.heatPump.room.needs",
                  { room: roomName(r.roomId), flow: r.lowestFlow },
                )}
            {r.bottleneck !== undefined &&
              verdict(r.lowestFlow) !== "good" &&
              ` ${t("heating.heatPump.swap", { radiator: name(r.bottleneck) })}`}
          </li>
        ))}
      </ul>

      <table>
        <caption>{t("heating.heatPump.table")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("heating.room")}</th>
            <th scope="col">{t("heating.balance.load")}</th>
            {SHOWN.map((flow) => (
              <th key={flow} scope="col">
                {t("heating.heatPump.at", { flow })}
              </th>
            ))}
            <th scope="col">{t("heating.heatPump.lowest")}</th>
          </tr>
        </thead>
        <tbody>
          {ready.rooms.map((r) => (
            <tr key={r.roomId}>
              <th scope="row">{roomName(r.roomId)}</th>
              <td>{t("heating.balance.watts", { w: number(r.load) })}</td>
              {SHOWN.map((flow) => {
                const watts = r.output[FLOW_STEPS.indexOf(flow)] ?? 0;
                return (
                  <td key={flow}>
                    {t("heating.balance.watts", { w: number(watts) })}{" "}
                    {watts >= r.load ? t("heating.heatPump.enough") : t("heating.heatPump.short")}
                  </td>
                );
              })}
              <td>
                {r.lowestFlow === undefined
                  ? t("heating.heatPump.above")
                  : t("heating.balance.celsius", { c: r.lowestFlow })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {radiators.length > 0 && (
        <table>
          <caption>{t("heating.heatPump.radiators")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("heating.balance.radiator")}</th>
              <th scope="col">{t("heating.heatPump.size")}</th>
              <th scope="col">{t("heating.heatPump.type")}</th>
              <th scope="col">{t("heating.heatPump.rated")}</th>
            </tr>
          </thead>
          <tbody>
            {radiators.map((x) => {
              const spec = design.radiators?.[x.id] ?? {};
              return (
                <tr key={x.id}>
                  <th scope="row">{name(x.id)}</th>
                  <td>
                    {t("heating.heatPump.sizeValue", {
                      length: number(x.length * 100),
                      height: number(x.height * 100),
                    })}
                  </td>
                  <td>
                    {atHome ? (
                      `${t(`heating.radiatorType.${x.type}`)}${x.typeAssumed ? ` ${t("heating.heatPump.assumed")}` : ""}`
                    ) : (
                      <select
                        aria-label={t("heating.heatPump.typeOf", { radiator: name(x.id) })}
                        value={spec.type ?? ""}
                        onChange={(e) => {
                          const value = e.currentTarget.value as RadiatorType | "";
                          const rest = omit(spec, "type");
                          saveSpec(x.id, value === "" ? rest : { ...rest, type: value });
                        }}
                      >
                        <option value="">
                          {t("heating.heatPump.typeUnknown", {
                            type: t(`heating.radiatorType.${x.type}`),
                          })}
                        </option>
                        {RADIATOR_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {t(`heating.radiatorType.${type}`)}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>
                    {atHome ? (
                      `${t("heating.balance.watts", { w: number(x.rated) })}${x.ratedKnown ? "" : ` ${t("heating.heatPump.estimated")}`}`
                    ) : (
                      <input
                        type="number"
                        min={50}
                        max={20000}
                        step={10}
                        aria-label={t("heating.heatPump.ratedOf", { radiator: name(x.id) })}
                        placeholder={number(x.rated)}
                        value={spec.power ?? ""}
                        onChange={(e) => {
                          const value = e.currentTarget.valueAsNumber;
                          const rest = omit(spec, "power");
                          if (e.currentTarget.value === "") {
                            saveSpec(x.id, rest);
                            return;
                          }
                          if (!Number.isFinite(value) || value <= 0 || value > 20000) return;
                          saveSpec(x.id, { ...rest, power: value });
                        }}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
