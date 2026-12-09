import {
  CIRCUIT_USES,
  CROSS_SECTIONS,
  INSTALLATIONS,
  USUAL_DROP_LIMIT,
  cableAdvice,
  circuitsOf,
  electricalOf,
  localize,
  moduleLabel,
  newElectricalId,
  parseTerminalRange,
  putCircuit,
  removeCircuit,
  setSwitchLights,
  switchLink,
  terminalRangeText,
  type BoardModule,
  type Cable,
  type Circuit,
  type CircuitUse,
  type House,
  type Installation,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { MultiSelect, type Choice } from "../components/MultiSelect.tsx";
import { feedParts, type FeedPart } from "./parts.ts";

/** Cable types people find written on the sheath in a German house. */
const CABLE_TYPES = ["NYM-J", "NYM-O", "NYY-J", "H07V-K", "H07RN-F", "J-Y(St)Y"];
const CORES = [2, 3, 4, 5, 7];

/** "Socket 2 · Kitchen", "Kitchen (whole room)", "Light 1 · Hallway (Ceiling lamp)". */
export function partText(part: FeedPart, t: Translate): string {
  if (part.kind === "room") return t("fuse.part.room", { room: part.roomName });
  const base = t(`fuse.part.${part.kind}`, { n: part.number, room: part.roomName });
  if (part.name) return `${base} (${part.name})`;
  return part.what && part.kind !== "socket" && part.kind !== "switch"
    ? `${base} (${part.what})`
    : base;
}

/**
 * Chooses parts, as Ablago's multiple choice (#454): a search field with the
 * parts grouped by room, the chosen ones below it, each with ✕.
 */
export function PartChooser({
  parts,
  chosen,
  label,
  t,
  onPick,
  onRemove,
}: {
  readonly parts: readonly FeedPart[];
  readonly chosen: readonly string[];
  readonly label: string;
  readonly t: Translate;
  readonly onPick: (id: string) => void;
  readonly onRemove: (id: string) => void;
}) {
  const choice = (p: FeedPart): Choice => ({ id: p.id, text: partText(p, t), group: p.roomName });
  return (
    <MultiSelect
      label={label}
      placeholder={t("fuse.search")}
      choices={parts.map(choice)}
      chosen={chosen.flatMap((id) => {
        const part = parts.find((p) => p.id === id);
        return part ? [choice(part)] : [];
      })}
      noMatch={t("fuse.searchNothing")}
      nothingChosen={t("fuse.feedsNothing")}
      removeLabel={(what) => t("fuse.unlink", { what })}
      onPick={onPick}
      onRemove={onRemove}
    />
  );
}

/**
 * Where the wire from the breaker lands in the box (#708 follow-up): a
 * terminal strip and its terminals, e.g. X5 and 1-3. Offered only when the
 * house has a terminal strip.
 */
function TerminalFields({
  house,
  circuit,
  language,
  t,
  onChange,
}: {
  readonly house: House;
  readonly circuit: Circuit;
  readonly language: Language;
  readonly t: Translate;
  readonly onChange: (circuit: Circuit) => void;
}) {
  const strips = electricalOf(house).modules.filter((m) => m.kind === "terminals");
  const current = circuit.terminals;
  const [range, setRange] = useState(current ? terminalRangeText(current) : "");
  const [wrong, setWrong] = useState(false);
  if (strips.length === 0) return null;
  const hintId = `${circuit.id}-terminals-hint`;
  const stripText = (id: string) => {
    const m = strips.find((s) => s.id === id);
    if (!m) return "";
    return [moduleLabel(house, m), m.name ? localize(m.name, language) : ""]
      .filter(Boolean)
      .join(" · ");
  };
  return (
    <fieldset class="fuse-box__cable">
      <legend>{t("fuse.landsOn")}</legend>
      <label class="fuse-box__field">
        {t("fuse.landsOnStrip")}
        <select
          value={current?.strip ?? ""}
          onChange={(e) => {
            const strip = e.currentTarget.value;
            const rest = without(circuit, ["terminals"]);
            const parsed = parseTerminalRange(range) ?? { from: 1 };
            onChange(strip ? { ...rest, terminals: { strip, ...parsed } } : rest);
            if (strip) setRange(terminalRangeText(parsed));
            setWrong(false);
          }}
        >
          <option value="">{t("fuse.unknown")}</option>
          {strips.map((s) => (
            <option key={s.id} value={s.id}>
              {stripText(s.id) || t("fuse.kind.terminals")}
            </option>
          ))}
        </select>
      </label>
      {current && (
        <label class="fuse-box__field">
          {t("fuse.landsOnTerminals")}
          <input
            value={range}
            inputMode="numeric"
            placeholder="1-3"
            aria-invalid={wrong}
            aria-describedby={hintId}
            onInput={(e) => {
              setRange(e.currentTarget.value);
            }}
            onChange={(e) => {
              const parsed = parseTerminalRange(e.currentTarget.value);
              setWrong(parsed === undefined);
              if (parsed) {
                onChange({ ...circuit, terminals: { strip: current.strip, ...parsed } });
                setRange(terminalRangeText(parsed));
              }
            }}
          />
          <span id={hintId} class="form-hint">
            {wrong ? t("fuse.landsOnWrong") : t("fuse.landsOnHint")}
          </span>
        </label>
      )}
    </fieldset>
  );
}

/** The circuit without some of its optional fields. */
const without = (c: Circuit, keys: readonly (keyof Circuit)[]): Circuit =>
  Object.fromEntries(
    Object.entries(c).filter(([k]) => !keys.includes(k as keyof Circuit)),
  ) as unknown as Circuit;

/** Cores × cross-section, type and length of a cable; every part may stay empty. */
function CableFields({
  cable,
  idPrefix,
  t,
  onChange,
}: {
  readonly cable: Cable | undefined;
  readonly idPrefix: string;
  readonly t: Translate;
  readonly onChange: (cable: Cable | undefined) => void;
}) {
  // What was chosen so far: a cable needs cores and cross-section before it is kept.
  const [draft, setDraft] = useState<Partial<Cable>>(cable ?? {});
  const update = (next: Partial<Cable>, drop?: keyof Cable) => {
    const merged: Partial<Cable> = Object.fromEntries(
      Object.entries({ ...draft, ...next }).filter(([k]) => k !== drop),
    );
    setDraft(merged);
    if (!merged.cores || !merged.crossSection) {
      if (cable) onChange(undefined);
      return;
    }
    const out: Cable = {
      cores: merged.cores,
      crossSection: merged.crossSection,
      ...(merged.type && { type: merged.type }),
      ...(merged.length && { length: merged.length }),
      ...(merged.installation && { installation: merged.installation }),
    };
    onChange(out);
  };
  return (
    <fieldset class="fuse-box__cable">
      <legend>{t("fuse.cable")}</legend>
      <label class="fuse-box__field">
        {t("fuse.cores")}
        <select
          value={draft.cores ? String(draft.cores) : ""}
          onChange={(e) => {
            update({ cores: Number(e.currentTarget.value) || 0 });
          }}
        >
          <option value="">{t("fuse.unknown")}</option>
          {CORES.map((n) => (
            <option key={n} value={String(n)}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label class="fuse-box__field">
        {t("fuse.crossSection")}
        <select
          value={draft.crossSection ? String(draft.crossSection) : ""}
          onChange={(e) => {
            update({ crossSection: Number(e.currentTarget.value) || 0 });
          }}
        >
          <option value="">{t("fuse.unknown")}</option>
          {CROSS_SECTIONS.map((n) => (
            <option key={n} value={String(n)}>
              {t("fuse.mm2", { value: n.toLocaleString(document.documentElement.lang || "en") })}
            </option>
          ))}
        </select>
      </label>
      <label class="fuse-box__field">
        {t("fuse.cableType")}
        <input
          list={`${idPrefix}-types`}
          value={draft.type ?? ""}
          onChange={(e) => {
            update({ type: e.currentTarget.value.trim() });
          }}
        />
        <datalist id={`${idPrefix}-types`}>
          {CABLE_TYPES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
      <label class="fuse-box__field">
        {t("fuse.length")}
        <input
          inputMode="decimal"
          value={draft.length ? String(draft.length) : ""}
          onChange={(e) => {
            const n = Number(e.currentTarget.value.replace(",", "."));
            update({ length: Number.isFinite(n) && n > 0 ? n : 0 });
          }}
        />
      </label>
      <label class="fuse-box__field">
        {t("fuse.installation")}
        <select
          value={draft.installation ?? ""}
          onChange={(e) => {
            const value = e.currentTarget.value as Installation | "";
            if (value) update({ installation: value });
            else update({}, "installation");
          }}
        >
          <option value="">{t("fuse.installationUnknown")}</option>
          {INSTALLATIONS.map((i) => (
            <option key={i} value={i}>
              {t(`fuse.installation.${i}`)}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  );
}

/**
 * The load at the end of a circuit and the rough check of its cable (#496):
 * drop and loss, and a thicker cable when the drop is more than usual.
 * Always a guide value; a qualified electrician dimensions the cable.
 */
function LoadCheck({
  circuit,
  language,
  t,
  onLoad,
}: {
  readonly circuit: Circuit;
  readonly language: Language;
  readonly t: Translate;
  readonly onLoad: (watts: number | undefined) => void;
}) {
  const advice = cableAdvice(circuit.cable, circuit.load);
  const one = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const whole = new Intl.NumberFormat(language, { maximumFractionDigits: 0 });
  const cores = circuit.cable?.cores ?? 0;
  return (
    <div class="fuse-box__load">
      <label class="fuse-box__field">
        {t("fuse.load")}
        <input
          inputMode="numeric"
          placeholder={t("fuse.loadPlaceholder")}
          value={circuit.load ? String(circuit.load) : ""}
          onChange={(e) => {
            const n = Number(e.currentTarget.value.replace(/[\s.]/gu, "").replace(",", "."));
            onLoad(Number.isFinite(n) && n > 0 ? n : undefined);
          }}
        />
      </label>
      {circuit.load && !advice && <p class="note">{t("fuse.lossNeeds")}</p>}
      {advice && (
        <p class={advice.fine ? "note" : "fuse-box__warn"} role="status">
          {t(advice.loss.phases === 3 ? "fuse.lossThree" : "fuse.lossOne", {
            drop: one.format(advice.loss.dropPercent),
            watts: whole.format(Math.round(advice.loss.lossWatts / 10) * 10),
          })}{" "}
          {!advice.fine && t("fuse.lossOver", { limit: whole.format(USUAL_DROP_LIMIT) }) + " "}
          {advice.better &&
            t("fuse.lossBetter", {
              cable: `${String(cores)} × ${t("fuse.mm2", { value: one.format(advice.better.crossSection) })}`,
              drop: one.format(advice.better.loss.dropPercent),
            }) + " "}
          {t("fuse.lossGuide")}
        </p>
      )}
    </div>
  );
}

/**
 * The circuits behind one breaker (#440): name, cable and what each feeds.
 * Most breakers have one circuit; a breaker for two rooms may have two.
 */
export function CircuitsPanel({
  house,
  module,
  language,
  t,
  onHouse,
}: {
  readonly house: House;
  readonly module: BoardModule;
  readonly language: Language;
  readonly t: Translate;
  readonly onHouse: (house: House) => void;
}) {
  const parts = feedParts(house, language);
  const circuits = circuitsOf(house, module.id);
  const set = (c: Circuit) => {
    onHouse(putCircuit(house, c));
  };
  return (
    <section class="fuse-box__circuits" aria-labelledby="fuse-circuits">
      <h3 id="fuse-circuits">{t("fuse.circuits")}</h3>
      {circuits.length === 0 && <p class="note">{t("fuse.noCircuit")}</p>}
      {circuits.map((c) => (
        <div key={c.id} class="fuse-box__circuit">
          <label class="fuse-box__field">
            {t("fuse.circuitName")}
            <input
              value={localize(c.name, language)}
              onChange={(e) => {
                const text = e.currentTarget.value.trim();
                if (text) set({ ...c, name: { [language]: text } });
              }}
            />
          </label>
          <div class="form-grid">
            <label class="fuse-box__field">
              {t("fuse.use")}
              <select
                value={c.use ?? ""}
                onChange={(e) => {
                  const use = e.currentTarget.value as CircuitUse | "";
                  const rest = without(c, use === "wallbox" ? ["use"] : ["use", "dcDetection6mA"]);
                  set(use ? { ...rest, use } : rest);
                }}
              >
                <option value="">{t("fuse.unknown")}</option>
                {CIRCUIT_USES.map((u) => (
                  <option key={u} value={u}>
                    {t(`fuse.use.${u}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label class="form-choice">
            <input
              type="checkbox"
              checked={c.outdoor === true}
              onChange={(e) => {
                const rest = without(c, ["outdoor"]);
                set(e.currentTarget.checked ? { ...rest, outdoor: true } : rest);
              }}
            />
            {t("fuse.outdoor")}
          </label>
          {c.use === "wallbox" && (
            <label class="form-choice">
              <input
                type="checkbox"
                checked={c.dcDetection6mA === true}
                onChange={(e) => {
                  const rest = without(c, ["dcDetection6mA"]);
                  set(e.currentTarget.checked ? { ...rest, dcDetection6mA: true } : rest);
                }}
              />
              {t("fuse.dcDetection")}
            </label>
          )}
          <PartChooser
            parts={parts}
            chosen={c.feeds}
            label={t("fuse.feeds")}
            t={t}
            onPick={(id) => {
              set({ ...c, feeds: [...c.feeds, id] });
            }}
            onRemove={(id) => {
              set({ ...c, feeds: c.feeds.filter((f) => f !== id) });
            }}
          />
          <CableFields
            cable={c.cable}
            idPrefix={c.id}
            t={t}
            onChange={(cable) => {
              const rest = Object.fromEntries(
                Object.entries(c).filter(([k]) => k !== "cable"),
              ) as unknown as Circuit;
              set(cable ? { ...rest, cable } : rest);
            }}
          />
          <TerminalFields house={house} circuit={c} language={language} t={t} onChange={set} />
          <LoadCheck
            circuit={c}
            language={language}
            t={t}
            onLoad={(watts) => {
              const rest = Object.fromEntries(
                Object.entries(c).filter(([k]) => k !== "load"),
              ) as unknown as Circuit;
              set(watts ? { ...rest, load: watts } : rest);
            }}
          />
          <div class="fuse-box__actions">
            <button
              type="button"
              onClick={() => {
                onHouse(removeCircuit(house, c.id));
              }}
            >
              {t("fuse.removeCircuit")}
            </button>
          </div>
        </div>
      ))}
      <div class="fuse-box__actions">
        <button
          type="button"
          onClick={() => {
            set({
              id: newElectricalId(house, "circuit"),
              name: module.name ?? { [language]: t("fuse.circuitDefault") },
              protectedBy: module.id,
              feeds: [],
            });
          }}
        >
          {t("fuse.addCircuit")}
        </button>
      </div>
    </section>
  );
}

/** Each switch drawn in the plan and the lights it switches, with the cable to them. */
export function SwitchesPanel({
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
  const parts = feedParts(house, language);
  const switches = parts.filter((p) => p.kind === "switch");
  const lights = parts.filter((p) => p.kind === "light");
  const hasControls = (electricalOf(house).controls ?? []).length > 0;
  return (
    <section class="fuse-box__switches" aria-labelledby="fuse-switches">
      <h2 id="fuse-switches">{t("fuse.switches")}</h2>
      {switches.length === 0 && !hasControls && <p class="note">{t("fuse.noSwitches")}</p>}
      {switches.map((s) => {
        const link = switchLink(house, s.id);
        const chosen = link?.lights ?? [];
        return (
          <div key={s.id} class="fuse-box__circuit">
            <h3>{partText(s, t)}</h3>
            <PartChooser
              parts={lights}
              chosen={chosen}
              label={t("fuse.switchesLights")}
              t={t}
              onPick={(id) => {
                onHouse(setSwitchLights(house, s.id, [...chosen, id], link?.cable));
              }}
              onRemove={(id) => {
                onHouse(
                  setSwitchLights(
                    house,
                    s.id,
                    chosen.filter((l) => l !== id),
                    link?.cable,
                  ),
                );
              }}
            />
            {chosen.length > 0 && (
              <CableFields
                cable={link?.cable}
                idPrefix={`switch-${s.id}`}
                t={t}
                onChange={(cable) => {
                  onHouse(setSwitchLights(house, s.id, chosen, cable));
                }}
              />
            )}
          </div>
        );
      })}
    </section>
  );
}
