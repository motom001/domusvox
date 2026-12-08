import {
  BURNS_IN_ROOM,
  heatingOf,
  localize,
  newHeatingId,
  putChimney,
  removeHeatingPart,
  type Chimney,
  type House,
} from "@domusvox/core";
import { useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { heatPartName } from "./texts.ts";

/**
 * Chimneys (#569): what is connected where, for the chimney sweep. No chimney
 * calculation; the hints about a shared flue or a stove without a chimney
 * come with the heating hints. In Home the list is only shown.
 */
export function Chimneys({
  house,
  language,
  t,
  atHome,
  onSave,
}: {
  readonly house: House;
  readonly language: Language;
  readonly t: Translate;
  readonly atHome: boolean;
  readonly onSave: (next: House, message: string) => void;
}) {
  const [editing, setEditing] = useState<Chimney | "new" | undefined>();
  const h = heatingOf(house);
  const chimneys = h.chimneys ?? [];
  const burning = h.heatSources.filter((s) => BURNS_IN_ROOM.includes(s.kind));
  if (chimneys.length === 0 && (atHome || burning.length === 0)) return null;
  const name = (id: string) => heatPartName(house, id, language, t);
  const roomName = (id: string) =>
    localize(house.apartment.rooms.find((r) => r.id === id)?.name ?? id, language);
  const number = (value: number) => new Intl.NumberFormat(language).format(value);

  return (
    <section class="fuse-box__legend" aria-labelledby="heating-chimneys">
      <h2 id="heating-chimneys">{t("heating.chimneys")}</h2>
      <p class="note">{t("heating.chimneys.intro")}</p>
      {chimneys.length > 0 && (
        <ul>
          {chimneys.map((c) => {
            const on = h.heatSources.filter((s) => s.chimneyId === c.id);
            return (
              <li key={c.id}>
                <strong>{name(c.id)}</strong>
                {" · "}
                {[
                  c.roomId && roomName(c.roomId),
                  c.height !== undefined &&
                    t("heating.chimney.heightValue", { m: number(c.height) }),
                  c.flueDiameter !== undefined &&
                    t("heating.chimney.flueValue", { cm: number(c.flueDiameter) }),
                  (c.flues ?? 1) > 1 && t("heating.chimney.fluesValue", { count: c.flues ?? 1 }),
                  on.length > 0
                    ? t("heating.chimney.connected", { what: on.map((s) => name(s.id)).join(", ") })
                    : t("heating.chimney.nothing"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                {!atHome && (
                  <>
                    {" "}
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(c);
                      }}
                    >
                      {t("heating.change")}
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!atHome && !editing && (
        <button
          type="button"
          onClick={() => {
            setEditing("new");
          }}
        >
          {t("heating.add.chimney")}
        </button>
      )}
      {!atHome && editing && (
        <ChimneyForm
          key={editing === "new" ? "new" : editing.id}
          house={house}
          chimney={editing === "new" ? undefined : editing}
          language={language}
          t={t}
          onSave={(next, text) => {
            setEditing(undefined);
            onSave(next, text);
          }}
          onCancel={() => {
            setEditing(undefined);
          }}
        />
      )}
    </section>
  );
}

function ChimneyForm({
  house,
  chimney,
  language,
  t,
  onSave,
  onCancel,
}: {
  readonly house: House;
  readonly chimney: Chimney | undefined;
  readonly language: Language;
  readonly t: Translate;
  readonly onSave: (next: House, message: string) => void;
  readonly onCancel: () => void;
}) {
  const h = heatingOf(house);
  const burning = h.heatSources.filter((s) => BURNS_IN_ROOM.includes(s.kind));
  const [name, setName] = useState(chimney ? localize(chimney.name, language) : "");
  const [roomId, setRoomId] = useState(chimney?.roomId ?? "");
  const [height, setHeight] = useState(chimney?.height ?? 0);
  const [flue, setFlue] = useState(chimney?.flueDiameter ?? 0);
  const [flues, setFlues] = useState(chimney?.flues ?? 1);
  const [sources, setSources] = useState<readonly string[]>(
    chimney ? h.heatSources.filter((s) => s.chimneyId === chimney.id).map((s) => s.id) : [],
  );
  const label = chimney ? t("heating.chimney.edit") : t("heating.add.chimney");

  const field = (
    text: string,
    value: number,
    set: (v: number) => void,
    min: number,
    max: number,
    step: number,
  ) => (
    <label class="fuse-box__field">
      {text}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value > 0 ? value : ""}
        onInput={(e) => {
          const v = e.currentTarget.valueAsNumber;
          set(Number.isFinite(v) && v >= min && v <= max ? v : 0);
        }}
      />
    </label>
  );

  return (
    <form
      class="fuse-box__form"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        const named = name.trim() || t("heating.default.chimney");
        const next: Chimney = {
          ...(chimney?.position && { position: chimney.position }),
          id: chimney?.id ?? newHeatingId(house, "chimney"),
          name: named,
          ...(roomId && { roomId }),
          ...(height > 0 && { height }),
          ...(flue > 0 && { flueDiameter: flue }),
          ...(flues > 1 && { flues: Math.round(flues) }),
        };
        onSave(putChimney(house, next, sources), t("heating.saved", { what: named }));
      }}
    >
      <h3>{label}</h3>
      <label class="fuse-box__field">
        {t("heating.chimney.name")}
        <input
          value={name}
          onInput={(e) => {
            setName(e.currentTarget.value);
          }}
        />
      </label>
      <label class="fuse-box__field">
        {t("heating.chimney.room")}
        <select
          value={roomId}
          onChange={(e) => {
            setRoomId(e.currentTarget.value);
          }}
        >
          <option value="">{t("heating.chimney.noRoom")}</option>
          {house.apartment.rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {localize(r.name, language)}
            </option>
          ))}
        </select>
      </label>
      {field(t("heating.chimney.height"), height, setHeight, 0.5, 100, 0.5)}
      {field(t("heating.chimney.flue"), flue, setFlue, 5, 100, 1)}
      {field(t("heating.chimney.flues"), flues, setFlues, 1, 12, 1)}
      {burning.length > 0 && (
        <fieldset class="fuse-box__field">
          <legend>{t("heating.chimney.uses")}</legend>
          {burning.map((s) => (
            <label key={s.id} class="fuse-box__check">
              <input
                type="checkbox"
                checked={sources.includes(s.id)}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  setSources((list) => (on ? [...list, s.id] : list.filter((x) => x !== s.id)));
                }}
              />
              {localize(s.name, language)}
            </label>
          ))}
        </fieldset>
      )}
      <div class="fuse-box__bar">
        <button type="submit">{t("fuse.save")}</button>
        {chimney && (
          <button
            type="button"
            onClick={() => {
              onSave(
                removeHeatingPart(house, chimney.id),
                t("heating.removed", { what: localize(chimney.name, language) }),
              );
            }}
          >
            {t("heating.remove")}
          </button>
        )}
        <button type="button" onClick={onCancel}>
          {t("fuse.cancel")}
        </button>
      </div>
    </form>
  );
}
