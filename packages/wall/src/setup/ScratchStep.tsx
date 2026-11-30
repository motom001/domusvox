import type { ComponentChildren } from "preact";
import { MAIN_DIRECTIONS, SCRATCH_LIMITS, type MainDirection } from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import type { SetupState } from "./state.ts";

/**
 * "Start from scratch" (#78): the house from a few answers instead of an
 * address and map data. Questions, not a drawing, so it works the same with
 * a screen reader; nothing is sent anywhere.
 */
export function ScratchStep({
  t,
  language,
  state,
  onChange,
  onConfirm,
  children,
}: {
  t: Translate;
  language: Language;
  state: SetupState;
  onChange: (change: Partial<SetupState>) => void;
  onConfirm: () => void;
  /** Further questions about the house, such as the roof and the floors. */
  children?: ComponentChildren;
}) {
  const scratch = state.scratch ?? { front: 10, depth: 12 };
  const setSize = (key: "front" | "depth", value: string) => {
    const n = Number(value);
    if (Number.isFinite(n) && n >= SCRATCH_LIMITS.min && n <= SCRATCH_LIMITS.max) {
      onChange({ scratch: { ...scratch, [key]: n } });
    }
  };
  const area = Math.round(scratch.front * scratch.depth);

  return (
    <>
      <p>{t("setup.scratchQuestions")}</p>
      <section class="setup__facts" aria-labelledby="setup-scratch-size">
        <h3 id="setup-scratch-size">{t("setup.scratchSize")}</h3>
        <label class="setup__field">
          <span>{t("setup.scratchFront")}</span>
          <input
            type="number"
            min={SCRATCH_LIMITS.min}
            max={SCRATCH_LIMITS.max}
            step={0.5}
            inputMode="decimal"
            value={scratch.front}
            onInput={(event) => {
              setSize("front", event.currentTarget.value);
            }}
          />
        </label>
        <label class="setup__field">
          <span>{t("setup.scratchDepth")}</span>
          <input
            type="number"
            min={SCRATCH_LIMITS.min}
            max={SCRATCH_LIMITS.max}
            step={0.5}
            inputMode="decimal"
            value={scratch.depth}
            aria-describedby="setup-scratch-hint"
            onInput={(event) => {
              setSize("depth", event.currentTarget.value);
            }}
          />
        </label>
        <p id="setup-scratch-hint" class="setup__hint">
          {t("setup.scratchSizeHint", { area: area.toLocaleString(language) })}
        </p>
      </section>

      <fieldset class="setup__choices">
        <legend>{t("setup.scratchStreet")}</legend>
        {[...MAIN_DIRECTIONS, undefined].map((direction) => (
          <label key={direction ?? "unknown"} class="setup__choice">
            <input
              type="radio"
              name="setup-scratch-street"
              checked={scratch.street === direction}
              onChange={() => {
                onChange({
                  scratch: { ...scratch, street: direction satisfies MainDirection | undefined },
                });
              }}
            />
            <span>
              {direction
                ? t("setup.scratchFacing", {
                    direction: t(`compass.${direction}` as MessageKey),
                  })
                : t("setup.scratchStreetUnknown")}
            </span>
          </label>
        ))}
      </fieldset>

      <label class="setup__field">
        <span>{t("setup.factFloors")}</span>
        <input
          type="number"
          min={1}
          max={60}
          inputMode="numeric"
          value={state.levels ?? 1}
          onInput={(event) => {
            const n = Math.round(Number(event.currentTarget.value));
            if (Number.isFinite(n) && n >= 1 && n <= 60) onChange({ levels: n });
          }}
        />
      </label>
      <label class="setup__check">
        <input
          type="checkbox"
          checked={state.basement ?? false}
          onChange={(event) => {
            onChange({ basement: event.currentTarget.checked });
          }}
        />
        <span>{t("setup.basement")}</span>
      </label>

      {children}

      <p class="setup__hint">{t("setup.scratchLater")}</p>
      <button type="button" class="setup__primary" onClick={onConfirm}>
        {t("setup.scratchConfirm")}
      </button>
    </>
  );
}
