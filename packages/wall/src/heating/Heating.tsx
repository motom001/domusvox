import {
  BURNS_IN_ROOM,
  CIRCUIT_TYPES,
  COMBUSTION_AIR,
  HEAT_SOURCE_KINDS,
  SURFACE_KINDS,
  activeHome,
  heatingHints,
  isOutside,
  heatingOf,
  localize,
  newHeatingId,
  putHeatSource,
  putHeatingCircuit,
  putHeatingSurface,
  putManifold,
  removeHeatingPart,
  type CircuitType,
  type CombustionAir,
  type HeatSource,
  type HeatSourceKind,
  type HeatingCircuit,
  type HeatingSurface,
  type House,
  type Manifold,
  type ManifoldOutlet,
  type SurfaceKind,
} from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { SortHeader, useTableSort } from "../components/SortableTable.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type Translate } from "../i18n/index.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";
import { Balance } from "./Balance.tsx";
import { WallBuildup } from "./WallBuildup.tsx";
import { Chimneys } from "./Chimneys.tsx";
import { HeatPump } from "./HeatPump.tsx";
import { heatPartName, heatTargets, roomsHeat, sourceKindName, surfaceKindName } from "./texts.ts";
import { equipmentAnchor, planHref, useEquipmentTarget } from "../plan-editor/plan-links.ts";

type Editing =
  | { readonly part: "source"; readonly item?: HeatSource }
  | { readonly part: "circuit"; readonly item?: HeatingCircuit }
  | { readonly part: "manifold"; readonly item?: Manifold }
  | { readonly part: "surface"; readonly item?: HeatingSurface };

/**
 * The heating (#478): how each room gets warm, the heat sources with their
 * circuits, and each manifold as a row of numbered loops like the label in
 * its cabinet. In the Workbench every part can be added, changed and removed;
 * in Home it is only shown.
 */
