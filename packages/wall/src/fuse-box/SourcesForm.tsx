import {
  electricalOf,
  localize,
  newElectricalId,
  putSource,
  removeSource,
  sourcesOf,
  type House,
  type PowerSource,
  type SourceKind,
} from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { moduleText } from "./texts.ts";

/** Takes a key off a source, for a field that was emptied. */
const without = (source: PowerSource, key: keyof PowerSource): PowerSource =>
  Object.fromEntries(Object.entries(source).filter(([k]) => k !== key)) as unknown as PowerSource;

/** A number field in another unit than stored (kWp → Wp); empty takes the value off. */
function NumberField({
  id,
  label,
  hint,
  value,
  factor,
  onValue,
}: {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly value: number | undefined;
  readonly factor: number;
  readonly onValue: (value: number | undefined) => void;
}) {
  return (
    <label class="form-field">
      {label}
      <input
        class="form-short"
        type="number"
        inputMode="decimal"
        min={0}
        step={0.1}
        value={value === undefined ? "" : String(value / factor)}
        {...(hint && { "aria-describedby": `${id}-hint` })}
        onChange={(e) => {
          const n = Number.parseFloat(e.currentTarget.value.replace(",", "."));
          onValue(Number.isFinite(n) && n > 0 ? Math.round(n * factor) : undefined);
        }}
      />
      {hint && (
        <span id={`${id}-hint`} class="form-hint">
          {hint}
        </span>
      )}
    </label>
  );
}

/**
 * The grid connection, the solar system and the battery (#658): what they
 * are, where in the box they join, and which smart home device measures them,
 * so the single-line diagram can show which way the power flows.
 */
export function SourcesForm({
  house,
  language,
  t,
  onHouse,
}: {
  readonly house: House;
  readonly language: Language;
  readonly t: Translate;
  readonly onHouse: (house: House) => void;
}) {
  const sources = sourcesOf(house);
  const modules = electricalOf(house).modules.filter((m) => m.kind !== "blank");
  const meters = house.household.devices.filter((d) => d.kind === "power");
  const set = (source: PowerSource) => {
    onHouse(putSource(house, source));
  };
  const add = (kind: SourceKind) => {
    const id = newElectricalId(house, "source");
    // The grid comes in through the first meter or main switch, if there is one.
    const feed =
      kind === "grid"
        ? (modules.find((m) => m.kind === "meter") ?? modules.find((m) => m.kind === "main_switch"))
        : undefined;
    set({ id, kind, ...(feed && { connectedTo: feed.id }) });
  };

  return (
    <details class="fuse-box__recognize line-diagram__sources">
      <summary>{t("fuse.sources.title")}</summary>
      <p class="note">{t("fuse.sources.intro")}</p>
      {sources.map((source) => {
        const base = `source-${source.id}`;
        return (
          <fieldset key={source.id} class="line-diagram__source-card">
            <legend>{t(`fuse.flow.source.${source.kind}` as MessageKey)}</legend>
            <div class="form-grid">
              <label class="form-field">
                {t("fuse.sources.name")}
                <input
                  value={source.name ? localize(source.name, language) : ""}
                  onChange={(e) => {
                    const name = e.currentTarget.value.trim();
                    set(name ? { ...source, name: { [language]: name } } : without(source, "name"));
                  }}
                />
              </label>
              <label class="form-field">
                {t("fuse.sources.connectedTo")}
                <select
                  value={source.connectedTo ?? ""}
                  aria-describedby={`${base}-joins-hint`}
                  onChange={(e) => {
                    const v = e.currentTarget.value;
                    set(v ? { ...source, connectedTo: v } : without(source, "connectedTo"));
                  }}
                >
                  <option value="">{t("fuse.sources.notSaid")}</option>
                  {modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {moduleText(house, m, t, language)}
                    </option>
                  ))}
                </select>
                <span id={`${base}-joins-hint`} class="form-hint">
                  {t(`fuse.sources.connectedHint.${source.kind}` as MessageKey)}
                </span>
              </label>
            </div>
            {source.kind !== "grid" && (
              <div class="form-grid form-grid--short">
                {source.kind === "solar" ? (
                  <NumberField
                    id={`${base}-peak`}
                    label={t("fuse.sources.peak")}
                    hint={t("fuse.sources.peakHint")}
                    value={source.peakPower}
                    factor={1000}
                    onValue={(v) => {
                      set(v ? { ...source, peakPower: v } : without(source, "peakPower"));
                    }}
                  />
                ) : (
                  <>
                    <NumberField
                      id={`${base}-capacity`}
                      label={t("fuse.sources.capacity")}
                      value={source.capacity}
                      factor={1000}
                      onValue={(v) => {
                        set(v ? { ...source, capacity: v } : without(source, "capacity"));
                      }}
                    />
                    <NumberField
                      id={`${base}-power`}
                      label={t("fuse.sources.maxPower")}
                      value={source.maxPower}
                      factor={1000}
                      onValue={(v) => {
                        set(v ? { ...source, maxPower: v } : without(source, "maxPower"));
                      }}
                    />
                  </>
                )}
              </div>
            )}
            <div class="form-grid">
              <label class="form-field">
                {t("fuse.sources.meter")}
                <select
                  value={source.measuredBy ?? ""}
                  aria-describedby={`${base}-meter-hint`}
                  onChange={(e) => {
                    const v = e.currentTarget.value;
                    set(v ? { ...source, measuredBy: v } : without(source, "measuredBy"));
                  }}
                >
                  <option value="">
                    {meters.length > 0 ? t("fuse.sources.noMeter") : t("fuse.sources.noMeters")}
                  </option>
                  {meters.map((d) => (
                    <option key={d.id} value={d.id}>
                      {localize(d.name, language)}
                    </option>
                  ))}
                </select>
                <span id={`${base}-meter-hint`} class="form-hint">
                  {t(`fuse.sources.meterHint.${source.kind}` as MessageKey)}
                </span>
              </label>
            </div>
            {source.measuredBy && (
              <label class="form-choice">
                <input
                  type="checkbox"
                  checked={source.reversed === true}
                  onChange={(e) => {
                    set(
                      e.currentTarget.checked
                        ? { ...source, reversed: true }
                        : without(source, "reversed"),
                    );
                  }}
                />
                {t("fuse.sources.reversed")}
              </label>
            )}
            <div class="fuse-box__actions">
              <button
                type="button"
                onClick={() => {
                  onHouse(removeSource(house, source.id));
                }}
              >
                {t("fuse.sources.remove")}
              </button>
            </div>
          </fieldset>
        );
      })}
      <div class="fuse-box__actions">
        {!sources.some((s) => s.kind === "grid") && (
          <button
            type="button"
            onClick={() => {
              add("grid");
            }}
          >
            {t("fuse.sources.addGrid")}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            add("solar");
          }}
        >
          {t("fuse.sources.addSolar")}
        </button>
        <button
          type="button"
          onClick={() => {
            add("battery");
          }}
        >
          {t("fuse.sources.addBattery")}
        </button>
      </div>
    </details>
  );
}
