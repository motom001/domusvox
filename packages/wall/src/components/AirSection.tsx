import {
  airPaths,
  exchangeMinutes,
  openingsAir,
  type DeviceStates,
  type House,
  type Openness,
  type TriedStates,
} from "@domusvox/core";
import type { Translate } from "../i18n/index.ts";

/** Trying out doors and windows (#484): tapped states that never move a real window. */
export interface AirTrial {
  readonly trying: boolean;
  readonly tried: TriedStates;
  readonly onTrying: (trying: boolean) => void;
  readonly onTry: (openingId: string, state: Openness | undefined) => void;
}

const minutes = (range: readonly [number, number], t: Translate) =>
  t("air.minutes", { from: range[0], to: range[1] });

/**
 * Air in one room (#484): whether it gets fresh air, how long a change of air
 * takes, tilted compared with wide open, and trying out doors and windows.
 * Every number is a rough estimate and says so.
 */
export function AirSection(props: {
  readonly house: House;
  readonly roomId: string;
  readonly states: DeviceStates;
  readonly t: Translate;
  readonly trial: AirTrial;
}) {
  const { house, roomId, states, t, trial } = props;
  const tried = trial.trying ? trial.tried : new Map<string, Openness>();
  const air = airPaths(house, states, tried).find((r) => r.roomId === roomId);
  const openings = openingsAir(house, states, tried).filter((o) =>
    o.opening.roomIds.includes(roomId),
  );
  const windows = openings.filter((o) => o.opening.kind === "window");
  if (!air || openings.length === 0) return null;

  const status =
    air.status === "none"
      ? t("air.none")
      : t(air.status === "cross" ? "air.cross" : air.direct ? "air.aired" : "air.throughDoor", {
          minutes: air.mode ? minutes(exchangeMinutes(air.mode), t) : "",
        });

  return (
    <section class="air-section" aria-labelledby={`air-${roomId}`}>
      <h3 id={`air-${roomId}`}>{t("air.heading")}</h3>
      <div class="segmented" role="group" aria-label={t("air.mode")}>
        {[false, true].map((trying) => (
          <button
            key={String(trying)}
            type="button"
            aria-pressed={trial.trying === trying}
            onClick={() => {
              trial.onTrying(trying);
            }}
          >
            {trying ? t("air.tryOut") : t("air.nowMode")}
          </button>
        ))}
      </div>
      <p class={`air-section__status air-section__status--${air.status}`}>{status}</p>
      {windows.length > 0 && (
        <p class="air-section__compare">
          {t("air.compare", {
            tilted: minutes(exchangeMinutes("tilted"), t),
            open: minutes(exchangeMinutes("open"), t),
          })}
        </p>
      )}
      {trial.trying && (
        <ul class="air-section__openings">
          {openings.map((o) => {
            const choices: Openness[] =
              o.opening.kind === "window" ? ["closed", "tilted", "open"] : ["closed", "open"];
            const name = t(o.opening.kind === "window" ? "air.window" : "air.door");
            return (
              <li key={o.opening.id}>
                <div class="segmented" role="group" aria-label={name}>
                  <span class="segmented__title">{name}</span>
                  {choices.map((state) => (
                    <button
                      key={state}
                      type="button"
                      aria-pressed={o.state === state}
                      onClick={() => {
                        trial.onTry(o.opening.id, state);
                      }}
                    >
                      {t(`air.state.${state}`)}
                    </button>
                  ))}
                </div>
                {o.source === "tried" && <span class="tag">{t("air.tried")}</span>}
                {o.source === "unknown" && <span class="tag">{t("air.unknown")}</span>}
              </li>
            );
          })}
        </ul>
      )}
      <p class="air-section__note">{t("air.estimate")}</p>
    </section>
  );
}
