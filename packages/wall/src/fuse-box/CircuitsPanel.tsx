import {
  CROSS_SECTIONS,
  circuitsOf,
  electricalOf,
  localize,
  newElectricalId,
  putCircuit,
  removeCircuit,
  setSwitchLights,
  switchLink,
  type BoardModule,
  type Cable,
  type Circuit,
  type House,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { feedParts, type FeedPart } from "./parts.ts";

/** Cable types people find written on the sheath in a German house. */
const CABLE_TYPES = ["NYM-J", "NYM-O", "NYY-J", "H07V-K", "H07RN-F", "J-Y(St)Y"];
const CORES = [2, 3, 4, 5, 7];

/** "Socket 2 · Kitchen", "Kitchen (whole room)", "Light 1 · Hallway (Ceiling lamp)". */
export function partText(part: FeedPart, t: Translate): string {
  if (part.kind === "room") return t("fuse.part.room", { room: part.roomName });
  const base = t(`fuse.part.${part.kind}`, { n: part.number, room: part.roomName });
  return part.what && part.kind !== "socket" && part.kind !== "switch"
    ? `${base} (${part.what})`
    : base;
}

/** Picks parts to add, grouped by room; the chosen ones are left out. */
function PartPicker({
  parts,
  chosen,
  label,
  t,
  onPick,
}: {
  readonly parts: readonly FeedPart[];
  readonly chosen: readonly string[];
  readonly label: string;
  readonly t: Translate;
  readonly onPick: (id: string) => void;
}) {
  const rooms = [...new Set(parts.map((p) => p.roomId))];
  return (
    <label class="fuse-box__field">
      {label}
      <select
        value=""
        onChange={(e) => {
          const id = e.currentTarget.value;
          if (id) onPick(id);
          e.currentTarget.value = "";
        }}
      >
        <option value="">{t("fuse.pick")}</option>
        {rooms.map((roomId) => {
          const inRoom = parts.filter((p) => p.roomId === roomId && !chosen.includes(p.id));
          if (inRoom.length === 0) return null;
          return (
            <optgroup key={roomId} label={inRoom[0]?.roomName ?? ""}>
              {inRoom.map((p) => (
                <option key={p.id} value={p.id}>
                  {partText(p, t)}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
    </label>
  );
}

/** The chosen parts as small chips, each with a button to take it off. */
function Chips({
  ids,
  parts,
  t,
  onRemove,
}: {
  readonly ids: readonly string[];
  readonly parts: readonly FeedPart[];
  readonly t: Translate;
  readonly onRemove: (id: string) => void;
}) {
  const known = ids.flatMap((id) => parts.find((p) => p.id === id) ?? []);
  if (known.length === 0) return <p class="note">{t("fuse.feedsNothing")}</p>;
  return (
    <ul class="fuse-box__chips">
      {known.map((p) => (
        <li key={p.id}>
          {partText(p, t)}
          <button
            type="button"
            aria-label={t("fuse.unlink", { what: partText(p, t) })}
            onClick={() => {
              onRemove(p.id);
            }}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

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
  const update = (next: Partial<Cable>) => {
    const merged = { ...draft, ...next };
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
    </fieldset>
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
          <Chips
            ids={c.feeds}
            parts={parts}
            t={t}
            onRemove={(id) => {
              set({ ...c, feeds: c.feeds.filter((f) => f !== id) });
            }}
          />
          <PartPicker
            parts={parts}
            chosen={c.feeds}
            label={t("fuse.feeds")}
            t={t}
            onPick={(id) => {
              set({ ...c, feeds: [...c.feeds, id] });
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
            <Chips
              ids={chosen}
              parts={lights}
              t={t}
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
            <PartPicker
              parts={lights}
              chosen={chosen}
              label={t("fuse.switchesLights")}
              t={t}
              onPick={(id) => {
                onHouse(setSwitchLights(house, s.id, [...chosen, id], link?.cable));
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
