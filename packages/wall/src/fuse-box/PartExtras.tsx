import {
  BUS_KINDS,
  BUS_SYSTEMS,
  CHANNEL_FUNCTIONS,
  PHASES,
  electricalOf,
  type BoardModule,
  type BusChannel,
  type BusSystem,
  type ChannelFunction,
  type House,
  type Phase,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { PartChooser } from "./CircuitsPanel.tsx";
import { feedParts } from "./parts.ts";

/** Kinds that carry nothing of their own to note. */
const PLAIN: ReadonlySet<string> = new Set(["blank", "busbar"]);

/** The part with a value set, or without the key when the value was cleared. */
function withValue<K extends keyof BoardModule>(
  module: BoardModule,
  key: K,
  value: BoardModule[K] | undefined,
): BoardModule {
  const next: Record<string, unknown> = Object.fromEntries(
    Object.entries(module).filter(([k]) => k !== key),
  );
  if (value !== undefined) next[key] = value;
  return next as unknown as BoardModule;
}

/** An object without one key. */
function drop<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  return Object.fromEntries(Object.entries(value).filter(([k]) => k !== key)) as Omit<T, K>;
}

const today = () => new Date().toISOString().slice(0, 10);

/** Words to find a part by, from "outside, PV" to ["outside", "PV"]. */
export const tagsOf = (text: string): string[] => [
  ...new Set(
    text
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean),
  ),
];

/**
 * The fields of a part beyond its rating (#671), after the field list of
 * common panel maps: phase, maker and model, where it sits, tags and dated
 * notes for every part; the meter number for a meter; bus, address and
 * channels for bus parts. Everything is optional.
 */
