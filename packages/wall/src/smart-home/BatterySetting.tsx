import { BATTERY_LOW_AT, BATTERY_LOW_RANGE, type House } from "@domusvox/core";
import type { Translate } from "../i18n/index.ts";

/**
 * When a battery counts as weak (#735), for devices whose system has no
 * "battery low" of its own: one short number in percent, 20 if left alone.
 */
export function BatterySetting({
  house,
  t,
  onSave,
}: {
  readonly house: House;
  readonly t: Translate;
  readonly onSave: (house: House) => void;
}) {
  const value = house.household.batteryLowAt;
  return (
    <label class="form-field smart-home__battery">
      {t("smart.batteryLowAt")}
      <input
        class="form-short"
        type="number"
        inputMode="numeric"
        min={BATTERY_LOW_RANGE.min}
        max={BATTERY_LOW_RANGE.max}
        step={1}
        placeholder={String(BATTERY_LOW_AT)}
        value={value === undefined ? "" : String(value)}
        aria-describedby="battery-low-hint"
        onChange={(e) => {
          const n = Math.round(Number.parseFloat(e.currentTarget.value));
          const household = { ...house.household };
          if (Number.isFinite(n) && n !== BATTERY_LOW_AT) {
            household.batteryLowAt = Math.min(
              BATTERY_LOW_RANGE.max,
              Math.max(BATTERY_LOW_RANGE.min, n),
            );
          } else {
            delete household.batteryLowAt;
          }
          onSave({ ...house, household });
        }}
      />
      <span id="battery-low-hint" class="form-hint">
        {t("smart.batteryLowHint", { percent: BATTERY_LOW_AT })}
      </span>
    </label>
  );
}
