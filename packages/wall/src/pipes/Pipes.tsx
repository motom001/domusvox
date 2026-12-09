import {
  FITTING_ROLES,
  WATER_MEDIA,
  activeHome,
  localize,
  mainShutoff,
  newPipeId,
  pipesOf,
  putFitting,
  putPipe,
  removeFitting,
  removePipe,
  shutoffsFor,
  type Fitting,
  type FittingRole,
  type House,
  type Pipe,
  type PipeTrade,
  type WaterMedium,
} from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type Translate } from "../i18n/index.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";
import { endLabel, pipeEnds, roleText, type PipeEnd } from "./parts.ts";
import { equipmentAnchor, planHref, useEquipmentTarget } from "../plan-editor/plan-links.ts";

/**
 * Water or gas (#557): what is connected to what. In Home it answers where
 * the main stopcock is and what to close for a tap; in the Workbench Ben
 * adds the fittings (meter, valves, water heater …) and the pipes between
 * them and the pieces of the plan. Where a pipe runs is drawn in the plan.
 */
export function Pipes({
  initialLanguage,
  trade,
  atHome = false,
}: {
  readonly initialLanguage: Language;
  readonly trade: PipeTrade;
  readonly atHome?: boolean;
}) {
  const area = atHome ? "home" : "workbench";
  const current = atHome ? (`${trade}-home` as const) : trade;
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const open = activeHome(useMemo(loadHomes, []));
  const [house, setHouse] = useState<House | undefined>(() => {
    const own = loadOwnHouse();
    return own.kind === "mine" ? own.house : undefined;
  });
  // Opened from the floor plan on one row (#equipment-…): that row in view.
  useEquipmentTarget(house !== undefined);
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState<House | undefined>();
  const title = t(trade === "gas" ? "view.gas" : "view.water");

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(title, open?.name ?? null);
  }, [language, title, open?.name]);

  const save = (next: House, said: string, before?: House) => {
    saveSetup({ ...loadSetup(), house: next }, "pipes");
    setHouse(next);
    setUndo(before);
    setMessage(said);
  };

  const header = (
    <AppHeader
      area={area}
      t={t}
      language={language}
      onLanguage={setLanguage}
      homeName={open?.name ?? null}
    />
  );

  if (!house) {
    return (
      <>
        {header}
        <Workspace area={area} current={current} t={t}>
          <div class="pipes">
            <h1>{title}</h1>
            <p>
              {t("pipes.noHome")} <a href="./setup.html">{t("view.setup")}</a>
            </p>
          </div>
        </Workspace>
      </>
    );
  }

  const system = pipesOf(house, trade);
  const ends = pipeEnds(house, trade, language, t);
  const rooms = new Map(house.apartment.rooms.map((r) => [r.id, localize(r.name, language)]));

  return (
    <>
      {header}
      <Workspace area={area} current={current} t={t}>
        <div class="pipes">
          <h1>{title}</h1>
          <UpdateNotice t={t} />
          <p>{t(atHome ? `pipes.introHome.${trade}` : `pipes.intro.${trade}`)}</p>

          <MainShutoff house={house} trade={trade} rooms={rooms} language={language} t={t} />
          <WhatToClose house={house} trade={trade} ends={ends} rooms={rooms} t={t} />

          {atHome && system.fittings.length === 0 && (
            <p>
              {t("pipes.nothingYet")}{" "}
              <a href={`./pipes.html?${trade}`}>{t("pipes.setUpInWorkbench")}</a>
            </p>
          )}

          {!atHome && (
            <>
              <FittingsPart
                house={house}
                trade={trade}
                rooms={rooms}
                language={language}
                t={t}
                onAdd={(fitting) => {
                  save(
                    putFitting(house, trade, fitting),
                    t("pipes.added", { what: localize(fitting.name, language) }),
                  );
                }}
                onRemove={(fitting) => {
                  save(
                    removeFitting(house, trade, fitting.id),
                    t("pipes.removed", { what: localize(fitting.name, language) }),
                    house,
                  );
                }}
              />
              <PipesPart
                house={house}
                trade={trade}
                ends={ends}
                t={t}
                onAdd={(pipe) => {
                  save(
                    putPipe(house, trade, pipe),
                    t("pipes.pipeAdded", {
                      from: endLabel(ends, pipe.from, t),
                      to: endLabel(ends, pipe.to, t),
                    }),
                  );
                }}
                onRemove={(pipe) => {
                  save(
                    removePipe(house, trade, pipe.id),
                    t("pipes.pipeRemoved", {
                      from: endLabel(ends, pipe.from, t),
                      to: endLabel(ends, pipe.to, t),
                    }),
                    house,
                  );
                }}
              />
              <p class="note">{t("pipes.routeHint")}</p>
            </>
          )}

          <p class="pipes__message" role="status" aria-live="polite">
            {message}
            {undo && (
              <>
                {" "}
                <button
                  type="button"
                  onClick={() => {
                    save(undo, t("pipes.undone"));
                  }}
                >
                  {t("pipes.undo")}
                </button>
              </>
            )}
          </p>
          <p class="note">{t(`pipes.safety.${trade}`)}</p>
        </div>
      </Workspace>
    </>
  );
}