export function PartExtras({
  house,
  module,
  language,
  t,
  onChange,
}: {
  readonly house: House;
  readonly module: BoardModule;
  readonly language: Language;
  readonly t: Translate;
  readonly onChange: (module: BoardModule) => void;
}) {
  const [note, setNote] = useState({ date: today(), text: "" });
  if (PLAIN.has(module.kind)) return null;
  const set = <K extends keyof BoardModule>(key: K, value: BoardModule[K] | undefined) => {
    onChange(withValue(module, key, value));
  };
  const text = (key: "manufacturer" | "model" | "location" | "serial") => (e: Event) => {
    set(key, (e.currentTarget as HTMLInputElement).value.trim() || undefined);
  };
  // The phase matters only in a house with three phases.
  const threePhase =
    electricalOf(house).boards.some((b) => b.supply?.phases === 3) || module.phase !== undefined;
  const bus = module.bus;
  const setBus = (next: BoardModule["bus"] | undefined) => {
    set("bus", next);
  };
  const setChannels = (channels: BusChannel[]) => {
    if (!bus) return;
    const rest = drop(bus, "channels");
    setBus(channels.length > 0 ? { ...rest, channels } : rest);
  };
  const channels = bus?.channels ?? [];
  const parts = BUS_KINDS.has(module.kind) ? feedParts(house, language) : [];

  return (
    <>
      <h3 class="part-card__heading">{t("fuse.more.title")}</h3>
      <div class="fuse-box__grid">
        {threePhase && (
          <label class="fuse-box__field">
            {t("fuse.more.phase")}
            <select
              value={module.phase ?? ""}
              onChange={(e) => {
                set("phase", (e.currentTarget.value || undefined) as Phase | undefined);
              }}
            >
              <option value="">{t("fuse.unknown")}</option>
              {PHASES.map((p) => (
                <option key={p} value={p}>
                  {t(`fuse.more.phase.${p}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label class="fuse-box__field">
          {t("fuse.more.manufacturer")}
          <input value={module.manufacturer ?? ""} onChange={text("manufacturer")} />
        </label>
        <label class="fuse-box__field">
          {t("fuse.more.model")}
          <input value={module.model ?? ""} onChange={text("model")} />
        </label>
        {module.kind === "meter" && (
          <label class="fuse-box__field">
            {t("fuse.more.serial")}
            <input value={module.serial ?? ""} onChange={text("serial")} />
          </label>
        )}
        <label class="fuse-box__field fuse-box__field--wide">
          {t("fuse.more.location")}
          <input
            value={module.location ?? ""}
            placeholder={t("fuse.more.locationPlaceholder")}
            onChange={text("location")}
          />
        </label>
        <label class="fuse-box__field fuse-box__field--wide">
          {t("fuse.more.tags")}
          <input
            value={(module.tags ?? []).join(", ")}
            aria-describedby="fuse-tags-hint"
            onChange={(e) => {
              const tags = tagsOf(e.currentTarget.value);
              set("tags", tags.length > 0 ? tags : undefined);
            }}
          />
          <span id="fuse-tags-hint" class="form-hint">
            {t("fuse.more.tagsHint")}
          </span>
        </label>
      </div>

      {BUS_KINDS.has(module.kind) && (
        <fieldset class="form-field part-extras__bus">
          <legend>{t("fuse.bus.title")}</legend>
          <div class="fuse-box__grid">
            <label class="fuse-box__field">
              {t("fuse.bus.system")}
              <select
                value={bus?.system ?? ""}
                onChange={(e) => {
                  const system = e.currentTarget.value as BusSystem | "";
                  setBus(system ? { ...bus, system } : undefined);
                }}
              >
                <option value="">{t("fuse.unknown")}</option>
                {BUS_SYSTEMS.map((s) => (
                  <option key={s} value={s}>
                    {t(`fuse.bus.system.${s}`)}
                  </option>
                ))}
              </select>
            </label>
            {bus && (
              <label class="fuse-box__field">
                {t("fuse.bus.address")}
                <input
                  value={bus.address ?? ""}
                  placeholder="1.1.12"
                  onChange={(e) => {
                    const address = e.currentTarget.value.trim();
                    const rest = drop(bus, "address");
                    setBus(address ? { ...rest, address } : rest);
                  }}
                />
              </label>
            )}
          </div>
          {bus && (
            <>
              <ul class="part-extras__channels">
                {channels.map((ch, i) => {
                  const change = (next: BusChannel) => {
                    setChannels(channels.map((c, j) => (j === i ? next : c)));
                  };
                  const n = String(i + 1);
                  return (
                    <li key={i} class="part-extras__channel">
                      <div class="fuse-box__grid">
                        <label class="fuse-box__field">
                          {t("fuse.bus.function", { n })}
                          <select
                            value={ch.function}
                            onChange={(e) => {
                              change({ ...ch, function: e.currentTarget.value as ChannelFunction });
                            }}
                          >
                            {CHANNEL_FUNCTIONS.map((f) => (
                              <option key={f} value={f}>
                                {t(`fuse.bus.fn.${f}`)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label class="fuse-box__field">
                          {t("fuse.bus.channelName", { n })}
                          <input
                            value={ch.name ?? ""}
                            onChange={(e) => {
                              const name = e.currentTarget.value.trim();
                              const rest = drop(ch, "name");
                              change(name ? { ...rest, name } : rest);
                            }}
                          />
                        </label>
                        <label class="fuse-box__field">
                          {t("fuse.bus.groupAddress", { n })}
                          <input
                            value={ch.groupAddress ?? ""}
                            placeholder="1/2/3"
                            onChange={(e) => {
                              const groupAddress = e.currentTarget.value.trim();
                              const rest = drop(ch, "groupAddress");
                              change(groupAddress ? { ...rest, groupAddress } : rest);
                            }}
                          />
                        </label>
                      </div>
                      <PartChooser
                        parts={parts}
                        chosen={ch.feeds ?? []}
                        label={t("fuse.bus.feeds", { n })}
                        t={t}
                        onPick={(id) => {
                          change({ ...ch, feeds: [...(ch.feeds ?? []), id] });
                        }}
                        onRemove={(id) => {
                          const feeds = (ch.feeds ?? []).filter((f) => f !== id);
                          const rest = drop(ch, "feeds");
                          change(feeds.length > 0 ? { ...rest, feeds } : rest);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setChannels(channels.filter((_, j) => j !== i));
                        }}
                      >
                        {t("fuse.bus.removeChannel", { n })}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                onClick={() => {
                  setChannels([
                    ...channels,
                    { function: module.kind === "input_module" ? "input" : "switch" },
                  ]);
                }}
              >
                <span aria-hidden="true">+ </span>
                {t("fuse.bus.addChannel")}
              </button>
            </>
          )}
        </fieldset>
      )}

      <fieldset class="form-field part-extras__notes">
        <legend>{t("fuse.notes.title")}</legend>
        {(module.notes ?? []).length > 0 && (
          <ul class="part-extras__note-list">
            {(module.notes ?? []).map((n, i) => (
              <li key={i}>
                <time dateTime={n.date}>{new Date(n.date).toLocaleDateString(language)}</time>{" "}
                {n.text}{" "}
                <button
                  type="button"
                  aria-label={t("fuse.notes.remove", { date: n.date })}
                  onClick={() => {
                    const notes = (module.notes ?? []).filter((_, j) => j !== i);
                    set("notes", notes.length > 0 ? notes : undefined);
                  }}
                >
                  <span aria-hidden="true">✕</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div class="fuse-box__grid">
          <label class="fuse-box__field">
            {t("fuse.notes.date")}
            <input
              type="date"
              value={note.date}
              onInput={(e) => {
                setNote({ ...note, date: e.currentTarget.value });
              }}
            />
          </label>
          <label class="fuse-box__field fuse-box__field--wide">
            {t("fuse.notes.text")}
            <input
              value={note.text}
              onInput={(e) => {
                setNote({ ...note, text: e.currentTarget.value });
              }}
            />
          </label>
        </div>
        <button
          type="button"
          disabled={!note.text.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(note.date)}
          onClick={() => {
            const notes = [...(module.notes ?? []), { date: note.date, text: note.text.trim() }];
            notes.sort((a, b) => a.date.localeCompare(b.date));
            set("notes", notes);
            setNote({ date: today(), text: "" });
          }}
        >
          {t("fuse.notes.add")}
        </button>
      </fieldset>
    </>
  );
}
