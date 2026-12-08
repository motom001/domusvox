import {
  roomMould,
  type ClimateHistory,
  type DeviceStates,
  type House,
  type MouldSpot,
  type RoomMould,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";

/** Furniture words the texts know; anything else is "furniture". */
const THINGS = {
  storage: "mould.thing.storage",
  bed: "mould.thing.bed",
  sofa: "mould.thing.sofa",
  refrigerator: "mould.thing.refrigerator",
  table: "mould.thing.table",
} as const;
const thingKey = (category: string) =>
  Object.hasOwn(THINGS, category) ? THINGS[category as keyof typeof THINGS] : "mould.thing.other";

function number(value: number, language: Language, digits = 0): string {
  return value.toLocaleString(language, { maximumFractionDigits: digits });
}

function spotText(spot: MouldSpot, language: Language, t: Translate): string {
  const values = {
    celsius: number(spot.surfaceCelsius, language),
    humidity: spot.surfaceHumidity,
  };
  if (!spot.furniture) return t("mould.free", values);
  return t("mould.behind", { ...values, thing: t(thingKey(spot.furniture.category)) });
}

function basisText(basis: RoomMould["basis"], language: Language, t: Translate): string {
  const wall =
    basis.uSource === "wall"
      ? t("mould.basis.uWall", { u: number(basis.uValue, language, 2) })
      : basis.uSource === "layers"
        ? t("mould.basis.uLayers", { u: number(basis.uValue, language, 2) })
        : t("mould.basis.uYear", { u: number(basis.uValue, language, 2), year: basis.year ?? "" });
  const humidity = t(`mould.basis.humidity.${basis.humiditySource}`, {
    humidity: basis.humidity,
  });
  return t("mould.basis.text", {
    outside: number(basis.outsideCelsius, language),
    outsideFrom: t(basis.outsideMeasured ? "mould.basis.measured" : "mould.basis.assumed"),
    inside: number(basis.insideCelsius, language),
    insideFrom: t(basis.insideMeasured ? "mould.basis.measured" : "mould.basis.assumed"),
    wall,
    humidity,
  });
}

/**
 * Cold outside walls of a room (#485): where mould may grow, behind which
 * piece of furniture, and what helps. Calm: a warn tag, no blinking, and
 * always what the estimate is based on.
 */
export function MouldSection({
  house,
  states,
  history,
  roomId,
  language,
  t,
}: {
  readonly house: House;
  readonly states: DeviceStates;
  readonly history?: ClimateHistory | undefined;
  readonly roomId: string;
  readonly language: Language;
  readonly t: Translate;
}) {
  const result = roomMould(house, states, roomId, history ? { history } : {});
  if (!result) return null;
  const direct = result.spots.some((s) => s.cover === "direct");
  const gap = !direct && result.spots.some((s) => s.cover === "gap");
  const free = result.spots.some((s) => !s.furniture);
  return (
    <section class="mould-section" aria-labelledby={`mould-${roomId}`}>
      <h3 id={`mould-${roomId}`}>{t("mould.heading")}</h3>
      {result.spots.length === 0 ? (
        <p>{t("mould.nothing")}</p>
      ) : (
        <ul class="mould-section__spots">
          {result.spots.map((spot, i) => (
            <li key={`${spot.furniture?.id ?? "wall"}-${String(i)}`}>
              <span class={`tag ${spot.level === "risk" ? "tag--warn" : ""}`}>
                {t(spot.level === "risk" ? "mould.level.risk" : "mould.level.watch")}
              </span>{" "}
              {spotText(spot, language, t)}
            </li>
          ))}
        </ul>
      )}
      {direct && <p>{t("mould.advice.furniture")}</p>}
      {gap && <p>{t("mould.advice.gap")}</p>}
      {free && <p>{t("mould.advice.air")}</p>}
      <p class="mould-section__note">{basisText(result.basis, language, t)}</p>
    </section>
  );
}
