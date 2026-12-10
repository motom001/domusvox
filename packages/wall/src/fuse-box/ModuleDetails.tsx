import {
  CHARACTERISTICS,
  CROSS_SECTIONS,
  TERMINAL_CONDUCTORS,
  CURVE_KINDS,
  MODULE_KINDS,
  RCD_TYPES,
  RESIDUAL_KINDS,
  electricalOf,
  fits,
  localize,
  moduleLabel,
  modulesOn,
  type BoardModule,
  type Characteristic,
  type DistributionBoard,
  type House,
  type ModuleKind,
  type RcdType,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";
import { PartCard } from "./PartCard.tsx";
import { PartExtras } from "./PartExtras.tsx";
import { PhaseFields } from "./PhaseFields.tsx";
import { kindName, moduleText } from "./texts.ts";

/**
 * Parts that other parts hang on (are fed from): the main switch, the
 * distribution block behind it, an RCD, a breaker or fuse.
 */
const HOLDS: ReadonlySet<ModuleKind> = new Set([
  ...RESIDUAL_KINDS,
  "main_switch",
  "distribution_block",
  "mcb",
  "fuse",
]);

/**
 * Where a kind sits in the chain from the feed: main switch, then the
 * distribution block that spreads the main line, then RCD, then breakers,
 * then the rest.
 */
function rank(kind: ModuleKind): number {
  if (kind === "main_switch") return 0;
  if (kind === "distribution_block") return 0.5;
  if (kind === "rcd" || kind === "surge" || kind === "voltage_monitor") return 1;
  if (kind === "mcb" || kind === "rcbo" || kind === "fuse" || kind === "afdd") return 2;
  return 3;
}

/**
 * Whether a part of kind `kind` can hang on one of kind `on`: only on a part
 * nearer the feed (an RCD never hangs on a breaker). A blank holds nothing and
 * hangs on nothing; N/PE terminals hang only on an RCD, because only the
 * neutral runs through it (the protective earth never runs through a switch).
 */
export function canHangOn(kind: ModuleKind, on: ModuleKind): boolean {
  if (kind === "blank" || !HOLDS.has(on)) return false;
  if (kind === "busbar") return on === "rcd";
  return rank(kind) > rank(on);
}

/** Every part that hangs on `id`, directly or further down. */
function hangingOn(modules: readonly BoardModule[], id: string): Set<string> {
  const found = new Set<string>();
  let next = [id];
  while (next.length > 0) {
    next = modules
      .filter((m) => m.fedBy !== undefined && next.includes(m.fedBy) && !found.has(m.id))
      .map((m) => m.id);
    for (const n of next) found.add(n);
  }
  return found;
}

/** The cross-sections a distribution block is sold for, in mm²: from 10 mm² up. */
const BLOCK_SECTIONS = [...CROSS_SECTIONS.filter((c) => c >= 10), 50];

/** Rated current and poles mean nothing on a blank cover or on N/PE terminals. */
const NO_RATING: ReadonlySet<ModuleKind> = new Set(["blank", "busbar"]);

export interface ModuleDetailsProps {
  readonly house: House;
  readonly module: BoardModule;
  readonly language: Language;
  readonly t: Translate;
  readonly onChange: (module: BoardModule) => void;
  readonly onMove: () => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
  /** Starts choosing in the box what hangs on this part. */
  readonly onAssign?: () => void;
  /** Whether that choosing is on right now. */
  readonly assigning?: boolean;
  /** Shows in the box what goes dark with this part. */
  readonly onOutage?: () => void;
  /** Chooses another part, e.g. from "Fed by". */
  readonly onSelect?: (id: string) => void;
  /** Moves the part one place or row. */
  readonly onStep?: (dRow: number, dSlot: number) => void;
  readonly onBlankRight?: () => void;
  readonly onAddRight?: () => void;
  /** A copy with all values, right beside it. */
  readonly onDuplicate?: () => void;
  /** Changes the board, e.g. the comb busbar of a row. */
  readonly onBoard?: (board: DistributionBoard) => void;
}

/** Leaves out a key whose value was cleared, so nothing empty is kept. */
export function withValue<K extends keyof BoardModule>(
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
  onAssign,
  assigning = false,
  onOutage,
  onSelect,
  onStep,
  onBlankRight,
  onAddRight,
  onDuplicate,
  onBoard,
}: ModuleDetailsProps) {
  const counted = moduleLabel(house, withValue(module, "label", undefined));
  const all = electricalOf(house).modules;
  const below = hangingOn(all, module.id);
  // What this part may hang on: N/PE terminals only on an RCD (its neutral runs through it),
  // nothing on itself or on a part that already hangs on it.
  const upstream = all.filter(
    (m) => m.id !== module.id && !below.has(m.id) && canHangOn(module.kind, m.kind),
  );
  // What may hang on this part, to choose from here as well (#593 review): the other way round.
  const candidates = HOLDS.has(module.kind)
    ? modulesOn(house, module.boardId).filter(
        (m) =>
          m.id !== module.id &&
          m.id !== module.fedBy &&
          !hangingOn(all, m.id).has(module.id) &&
          canHangOn(m.kind, module.kind),
      )
    : [];
  const set = <K extends keyof BoardModule>(key: K, value: BoardModule[K] | undefined) => {
    onChange(withValue(module, key, value));
  };

  return (
    <section class="fuse-box__details" aria-labelledby="fuse-details">
      <PartCard
        house={house}
        module={module}
        language={language}
        t={t}
        headingId="fuse-details"
        onClose={onClose}
        {...(onOutage && { onOutage })}
        {...(onSelect && { onSelect })}
      />
      {onStep && (
        <div class="part-card__tools" role="group" aria-label={t("fuse.tool")}>
          {(
            [
              ["left", 0, -1, "←"],
              ["right", 0, 1, "→"],
              ["up", -1, 0, "↑"],
              ["down", 1, 0, "↓"],
            ] as const
          ).map(([name, dRow, dSlot, arrow]) => (
            <button
              key={name}
              type="button"
              class="part-card__tool"
              aria-label={t(`fuse.tool.${name}`)}
              title={t(`fuse.tool.${name}`)}
              onClick={() => {
                onStep(dRow, dSlot);
              }}
            >
              <span aria-hidden="true">{arrow}</span>
            </button>
          ))}
          {onBlankRight && module.kind !== "blank" && (
            <button type="button" onClick={onBlankRight}>
              {t("fuse.tool.blank")}
            </button>
          )}
          {onDuplicate && module.kind !== "blank" && (
            <button type="button" onClick={onDuplicate}>
              {t("fuse.tool.duplicate")}
            </button>
          )}
          {onAddRight && (
            <button type="button" onClick={onAddRight}>
              <span aria-hidden="true">+ </span>
              {t("fuse.tool.addRight")}
            </button>
          )}
        </div>
      )}
      <h3 class="part-card__heading">{t("fuse.card.edit")}</h3>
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
        {!NO_RATING.has(module.kind) && (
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
        {!NO_RATING.has(module.kind) && (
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
        {!NO_RATING.has(module.kind) && (
          <PhaseFields
            house={house}
            module={module}
            t={t}
            onChange={(phase) => {
              set("phase", phase);
            }}
            {...(onBoard && { onBoard })}
          />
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
            <label class="form-choice">
              <input
                type="checkbox"
                checked={module.selective === true}
                onChange={(e) => {
                  set("selective", e.currentTarget.checked ? true : undefined);
                }}
              />
              {t("fuse.selective")}
            </label>
          </>
        )}
        {module.kind === "terminals" && (
          <fieldset class="form-field fuse-box__field--wide fuse-box__clamp-edit">
            <legend>{t("fuse.clamps")}</legend>
            <ol class="fuse-box__clamp-list" aria-describedby="fuse-clamps-hint">
              {(module.clamps ?? []).map((c, i) => (
                <li key={i}>
                  <button
                    type="button"
                    class={`fuse-box__clamp fuse-box__clamp--${c.startsWith("L") ? "l" : c.toLowerCase()}`}
                    aria-label={t("fuse.clampRemove", { clamp: c, n: i + 1 })}
                    title={t("fuse.clampRemove", { clamp: c, n: i + 1 })}
                    onClick={() => {
                      const next = (module.clamps ?? []).filter((_, j) => j !== i);
                      set("clamps", next.length > 0 ? next : undefined);
                    }}
                  >
                    {c}
                  </button>
                </li>
              ))}
            </ol>
            <div class="fuse-box__clamp-add" role="group" aria-label={t("fuse.clampAdd")}>
              {TERMINAL_CONDUCTORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    set("clamps", [...(module.clamps ?? []), c]);
                  }}
                >
                  <span aria-hidden="true">+ </span>
                  {c}
                </button>
              ))}
            </div>
            <span id="fuse-clamps-hint" class="form-hint">
              {t("fuse.clampsHint")}
            </span>
          </fieldset>
        )}
        {module.kind === "distribution_block" && (
          <>
            <label class="fuse-box__field">
              {t("fuse.crossSection")}
              <select
                value={module.crossSection === undefined ? "" : String(module.crossSection)}
                onChange={(e) => {
                  const v = e.currentTarget.value;
                  set("crossSection", v ? Number(v) : undefined);
                }}
              >
                <option value="">{t("fuse.unknown")}</option>
                {BLOCK_SECTIONS.map((c) => (
                  <option key={c} value={String(c)}>
                    {t("fuse.mm2", { value: c })}
                  </option>
                ))}
              </select>
            </label>
            <label class="fuse-box__field">
              {t("fuse.outlets")}
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={24}
                value={module.outlets === undefined ? "" : String(module.outlets)}
                aria-describedby="fuse-outlets-hint"
                onChange={(e) => {
                  const n = Math.round(Number(e.currentTarget.value));
                  set("outlets", e.currentTarget.value && n >= 1 && n <= 24 ? n : undefined);
                }}
              />
              <span id="fuse-outlets-hint" class="form-hint">
                {t("fuse.outletsHint")}
              </span>
            </label>
          </>
        )}
        {module.kind !== "blank" && (upstream.length > 0 || module.fedBy) && (
          <label class="fuse-box__field fuse-box__field--wide">
            {t("fuse.fedBy")}
            <select
              value={module.fedBy ?? ""}
              aria-describedby={module.kind === "busbar" ? "fuse-busbar-hint" : undefined}
              onChange={(e) => {
                set("fedBy", e.currentTarget.value || undefined);
              }}
            >
              <option value="">{t("fuse.fedByNone")}</option>
              {upstream.map((m) => (
                <option key={m.id} value={m.id}>
                  {moduleText(house, m, t, language)}
                </option>
              ))}
            </select>
            {module.kind === "busbar" && (
              <span id="fuse-busbar-hint" class="form-hint">
                {t("fuse.busbarHint")}
              </span>
            )}
          </label>
        )}
      </div>
      <PartExtras house={house} module={module} language={language} t={t} onChange={onChange} />
      {candidates.length > 0 && (
        <fieldset class="form-field fuse-box__holds">
          <legend>{t("fuse.holds")}</legend>
          {onAssign && (
            <button
              type="button"
              class="fuse-box__assign"
              aria-pressed={assigning}
              onClick={onAssign}
            >
              {assigning ? t("fuse.assignActive") : t("fuse.assignInBox")}
            </button>
          )}
          {candidates.map((m) => (
            <label key={m.id} class="form-choice">
              <input
                type="checkbox"
                checked={m.fedBy === module.id}
                onChange={(e) => {
                  onChange(withValue(m, "fedBy", e.currentTarget.checked ? module.id : undefined));
                }}
              />
              {moduleText(house, m, t, language)}
            </label>
          ))}
        </fieldset>
      )}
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
