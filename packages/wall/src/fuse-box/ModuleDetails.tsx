import {
  CHARACTERISTICS,
  CURVE_KINDS,
  MODULE_KINDS,
  RCD_TYPES,
  RESIDUAL_KINDS,
  electricalOf,
  fits,
  localize,
  moduleLabel,
  type BoardModule,
  type Characteristic,
  type House,
  type ModuleKind,
  type RcdType,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { kindName, moduleText } from "./texts.ts";

export interface ModuleDetailsProps {
  readonly house: House;
  readonly module: BoardModule;
  readonly language: Language;
  readonly t: Translate;
  readonly onChange: (module: BoardModule) => void;
  readonly onMove: () => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}

/** Leaves out a key whose value was cleared, so nothing empty is kept. */
function withValue<K extends keyof BoardModule>(
  module: BoardModule,
  key: K,
  value: BoardModule[K] | undefined,
): BoardModule {
  const next = Object.fromEntries(Object.entries(module).filter(([k]) => k !== key));
  if (value !== undefined && value !== "") next[key] = value;
  return next as unknown as BoardModule;
}

const numberOrUndefined = (text: string): number | undefined => {
  const n = Number(text.replace(",", "."));
  return text.trim() !== "" && Number.isFinite(n) && n > 0 ? n : undefined;
};

/**
 * What a module is and what it is for: label, name, kind, rated current,
 * curve, poles, residual current, and the module in front of it (#440).
 * Every value is optional; what nobody knows stays empty.
 */
export function ModuleDetails({
  house,
  module,
  language,
  t,
  onChange,
  onMove,
  onRemove,
  onClose,
}: ModuleDetailsProps) {
  const counted = moduleLabel(house, withValue(module, "label", undefined));
  const upstream = electricalOf(house).modules.filter(
    (m) =>
      m.id !== module.id &&
      (RESIDUAL_KINDS.has(m.kind) || m.kind === "main_switch" || m.kind === "mcb"),
  );
  const set = <K extends keyof BoardModule>(key: K, value: BoardModule[K] | undefined) => {
    onChange(withValue(module, key, value));
  };

  return (
    <section class="fuse-box__details" aria-labelledby="fuse-details">
      <div class="fuse-box__details-head">
        <h2 id="fuse-details">{moduleText(house, module, t, language)}</h2>
        <button type="button" onClick={onClose}>
          {t("fuse.close")}
        </button>
      </div>
      <div class="fuse-box__grid">
        <label class="fuse-box__field">
          {t("fuse.label")}
          <input
            value={module.label ?? ""}
            placeholder={counted}
            onChange={(e) => {
              set("label", e.currentTarget.value.trim() || undefined);
            }}
          />
        </label>
        <label class="fuse-box__field">
          {t("fuse.name")}
          <input
            value={module.name ? localize(module.name, language) : ""}
            placeholder={t("fuse.namePlaceholder")}
            onChange={(e) => {
              const text = e.currentTarget.value.trim();
              set("name", text ? { [language]: text } : undefined);
            }}
          />
        </label>
        <label class="fuse-box__field">
          {t("fuse.kind")}
          <select
            value={module.kind}
            onChange={(e) => {
              onChange({ ...module, kind: e.currentTarget.value as ModuleKind });
            }}
          >
            {MODULE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kindName(kind, t)}
              </option>
            ))}
          </select>
        </label>
        <label class="fuse-box__field">
          {t("fuse.width")}
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={24}
            value={module.width}
            onChange={(e) => {
              const width = Math.round(Number(e.currentTarget.value));
              if (width >= 1 && fits(house, module.boardId, { ...module, width }, module.id)) {
                onChange({ ...module, width });
              } else {
                e.currentTarget.value = String(module.width);
              }
            }}
          />
        </label>
        {module.kind !== "blank" && (
          <label class="fuse-box__field">
            {t("fuse.ratedCurrent")}
            <input
              inputMode="decimal"
              value={module.ratedCurrent === undefined ? "" : String(module.ratedCurrent)}
              onChange={(e) => {
                set("ratedCurrent", numberOrUndefined(e.currentTarget.value));
              }}
            />
          </label>
        )}
        {CURVE_KINDS.has(module.kind) && (
          <label class="fuse-box__field">
            {t("fuse.characteristic")}
            <select
              value={module.characteristic ?? ""}
              onChange={(e) => {
                set(
                  "characteristic",
                  (e.currentTarget.value || undefined) as Characteristic | undefined,
                );
              }}
            >
              <option value="">{t("fuse.unknown")}</option>
              {CHARACTERISTICS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        )}
        {module.kind !== "blank" && (
          <label class="fuse-box__field">
            {t("fuse.poles")}
            <select
              value={module.poles === undefined ? "" : String(module.poles)}
              onChange={(e) => {
                const v = e.currentTarget.value;
                set("poles", v ? (Number(v) as 1 | 2 | 3 | 4) : undefined);
              }}
            >
              <option value="">{t("fuse.unknown")}</option>
              {[1, 2, 3, 4].map((p) => (
                <option key={p} value={String(p)}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        )}
        {RESIDUAL_KINDS.has(module.kind) && (
          <>
            <label class="fuse-box__field">
              {t("fuse.residualCurrent")}
              <input
                inputMode="decimal"
                value={module.residualCurrent === undefined ? "" : String(module.residualCurrent)}
                onChange={(e) => {
                  set("residualCurrent", numberOrUndefined(e.currentTarget.value));
                }}
              />
            </label>
            <label class="fuse-box__field">
              {t("fuse.rcdType")}
              <select
                value={module.rcdType ?? ""}
                onChange={(e) => {
                  set("rcdType", (e.currentTarget.value || undefined) as RcdType | undefined);
                }}
              >
                <option value="">{t("fuse.unknown")}</option>
                {RCD_TYPES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {module.kind !== "blank" && (
          <label class="fuse-box__field">
            {t("fuse.fedBy")}
            <select
              value={module.fedBy ?? ""}
              onChange={(e) => {
                set("fedBy", e.currentTarget.value || undefined);
              }}
            >
              <option value="">{t("fuse.unknown")}</option>
              {upstream.map((m) => (
                <option key={m.id} value={m.id}>
                  {moduleText(house, m, t, language)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div class="fuse-box__actions">
        <button type="button" onClick={onMove}>
          {t("fuse.move")}
        </button>
        <button type="button" onClick={onRemove}>
          {t("fuse.remove")}
        </button>
      </div>
    </section>
  );
}