function MainShutoff({
  house,
  trade,
  rooms,
  language,
  t,
}: {
  readonly house: House;
  readonly trade: PipeTrade;
  readonly rooms: ReadonlyMap<string, string>;
  readonly language: Language;
  readonly t: Translate;
}) {
  const main = mainShutoff(house, trade);
  const room = main?.roomId ? rooms.get(main.roomId) : undefined;
  return (
    <section class="pipes__answer" aria-labelledby={`${trade}-main`}>
      <h2 id={`${trade}-main`}>{t(`pipes.mainQuestion.${trade}`)}</h2>
      {main ? (
        <p class="result result--info">
          <strong>{localize(main.name, language)}</strong>
          {room && <> · {room}</>}
          {main.note && <> · {main.note}</>}
        </p>
      ) : (
        <p>{t("pipes.mainUnknown")}</p>
      )}
    </section>
  );
}

function WhatToClose({
  house,
  trade,
  ends,
  rooms,
  t,
}: {
  readonly house: House;
  readonly trade: PipeTrade;
  readonly ends: readonly PipeEnd[];
  readonly rooms: ReadonlyMap<string, string>;
  readonly t: Translate;
}) {
  const system = pipesOf(house, trade);
  const fitting = new Map(system.fittings.map((f) => [f.id, f]));
  // Where something comes out: the ends pipes lead to, without the valves themselves.
  const targets = ends.filter(
    (e) => system.pipes.some((p) => p.to === e.id) && fitting.get(e.id)?.role !== "shutoff",
  );
  const [target, setTarget] = useState<string>("");
  if (targets.length === 0) return null;
  const valves = target ? shutoffsFor(house, trade, target) : [];
  return (
    <section class="pipes__answer" aria-labelledby={`${trade}-close`}>
      <h2 id={`${trade}-close`}>{t("pipes.closeQuestion")}</h2>
      <label for={`${trade}-target`}>{t("pipes.closeFor")}</label>{" "}
      <select
        id={`${trade}-target`}
        value={target}
        onChange={(event) => {
          setTarget(event.currentTarget.value);
        }}
      >
        <option value="">{t("pipes.choose")}</option>
        {targets.map((e) => (
          <option key={e.id} value={e.id}>
            {e.label}
          </option>
        ))}
      </select>
      {target &&
        (valves.length > 0 ? (
          <ol class="pipes__valves">
            {valves.map((v) => (
              <li key={v.id}>
                {endLabel(ends, v.id, t)}
                {v.roomId && rooms.has(v.roomId) && <> · {rooms.get(v.roomId)}</>}
              </li>
            ))}
          </ol>
        ) : (
          <p>{t("pipes.noValve")}</p>
        ))}
      {valves.length > 1 && <p class="note">{t("pipes.nearestFirst")}</p>}
    </section>
  );
}