export function Heating({
  initialLanguage,
  atHome = false,
}: {
  readonly initialLanguage: Language;
  readonly atHome?: boolean;
}) {
  const area = atHome ? "home" : "workbench";
  const current = atHome ? "heating-home" : "heating";
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const index = useMemo(loadHomes, []);
  const open = activeHome(index);
  const [house, setHouse] = useState<House | undefined>(() => {
    const own = loadOwnHouse();
    return own.kind === "mine" ? own.house : undefined;
  });
  // Opened from the floor plan on one row (#equipment-…): that row in view.
  useEquipmentTarget(house !== undefined);
  const [editing, setEditing] = useState<Editing | undefined>();
  const [outlet, setOutlet] = useState<{ manifoldId: string; number: number } | undefined>();
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState<House | undefined>();

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.heating"), open?.name ?? null);
  }, [language, t, open?.name]);

  const save = (next: House) => {
    saveSetup({ ...loadSetup(), house: next }, "heating");
    setHouse(next);
  };
  const remove = (id: string, what: string) => {
    if (!house) return;
    setUndo(house);
    save(removeHeatingPart(house, id));
    setEditing(undefined);
    setOutlet(undefined);
    setMessage(t("heating.removed", { what }));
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
          <div class="fuse-box">
            <h1>{t("view.heating")}</h1>
            <p>
              {t("fuse.noHome")} <a href="./setup.html">{t("view.setup")}</a>
            </p>
          </div>
        </Workspace>
      </>
    );
  }

  const h = heatingOf(house);
  const empty = h.heatSources.length + h.circuits.length + h.manifolds.length === 0;
  const name = (id: string) => heatPartName(house, id, language, t);
  const hints = heatingHints(house);
  const chosen = outlet && h.manifolds.find((m) => m.id === outlet.manifoldId);

  return (
    <>
      {header}
      <Workspace area={area} current={current} t={t}>
        <div class="fuse-box">
          <h1>{t("view.heating")}</h1>
          <UpdateNotice t={t} />
          <p>{atHome ? t("heating.introHome") : t("heating.intro")}</p>
          {empty && atHome && (
            <p>
              {t("heating.nothingYet")} <a href="./heating.html">{t("heating.setUpInWorkbench")}</a>
            </p>
          )}

          {!atHome && !editing && (
            <div class="fuse-box__bar" role="group" aria-label={t("heating.add")}>
              {(["source", "circuit", "manifold", "surface"] as const).map((part) => (
                <button
                  key={part}
                  type="button"
                  onClick={() => {
                    setEditing({ part });
                  }}
                >
                  {t(`heating.add.${part}`)}
                </button>
              ))}
            </div>
          )}

          {editing && (
            <PartForm
              house={house}
              editing={editing}
              language={language}
              t={t}
              onSave={(next, what) => {
                save(next);
                setEditing(undefined);
                setMessage(t("heating.saved", { what }));
              }}
              onRemove={editing.item ? remove : undefined}
              onCancel={() => {
                setEditing(undefined);
              }}
            />
          )}

          <p class="fuse-box__message" role="status" aria-live="polite">
            {message}
            {undo && (
              <>
                {" "}
                <button
                  type="button"
                  onClick={() => {
                    save(undo);
                    setUndo(undefined);
                    setMessage(t("fuse.undone"));
                  }}
                >
                  {t("fuse.undo")}
                </button>
              </>
            )}
          </p>

          <RoomsHeat house={house} language={language} t={t} />

          {h.heatSources.map((source) => (
            <section
              key={source.id}
              id={equipmentAnchor(source.id)}
              class="fuse-box__circuits"
              aria-label={name(source.id)}
            >
              <div class="fuse-box__bar">
                <h2>{name(source.id)}</h2>
                <span class="note">
                  {[
                    sourceKindName(source.kind, t),
                    source.power && t("heating.kw", { kw: source.power }),
                    source.combustionAir && t(`heating.air.${source.combustionAir}`),
                    source.waterJacket && t("heating.waterJacket"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {!atHome && source.attachedTo && (
                  <a class="secondary" href={planHref(source.attachedTo)}>
                    {t("equipment.showInPlan")}
                  </a>
                )}
                {!atHome && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditing({ part: "source", item: source });
                    }}
                  >
                    {t("heating.change")}
                  </button>
                )}
              </div>
              {h.circuits
                .filter((c) => c.heatSourceId === source.id)
                .map((circuit) => (
                  <CircuitCard
                    key={circuit.id}
                    house={house}
                    circuit={circuit}
                    language={language}
                    t={t}
                    onEdit={
                      atHome
                        ? undefined
                        : () => {
                            setEditing({ part: "circuit", item: circuit });
                          }
                    }
                  />
                ))}
            </section>
          ))}
          {h.circuits
            .filter((c) => !c.heatSourceId || !h.heatSources.some((s) => s.id === c.heatSourceId))
            .map((circuit) => (
              <CircuitCard
                key={circuit.id}
                house={house}
                circuit={circuit}
                language={language}
                t={t}
                onEdit={
                  atHome
                    ? undefined
                    : () => {
                        setEditing({ part: "circuit", item: circuit });
                      }
                }
              />
            ))}

          {h.manifolds.map((manifold) => (
            <section
              key={manifold.id}
              id={equipmentAnchor(manifold.id)}
              class="fuse-box__legend"
              aria-label={name(manifold.id)}
            >
              <div class="fuse-box__bar">
                <h2>{name(manifold.id)}</h2>
                {manifold.circuitId && <span class="note">{name(manifold.circuitId)}</span>}
                {!atHome && manifold.attachedTo && (
                  <a class="secondary" href={planHref(manifold.attachedTo)}>
                    {t("equipment.showInPlan")}
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    window.print();
                  }}
                >
                  {t("fuse.print")}
                </button>
                {!atHome && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const number = Math.max(0, ...manifold.outlets.map((o) => o.number)) + 1;
                        save(
                          putManifold(house, {
                            ...manifold,
                            outlets: [...manifold.outlets, { number }],
                          }),
                        );
                        setOutlet({ manifoldId: manifold.id, number });
                        setMessage(t("heating.outletAdded", { number }));
                      }}
                    >
                      {t("heating.addOutlet")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditing({ part: "manifold", item: manifold });
                      }}
                    >
                      {t("heating.change")}
                    </button>
                  </>
                )}
              </div>
              <div class="fuse-box__board">
                <div
                  class="fuse-box__rail"
                  role="group"
                  aria-label={t("heating.outlets")}
                  style={{
                    gridTemplateColumns: `repeat(${String(Math.max(4, manifold.outlets.length))}, minmax(4.5rem, 1fr))`,
                  }}
                >
                  {manifold.outlets.map((o) => (
                    <button
                      key={o.number}
                      type="button"
                      class="fuse-box__module"
                      style={{ gridRow: "1" }}
                      aria-pressed={
                        outlet?.manifoldId === manifold.id && outlet.number === o.number
                      }
                      onClick={() => {
                        setOutlet(
                          outlet?.manifoldId === manifold.id && outlet.number === o.number
                            ? undefined
                            : { manifoldId: manifold.id, number: o.number },
                        );
                      }}
                    >
                      <span class="fuse-box__label">{o.number}</span>
                      <span class="fuse-box__name">
                        {o.feeds ? name(o.feeds) : t("heating.noTarget")}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <table>
                <thead>
                  <tr>
                    <th scope="col">{t("heating.loop")}</th>
                    <th scope="col">{t("heating.heats")}</th>
                    <th scope="col">{t("heating.length")}</th>
                    <th scope="col">{t("heating.actuator")}</th>
                  </tr>
                </thead>
                <tbody>
                  {manifold.outlets.map((o) => (
                    <tr key={o.number}>
                      <td>{o.number}</td>
                      <td>{o.feeds ? name(o.feeds) : t("heating.noTarget")}</td>
                      <td>{o.length ? t("heating.metres", { m: o.length }) : ""}</td>
                      <td>
                        {o.actuatorId
                          ? localize(
                              house.household.devices.find((d) => d.id === o.actuatorId)?.name ??
                                o.actuatorId,
                              language,
                            )
                          : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}

          {chosen && !atHome && (
            <OutletDetails
              house={house}
              manifold={chosen}
              number={outlet.number}
              language={language}
              t={t}
              onChange={(next) => {
                save(
                  putManifold(house, {
                    ...chosen,
                    outlets: chosen.outlets.map((o) => (o.number === next.number ? next : o)),
                  }),
                );
              }}
              onRemove={() => {
                setUndo(house);
                save(
                  putManifold(house, {
                    ...chosen,
                    outlets: chosen.outlets.filter((o) => o.number !== outlet.number),
                  }),
                );
                setOutlet(undefined);
                setMessage(t("heating.outletRemoved", { number: outlet.number }));
              }}
              onClose={() => {
                setOutlet(undefined);
              }}
            />
          )}

          {h.surfaces.length > 0 && (
            <section class="fuse-box__switches" aria-labelledby="heating-surfaces">
              <h2 id="heating-surfaces">{t("heating.surfaces")}</h2>
              <ul class="fuse-box__chips">
                {h.surfaces.map((s) => (
                  <li key={s.id}>
                    {surfaceKindName(s.kind, t)} ·{" "}
                    {localize(
                      house.apartment.rooms.find((r) => r.id === s.roomId)?.name ?? s.roomId,
                      language,
                    )}
                    {s.spacing ? ` · ${t("heating.spacingShort", { cm: s.spacing })}` : ""}
                    {!atHome && (
                      <>
                        {" "}
                        <button
                          type="button"
                          onClick={() => {
                            setEditing({ part: "surface", item: s });
                          }}
                        >
                          {t("heating.change")}
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Chimneys
            house={house}
            language={language}
            t={t}
            atHome={atHome}
            onSave={(next, text) => {
              setUndo(house);
              save(next);
              setMessage(text);
            }}
          />

          <WallBuildup
            house={house}
            language={language}
            t={t}
            atHome={atHome}
            onSave={(next, text) => {
              setUndo(house);
              save(next);
              setMessage(text);
            }}
          />

          <Balance
            house={house}
            language={language}
            t={t}
            atHome={atHome}
            onSave={(next, text) => {
              setUndo(house);
              save(next);
              setMessage(text);
            }}
          />

          <HeatPump
            house={house}
            language={language}
            t={t}
            atHome={atHome}
            onSave={(next, text) => {
              setUndo(house);
              save(next);
              setMessage(text);
            }}
          />

          {hints.length > 0 && (
            <section aria-labelledby="heating-hints">
              <h2 id="heating-hints">{t("heating.hints")}</h2>
              <ul>
                {hints.map((hint) => (
                  <li key={`${hint.kind}-${hint.id}-${String(hint.outlet ?? "")}`}>
                    {t(`heating.hint.${hint.kind}`, {
                      what: name(hint.id),
                      number: hint.outlet ?? 0,
                    })}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p class="note">{t("heating.safety")}</p>
        </div>
      </Workspace>
    </>
  );
}

/** How every room gets warm, as a table that also reads well with a screen reader. */
function RoomsHeat({
  house,
  language,
  t,
}: {
  readonly house: House;
  readonly language: Language;
  readonly t: Translate;
}) {
  const all = roomsHeat(house, language, t);
  const sort = useTableSort<(typeof all)[number]>({
    room: (r) => r.name,
    warmedBy: (r) => (r.lines.length > 0 ? r.lines.join("; ") : undefined),
  });
  if (all.every((r) => r.lines.length === 0)) return null;
  const rooms = sort.apply(all);
  return (
    <section class="fuse-box__legend" aria-labelledby="heating-rooms">
      <h2 id="heating-rooms">{t("heating.rooms")}</h2>
      <table>
        <thead>
          <tr>
            <SortHeader sort={sort} column="room" t={t}>
              {t("heating.room")}
            </SortHeader>
            <SortHeader sort={sort} column="warmedBy" t={t}>
              {t("heating.warmedBy")}
            </SortHeader>
          </tr>
        </thead>
        <tbody>
          {rooms.map((r) => (
            <tr key={r.roomId}>
              <td>{r.name}</td>
              <td>{r.lines.length > 0 ? r.lines.join("; ") : t("heating.notHeated")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function CircuitCard({
  house,
  circuit,
  language,
  t,
  onEdit,
}: {
  readonly house: House;
  readonly circuit: HeatingCircuit;
  readonly language: Language;
  readonly t: Translate;
  readonly onEdit: (() => void) | undefined;
}) {
  const manifolds = heatingOf(house).manifolds.filter((m) => m.circuitId === circuit.id);
  const feeds = [...manifolds.map((m) => m.id), ...(circuit.feeds ?? [])];
  return (
    <div class="fuse-box__circuit">
      <h3>{localize(circuit.name, language)}</h3>
      <p class="note">
        {[
          circuit.type && t(`heating.type.${circuit.type}`),
          circuit.flowTemperature !== undefined &&
            t("heating.temperatures", {
              flow: circuit.flowTemperature,
              back: circuit.returnTemperature ?? "–",
            }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {feeds.length > 0 && (
        <ul class="fuse-box__chips" aria-label={t("heating.feeds")}>
          {feeds.map((id) => (
            <li key={id}>{heatPartName(house, id, language, t)}</li>
          ))}
        </ul>
      )}
      {onEdit && (
        <button type="button" onClick={onEdit}>
          {t("heating.change")}
        </button>
      )}
    </div>
  );
}

function OutletDetails({
  house,
  manifold,
  number,
  language,
  t,
  onChange,
  onRemove,
  onClose,
}: {
  readonly house: House;
  readonly manifold: Manifold;
  readonly number: number;
  readonly language: Language;
  readonly t: Translate;
  readonly onChange: (outlet: ManifoldOutlet) => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}) {
  const o = manifold.outlets.find((x) => x.number === number);
  if (!o) return null;
  const targets = heatTargets(house, language, t);
  const rooms = house.apartment.rooms;
  const without = (key: keyof ManifoldOutlet): ManifoldOutlet =>
    Object.fromEntries(Object.entries(o).filter(([k]) => k !== key)) as unknown as ManifoldOutlet;
  return (
    <section class="fuse-box__details" aria-labelledby="heating-outlet">
      <div class="fuse-box__details-head">
        <h2 id="heating-outlet">
          {t("heating.outletOf", { number, manifold: localize(manifold.name, language) })}
        </h2>
        <button type="button" onClick={onClose}>
          {t("heating.close")}
        </button>
      </div>
      <div class="fuse-box__grid">
        <label class="fuse-box__field">
          {t("heating.heats")}
          <select
            value={o.feeds ?? ""}
            onChange={(e) => {
              const v = e.currentTarget.value;
              onChange(v ? { ...o, feeds: v } : without("feeds"));
            }}
          >
            <option value="">{t("heating.noTarget")}</option>
            {targets.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
            {rooms
              .filter((r) => !targets.some((x) => x.roomId === r.id && x.id.startsWith("surface")))
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {localize(r.name, language)}
                </option>
              ))}
          </select>
        </label>
        <label class="fuse-box__field">
          {t("heating.lengthField")}
          <input
            type="number"
            inputMode="decimal"
            min={1}
            max={300}
            value={o.length ?? ""}
            onInput={(e) => {
              const v = Number(e.currentTarget.value);
              onChange(v > 0 ? { ...o, length: v } : without("length"));
            }}
          />
        </label>
        <label class="fuse-box__field">
          {t("heating.actuator")}
          <select
            value={o.actuatorId ?? ""}
            onChange={(e) => {
              const v = e.currentTarget.value;
              onChange(v ? { ...o, actuatorId: v } : without("actuatorId"));
            }}
          >
            <option value="">{t("heating.noActuator")}</option>
            {/* Heating sits indoors: devices outside (#614) drive no heating. */}
            {house.household.devices
              .filter((d) => !isOutside(house, d) || d.id === o.actuatorId)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {localize(d.name, language)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div class="fuse-box__actions">
        <button type="button" onClick={onRemove}>
          {t("heating.removeOutlet")}
        </button>
      </div>
    </section>
  );
}

/** Adds or changes a heat source, a circuit, a manifold or a heated surface. */
function PartForm({
  house,
  editing,
  language,
  t,
  onSave,
  onRemove,
  onCancel,
}: {
  readonly house: House;
  readonly editing: Editing;
  readonly language: Language;
  readonly t: Translate;
  readonly onSave: (house: House, what: string) => void;
  readonly onRemove: ((id: string, what: string) => void) | undefined;
  readonly onCancel: () => void;
}) {
  const h = heatingOf(house);
  const item = editing.item;
  const [name, setName] = useState(
    item && "name" in item ? localize(item.name, language) : t(`heating.default.${editing.part}`),
  );
  const [roomId, setRoomId] = useState(item && "roomId" in item ? (item.roomId ?? "") : "");
  const [kind, setKind] = useState<HeatSourceKind>(
    editing.part === "source" ? (editing.item?.kind ?? "gas_boiler") : "gas_boiler",
  );
  const [air, setAir] = useState<CombustionAir | "">(
    editing.part === "source" ? (editing.item?.combustionAir ?? "") : "",
  );
  const [jacket, setJacket] = useState(
    editing.part === "source" ? (editing.item?.waterJacket ?? false) : false,
  );
  const [power, setPower] = useState(editing.part === "source" ? (editing.item?.power ?? 0) : 0);
  const [sourceId, setSourceId] = useState(
    editing.part === "circuit" ? (editing.item?.heatSourceId ?? h.heatSources[0]?.id ?? "") : "",
  );
  const [type, setType] = useState<CircuitType>(
    editing.part === "circuit" ? (editing.item?.type ?? "direct") : "direct",
  );
  const [flow, setFlow] = useState(
    editing.part === "circuit" ? (editing.item?.flowTemperature ?? 0) : 0,
  );
  const [back, setBack] = useState(
    editing.part === "circuit" ? (editing.item?.returnTemperature ?? 0) : 0,
  );
  const [radiators, setRadiators] = useState<readonly string[]>(
    editing.part === "circuit" ? (editing.item?.feeds ?? []) : [],
  );
  const [circuitId, setCircuitId] = useState(
    editing.part === "manifold" ? (editing.item?.circuitId ?? h.circuits[0]?.id ?? "") : "",
  );
  const [outlets, setOutlets] = useState(
    editing.part === "manifold" ? (editing.item?.outlets.length ?? 4) : 4,
  );
  const [surfaceKind, setSurfaceKind] = useState<SurfaceKind>(
    editing.part === "surface" ? (editing.item?.kind ?? "floor") : "floor",
  );
  const [spacing, setSpacing] = useState(
    editing.part === "surface" ? (editing.item?.spacing ?? 0) : 0,
  );
  const radiatorChoices = heatTargets(house, language, t).filter(
    (x) => !x.id.startsWith("surface"),
  );
  const label = item ? t(`heating.change.${editing.part}`) : t(`heating.add.${editing.part}`);
  const named = name.trim() || t(`heating.default.${editing.part}`);

  const submit = () => {
    const room = roomId ? { roomId } : {};
    if (editing.part === "source") {
      const id = editing.item?.id ?? newHeatingId(house, "heat");
      const burns = BURNS_IN_ROOM.includes(kind);
      const next: HeatSource = {
        ...(editing.item?.attachedTo && { attachedTo: editing.item.attachedTo }),
        ...(editing.item?.feeds && jacket && { feeds: editing.item.feeds }),
        ...(editing.item?.chimneyId && burns && { chimneyId: editing.item.chimneyId }),
        id,
        name: named,
        kind,
        ...room,
        ...(burns && air && { combustionAir: air }),
        ...((kind === "wood_stove" || kind === "fireplace") && { waterJacket: jacket }),
        ...(power > 0 && { power }),
      };
      onSave(putHeatSource(house, next), named);
    } else if (editing.part === "circuit") {
      const next: HeatingCircuit = {
        id: editing.item?.id ?? newHeatingId(house, "hc"),
        name: named,
        ...(sourceId && { heatSourceId: sourceId }),
        type,
        ...(flow > 0 && { flowTemperature: flow }),
        ...(back > 0 && back < flow && { returnTemperature: back }),
        ...(radiators.length > 0 && { feeds: radiators }),
      };
      onSave(putHeatingCircuit(house, next), named);
    } else if (editing.part === "manifold") {
      const before = editing.item?.outlets ?? [];
      const count = Math.max(1, Math.min(32, outlets));
      const next: Manifold = {
        ...(editing.item?.attachedTo && { attachedTo: editing.item.attachedTo }),
        ...(editing.item?.pipe && { pipe: editing.item.pipe }),
        id: editing.item?.id ?? newHeatingId(house, "manifold"),
        name: named,
        ...(circuitId && { circuitId }),
        ...room,
        outlets: Array.from(
          { length: count },
          (_, i) => before.find((o) => o.number === i + 1) ?? { number: i + 1 },
        ),
      };
      onSave(putManifold(house, next), named);
    } else if (roomId) {
      const next: HeatingSurface = {
        ...(editing.item?.outline && { outline: editing.item.outline }),
        id: editing.item?.id ?? newHeatingId(house, "surface"),
        roomId,
        kind: surfaceKind,
        ...(spacing >= 5 && { spacing }),
      };
      onSave(putHeatingSurface(house, next), surfaceKindName(surfaceKind, t));
    }
  };

  const roomSelect = (required: boolean) => (
    <label class="fuse-box__field">
      {t("heating.room")}
      <select
        value={roomId}
        required={required}
        onChange={(e) => {
          setRoomId(e.currentTarget.value);
        }}
      >
        {!required && <option value="">{t("heating.noRoom")}</option>}
        {required && roomId === "" && <option value="">{t("heating.pickRoom")}</option>}
        {house.apartment.rooms.map((r) => (
          <option key={r.id} value={r.id}>
            {localize(r.name, language)}
          </option>
        ))}
      </select>
    </label>
  );
  const number = (
    text: string,
    value: number,
    set: (n: number) => void,
    min: number,
    max: number,
  ) => (
    <label class="fuse-box__field">
      {text}
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value > 0 ? value : ""}
        onInput={(e) => {
          set(Number(e.currentTarget.value));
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
        submit();
      }}
    >
      <h2>{label}</h2>
      {editing.part !== "surface" && (
        <label class="fuse-box__field">
          {t("fuse.name")}
          <input
            value={name}
            onInput={(e) => {
              setName(e.currentTarget.value);
            }}
          />
        </label>
      )}

      {editing.part === "source" && (
        <>
          <label class="fuse-box__field">
            {t("heating.kind")}
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.currentTarget.value as HeatSourceKind);
              }}
            >
              {HEAT_SOURCE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {sourceKindName(k, t)}
                </option>
              ))}
            </select>
          </label>
          {roomSelect(false)}
          {BURNS_IN_ROOM.includes(kind) && (
            <fieldset class="fuse-box__field">
              <legend>{t("heating.airQuestion")}</legend>
              {COMBUSTION_AIR.map((a) => (
                <label key={a} class="fuse-box__check">
                  <input
                    type="radio"
                    name="air"
                    checked={air === a}
                    onChange={() => {
                      setAir(a);
                    }}
                  />
                  {t(`heating.air.${a}`)}
                </label>
              ))}
            </fieldset>
          )}
          {(kind === "wood_stove" || kind === "fireplace") && (
            <label class="fuse-box__check">
              <input
                type="checkbox"
                checked={jacket}
                onChange={(e) => {
                  setJacket(e.currentTarget.checked);
                }}
              />
              {t("heating.waterJacket")}
            </label>
          )}
          {number(t("heating.powerField"), power, setPower, 1, 1000)}
        </>
      )}

      {editing.part === "circuit" && (
        <>
          <label class="fuse-box__field">
            {t("heating.source")}
            <select
              value={sourceId}
              onChange={(e) => {
                setSourceId(e.currentTarget.value);
              }}
            >
              <option value="">{t("heating.noSource")}</option>
              {h.heatSources.map((s) => (
                <option key={s.id} value={s.id}>
                  {localize(s.name, language)}
                </option>
              ))}
            </select>
          </label>
          <fieldset class="fuse-box__field">
            <legend>{t("heating.typeQuestion")}</legend>
            {CIRCUIT_TYPES.map((c) => (
              <label key={c} class="fuse-box__check">
                <input
                  type="radio"
                  name="type"
                  checked={type === c}
                  onChange={() => {
                    setType(c);
                  }}
                />
                {t(`heating.type.${c}`)}
              </label>
            ))}
          </fieldset>
          {number(t("heating.flowField"), flow, setFlow, 15, 95)}
          {number(t("heating.returnField"), back, setBack, 15, 95)}
          {radiatorChoices.length > 0 && (
            <fieldset class="fuse-box__field">
              <legend>{t("heating.radiatorsQuestion")}</legend>
              {radiatorChoices.map((r) => (
                <label key={r.id} class="fuse-box__check">
                  <input
                    type="checkbox"
                    checked={radiators.includes(r.id)}
                    onChange={(e) => {
                      const on = e.currentTarget.checked;
                      setRadiators((before) =>
                        on ? [...before, r.id] : before.filter((x) => x !== r.id),
                      );
                    }}
                  />
                  {r.label}
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}

      {editing.part === "manifold" && (
        <>
          <label class="fuse-box__field">
            {t("heating.circuit")}
            <select
              value={circuitId}
              onChange={(e) => {
                setCircuitId(e.currentTarget.value);
              }}
            >
              <option value="">{t("heating.noCircuit")}</option>
              {h.circuits.map((c) => (
                <option key={c.id} value={c.id}>
                  {localize(c.name, language)}
                </option>
              ))}
            </select>
          </label>
          {roomSelect(false)}
          {number(t("heating.outletCount"), outlets, setOutlets, 1, 32)}
        </>
      )}

      {editing.part === "surface" && (
        <>
          {roomSelect(true)}
          <fieldset class="fuse-box__field">
            <legend>{t("heating.surfaceQuestion")}</legend>
            {SURFACE_KINDS.map((k) => (
              <label key={k} class="fuse-box__check">
                <input
                  type="radio"
                  name="surface"
                  checked={surfaceKind === k}
                  onChange={() => {
                    setSurfaceKind(k);
                  }}
                />
                {surfaceKindName(k, t)}
              </label>
            ))}
          </fieldset>
          {number(t("heating.spacingField"), spacing, setSpacing, 5, 40)}
        </>
      )}

      <div class="fuse-box__actions">
        <button type="submit" class="primary">
          {item ? t("fuse.save") : t("heating.create")}
        </button>
        <button type="button" onClick={onCancel}>
          {t("fuse.cancel")}
        </button>
        {item && onRemove && (
          <button
            type="button"
            onClick={() => {
              onRemove(item.id, "name" in item ? localize(item.name, language) : label);
            }}
          >
            {t("heating.remove")}
          </button>
        )}
      </div>
    </form>
  );
}
