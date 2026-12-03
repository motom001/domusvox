import {
  crossAxis,
  extentArea,
  extentOutline,
  longAxis,
  type ApartmentExtent,
  type Point,
} from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import type { SetupState } from "./state.ts";

export type ExtentChoice = "whole" | "back" | "front" | "crossBack" | "crossFront" | "custom";

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The extent the person chose, or undefined for the whole floor or invalid input. */
export function chosenExtent(
  state: SetupState,
  outline: readonly Point[],
): ApartmentExtent | undefined {
  const axis = longAxis(outline);
  const choice = state.extentChoice ?? "whole";
  if (!axis || choice === "whole") return undefined;
  const half = round1(axis.length / 2);
  if (choice === "back") return { start: axis.back, from: 0, to: half };
  if (choice === "front") return { start: axis.front, from: 0, to: half };
  // The halves across the long side (#322), e.g. one wing of an L-shaped house.
  const cross = crossAxis(outline);
  if (cross && (choice === "crossBack" || choice === "crossFront")) {
    const across = round1(cross.length / 2);
    return { start: choice === "crossBack" ? cross.back : cross.front, from: 0, to: across };
  }
  const from = state.extentFrom ?? 0;
  const to = state.extentTo ?? half;
  if (!(from >= 0 && to > from && from < axis.length)) return undefined;
  return { start: axis.back, from: round1(from), to: round1(Math.min(to, axis.length)) };
}

const points = (ring: readonly Point[]) =>
  ring.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");

/**
 * Roughly where the apartment lies on its floor (#54): the whole floor, one
 * half, or a part in metres along the long side. Plain radio buttons and
 * number fields; the drawing only shows the result (Z6).
 */
export function ExtentPicker({
  t,
  language,
  outline,
  state,
  onChange,
}: {
  t: Translate;
  language: Language;
  outline: readonly Point[];
  state: SetupState;
  onChange: (change: Partial<SetupState>) => void;
}) {
  const axis = longAxis(outline);
  if (!axis) return null;
  const metres = (n: number) => n.toLocaleString(language, { maximumFractionDigits: 1 });
  const choice: ExtentChoice = state.extentChoice ?? "whole";
  const back = t(`compass.${axis.back}` as MessageKey);
  const front = t(`compass.${axis.front}` as MessageKey);
  const cross = crossAxis(outline);
  const extent = chosenExtent(state, outline);
  const invalid = choice === "custom" && !extent;
  const band = extent ? extentOutline(outline, extent) : outline;
  const area = Math.round(
    extent
      ? extentArea(outline, extent)
      : extentArea(outline, { start: axis.back, from: 0, to: axis.length }),
  );

  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const pad = 2;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const width = Math.max(...xs) - minX + pad;
  const height = Math.max(...ys) - minY + pad;

  return (
    <fieldset class="setup__choices" aria-describedby="setup-extent-length">
      <legend>{t("setup.extentQuestion")}</legend>
      <p id="setup-extent-length" class="setup__hint">
        {t("setup.extentLength", { a: back, b: front, length: metres(axis.length) })}
      </p>
      <div class="setup__extent">
        <div class="setup__extent-choices">
          {(
            [
              ["whole", t("setup.extentWhole")],
              ["back", t("setup.extentHalf", { direction: back })],
              ["front", t("setup.extentHalf", { direction: front })],
              ...(cross
                ? ([
                    [
                      "crossBack",
                      t("setup.extentHalf", {
                        direction: t(`compass.${cross.back}` as MessageKey),
                      }),
                    ],
                    [
                      "crossFront",
                      t("setup.extentHalf", {
                        direction: t(`compass.${cross.front}` as MessageKey),
                      }),
                    ],
                  ] as const)
                : []),
              ["custom", t("setup.extentCustom")],
            ] as const
          ).map(([value, label]) => (
            <label key={value} class="setup__choice">
              <input
                type="radio"
                name="setup-extent"
                checked={choice === value}
                onChange={() => {
                  onChange({ extentChoice: value });
                }}
              />
              <span>{label}</span>
            </label>
          ))}
          {choice === "custom" && (
            <div class="setup__range">
              <label class="setup__field">
                <span>{t("setup.extentFrom", { direction: back })}</span>
                <input
                  type="number"
                  min={0}
                  max={round1(axis.length)}
                  step={0.5}
                  inputMode="decimal"
                  value={state.extentFrom ?? 0}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? "setup-extent-invalid" : undefined}
                  onInput={(event) => {
                    onChange({ extentFrom: Number(event.currentTarget.value) });
                  }}
                />
              </label>
              <label class="setup__field">
                <span>{t("setup.extentTo")}</span>
                <input
                  type="number"
                  min={0}
                  max={round1(axis.length)}
                  step={0.5}
                  inputMode="decimal"
                  value={state.extentTo ?? round1(axis.length / 2)}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? "setup-extent-invalid" : undefined}
                  onInput={(event) => {
                    onChange({ extentTo: Number(event.currentTarget.value) });
                  }}
                />
              </label>
              {invalid && (
                <p id="setup-extent-invalid" class="setup__hint">
                  {t("setup.extentInvalid", { length: metres(axis.length) })}
                </p>
              )}
            </div>
          )}
          <p role="status">{t("setup.extentArea", { area })}</p>
        </div>
        <svg
          class="setup__extent-map"
          viewBox={`${minX.toFixed(2)} ${minY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}`}
          role="img"
          aria-label={t("setup.extentMapLabel")}
        >
          <polygon class="setup__extent-house" points={points(outline)} />
          {band.length >= 3 && <polygon class="setup__extent-band" points={points(band)} />}
        </svg>
      </div>
    </fieldset>
  );
}