function FittingsPart({
  house,
  trade,
  rooms,
  language,
  t,
  onAdd,
  onRemove,
}: {
  readonly house: House;
  readonly trade: PipeTrade;
  readonly rooms: ReadonlyMap<string, string>;
  readonly language: Language;
  readonly t: Translate;
  readonly onAdd: (fitting: Fitting) => void;
  readonly onRemove: (fitting: Fitting) => void;
}) {
  const fittings = pipesOf(house, trade).fittings;
  const roles = FITTING_ROLES.filter(
    (r) => trade === "water" || !["filter", "check_valve", "water_heater"].includes(r),
  );
  const [role, setRole] = useState<FittingRole>(fittings.length === 0 ? "entry" : "shutoff");
  const [name, setName] = useState("");
  const [roomId, setRoomId] = useState("");
  const sort = useTableSort<Fitting>({
    name: (f) => localize(f.name, language),
    role: (f) => roleText(f.role, trade, t),
    room: (f) => (f.roomId ? rooms.get(f.roomId) : undefined),
  });
  return (
    <section class="pipes__part" aria-labelledby={`${trade}-fittings`}>
      <h2 id={`${trade}-fittings`}>{t("pipes.fittings")}</h2>
      {fittings.length > 0 && (
        <table>
          <thead>
            <tr>
              <SortHeader sort={sort} column="name" t={t}>
                {t("pipes.name")}
              </SortHeader>
              <SortHeader sort={sort} column="role" t={t}>
                {t("pipes.role")}
              </SortHeader>
              <SortHeader sort={sort} column="room" t={t}>
                {t("pipes.room")}
              </SortHeader>
              <th scope="col">
                <span class="visually-hidden">{t("pipes.remove")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sort.apply(fittings).map((f) => (
              <tr key={f.id} id={equipmentAnchor(f.id)}>
                <td>
                  {localize(f.name, language)}
                  {f.attachedTo && (
                    <>
                      {" · "}
                      <a href={planHref(f.attachedTo)}>{t("equipment.showInPlan")}</a>
                    </>
                  )}
                </td>
                <td>{roleText(f.role, trade, t)}</td>
                <td>{f.roomId ? (rooms.get(f.roomId) ?? "") : ""}</td>
                <td>
                  <button
                    type="button"
                    class="secondary"
                    onClick={() => {
                      onRemove(f);
                    }}
                  >
                    {t("pipes.remove")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form
        class="pipes__form"
        onSubmit={(event) => {
          event.preventDefault();
          const text = name.trim() || roleText(role, trade, t);
          onAdd({
            id: newPipeId(house, trade),
            role,
            name: { [language]: text },
            ...(roomId && { roomId }),
          });
          setName("");
          setRole("shutoff");
        }}
      >
        <div class="pipes__field">
          <label for={`${trade}-role`}>{t("pipes.role")}</label>
          <select
            id={`${trade}-role`}
            value={role}
            onChange={(event) => {
              setRole(event.currentTarget.value as FittingRole);
            }}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleText(r, trade, t)}
              </option>
            ))}
          </select>
        </div>
        <div class="pipes__field">
          <label for={`${trade}-name`}>{t("pipes.name")}</label>
          <input
            id={`${trade}-name`}
            value={name}
            placeholder={roleText(role, trade, t)}
            onInput={(event) => {
              setName(event.currentTarget.value);
            }}
          />
        </div>
        <div class="pipes__field">
          <label for={`${trade}-room`}>{t("pipes.room")}</label>
          <select
            id={`${trade}-room`}
            value={roomId}
            onChange={(event) => {
              setRoomId(event.currentTarget.value);
            }}
          >
            <option value="">{t("pipes.noRoom")}</option>
            {[...rooms].map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" class="primary">
          {t("pipes.addFitting")}
        </button>
      </form>
    </section>
  );
}

function PipesPart({
  house,
  trade,
  ends,
  t,
  onAdd,
  onRemove,
}: {
  readonly house: House;
  readonly trade: PipeTrade;
  readonly ends: readonly PipeEnd[];
  readonly t: Translate;
  readonly onAdd: (pipe: Pipe) => void;
  readonly onRemove: (pipe: Pipe) => void;
}) {
  const pipes = pipesOf(house, trade).pipes;
  const fittings = ends.filter((e) => e.group === "fitting");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [medium, setMedium] = useState<WaterMedium>("cold");
  const [material, setMaterial] = useState("");
  const [dn, setDn] = useState("");
  const sort = useTableSort<(typeof pipes)[number]>({
    from: (p) => endLabel(ends, p.from, t),
    to: (p) => endLabel(ends, p.to, t),
    medium: (p) => (p.medium ? t(`pipes.medium.${p.medium}`) : undefined),
  });
  if (fittings.length === 0) return <p>{t("pipes.fittingFirst")}</p>;
  const size = Number(dn.replace(",", "."));
  const ok = from !== "" && to !== "" && from !== to;
  const endOptions = (list: readonly PipeEnd[]) => (
    <>
      <optgroup label={t("pipes.fittings")}>
        {list
          .filter((e) => e.group === "fitting")
          .map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
      </optgroup>
      <optgroup label={t("pipes.pieces")}>
        {list
          .filter((e) => e.group === "piece")
          .map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
      </optgroup>
    </>
  );
  return (
    <section class="pipes__part" aria-labelledby={`${trade}-pipes`}>
      <h2 id={`${trade}-pipes`}>{t("pipes.pipes")}</h2>
      {pipes.length > 0 && (
        <table>
          <thead>
            <tr>
              <SortHeader sort={sort} column="from" t={t}>
                {t("pipes.from")}
              </SortHeader>
              <SortHeader sort={sort} column="to" t={t}>
                {t("pipes.to")}
              </SortHeader>
              {trade === "water" && (
                <SortHeader sort={sort} column="medium" t={t}>
                  {t("pipes.medium")}
                </SortHeader>
              )}
              <th scope="col">{t("pipes.what")}</th>
              <th scope="col">
                <span class="visually-hidden">{t("pipes.remove")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sort.apply(pipes).map((p) => (
              <tr key={p.id}>
                <td>{endLabel(ends, p.from, t)}</td>
                <td>{endLabel(ends, p.to, t)}</td>
                {trade === "water" && <td>{p.medium ? t(`pipes.medium.${p.medium}`) : ""}</td>}
                <td>
                  {[p.material, p.dn !== undefined ? `DN ${String(p.dn)}` : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </td>
                <td>
                  <button
                    type="button"
                    class="secondary"
                    onClick={() => {
                      onRemove(p);
                    }}
                  >
                    {t("pipes.remove")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form
        class="pipes__form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ok) return;
          onAdd({
            id: newPipeId(house, trade),
            from,
            to,
            ...(trade === "water" && { medium }),
            ...(material.trim() && { material: material.trim() }),
            ...(size > 0 && { dn: size }),
          });
          setTo("");
        }}
      >
        <div class="pipes__field">
          <label for={`${trade}-from`}>{t("pipes.from")}</label>
          <select
            id={`${trade}-from`}
            value={from}
            onChange={(event) => {
              setFrom(event.currentTarget.value);
            }}
          >
            <option value="">{t("pipes.choose")}</option>
            {endOptions(ends)}
          </select>
        </div>
        <div class="pipes__field">
          <label for={`${trade}-to`}>{t("pipes.to")}</label>
          <select
            id={`${trade}-to`}
            value={to}
            onChange={(event) => {
              setTo(event.currentTarget.value);
            }}
          >
            <option value="">{t("pipes.choose")}</option>
            {endOptions(ends.filter((e) => e.id !== from))}
          </select>
        </div>
        {trade === "water" && (
          <div class="pipes__field">
            <label for={`${trade}-medium`}>{t("pipes.medium")}</label>
            <select
              id={`${trade}-medium`}
              value={medium}
              onChange={(event) => {
                setMedium(event.currentTarget.value as WaterMedium);
              }}
            >
              {WATER_MEDIA.map((m) => (
                <option key={m} value={m}>
                  {t(`pipes.medium.${m}`)}
                </option>
              ))}
            </select>
          </div>
        )}
        <div class="pipes__field">
          <label for={`${trade}-material`}>{t("pipes.material")}</label>
          <input
            id={`${trade}-material`}
            value={material}
            placeholder={t(`pipes.materialExample.${trade}`)}
            onInput={(event) => {
              setMaterial(event.currentTarget.value);
            }}
          />
        </div>
        <div class="pipes__field">
          <label for={`${trade}-dn`}>{t("pipes.dn")}</label>
          <input
            id={`${trade}-dn`}
            value={dn}
            inputMode="decimal"
            size={4}
            onInput={(event) => {
              setDn(event.currentTarget.value);
            }}
          />
        </div>
        <button type="submit" class="primary" disabled={!ok}>
          {t("pipes.addPipe")}
        </button>
      </form>
    </section>
  );
}
