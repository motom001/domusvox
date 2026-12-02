import { setPageTitle } from "../homes/store.ts";
import {
  floorsTopDown,
  HOUSE_SCHEMA,
  localize,
  openingsOnFloor,
  ROOM_USES,
  roomOutline,
  roomMeasures,
  roomsOnFloor,
  sameMeasure,
  setRoomMeasure,
  wallsOnFloor,
  type House,
  type LocalizedName,
  type RoomMeasure,
  type RoomUse,
} from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { Workspace } from "../components/Workspace.tsx";
import {
  createTranslator,
  LANGUAGES,
  type Language,
  type MessageKey,
  type Translate,
} from "../i18n/index.ts";
import { USE_KEY } from "../plan-editor/words.ts";
import { MeasureRoom } from "./MeasureRoom.tsx";
import {
  addWalkRoom,
  firstEntry,
  moveEntry,
  roomRect,
  SIDES,
  wallMiddle,
  type Entry,
  type Side,
} from "./walk.ts";

type Step =
  | "start"
  | "use"
  | "width"
  | "depth"
  | "windows"
  | "next"
  | "pick"
  | "done"
  | "measurePick"
  | "measure";

/** A room walked through, to come back to and go on from. */
interface Visit {
  readonly roomId: string;
  readonly entry: Entry;
  readonly width: number;
  readonly depth: number;
}

interface WalkState {
  readonly step: Step;
  readonly house: House;
  readonly entry: Entry | undefined;
  readonly use: RoomUse;
  readonly width: string;
  readonly depth: string;
  readonly windows: readonly Side[];
  readonly visits: readonly Visit[];
  /** The visit the person stands in when choosing where to go next. */
  readonly at: number;
  /** The room being measured, and the measure open in it (#270). */
  readonly room?: string | undefined;
  readonly measure?: RoomMeasure | undefined;
}

const SIDE_KEY: Record<Side, MessageKey> = {
  left: "walk.left",
  ahead: "walk.ahead",
  right: "walk.right",
};

const parse = (value: string) => Number(value.replace(",", ".").trim());
const sizeOk = (value: string) => {
  const n = parse(value);
  return Number.isFinite(n) && n >= 0.5 && n <= 30;
};

/** A name in every language, from a text key. */
const named = (key: MessageKey, params?: Record<string, string | number>): LocalizedName =>
  Object.fromEntries(LANGUAGES.map((l) => [l, createTranslator(l)(key, params)]));

/** A house with one floor, for a walk without a house yet. */
export function emptyHouse(): House {
  return {
    schema: HOUSE_SCHEMA,
    building: {
      name: "DomusVox",
      floors: [{ id: "ground", level: 0, name: named("walk.groundFloor") }],
    },
    apartment: { rooms: [], walls: [] },
    household: { devices: [] },
  };
}

export interface PlanWalkProps {
  readonly initialLanguage: Language;
  readonly house: House;
  readonly onSave: (house: House) => void;
}

/**
 * A walk through the home (#178), made for the phone: one question per
 * screen, room by room. Each room starts at the door the last one led
 * through, so rooms join up by themselves; the plan grows in a small preview.
 */
export function PlanWalk({ initialLanguage, house: initialHouse, onSave }: PlanWalkProps) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = createTranslator(language);
  const floors = floorsTopDown(initialHouse);
  const [floorId, setFloorId] = useState(floors.at(-1)?.id ?? "ground");
  const [state, setState] = useState<WalkState>({
    step: "start",
    house: initialHouse,
    entry: undefined,
    use: "hallway",
    width: "",
    depth: "",
    windows: [],
    visits: [],
    at: 0,
  });
  const [history, setHistory] = useState<readonly WalkState[]>([]);
  const [problem, setProblem] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setPageTitle(t("walk.title"));
  }, [t]);
  // Each question gets the focus, so a screen reader reads it out.
  useEffect(() => {
    heading.current?.focus();
  }, [state.step, state.at, state.visits.length]);

  const go = (next: Partial<WalkState>) => {
    setHistory([...history, state]);
    setProblem("");
    const merged = { ...state, ...next };
    if (merged.house !== state.house) onSave(merged.house);
    setState(merged);
  };
  const back = () => {
    const last = history.at(-1);
    if (!last) return;
    setHistory(history.slice(0, -1));
    setProblem("");
    if (last.house !== state.house) onSave(last.house);
    setState(last);
  };

  const roomName = (use: RoomUse): LocalizedName => {
    const same = state.house.apartment.rooms.filter(
      (r) => r.floorId === floorId && r.use === use,
    ).length;
    return Object.fromEntries(
      LANGUAGES.map((l) => {
        const word = createTranslator(l)(USE_KEY[use]);
        return [l, same > 0 ? `${word} ${same + 1}` : word];
      }),
    );
  };
  const visitName = (v: Visit) => {
    const room = state.house.apartment.rooms.find((r) => r.id === v.roomId);
    return room ? localize(room.name, language) : v.roomId;
  };

  const addRoomHere = () => {
    if (!state.entry) return;
    const width = parse(state.width);
    const depth = parse(state.depth);
    const result = addWalkRoom(
      state.house,
      floorId,
      state.entry,
      { use: state.use, name: roomName(state.use), width, depth, windows: state.windows },
      (n) => named("edit.newRoom", { n }),
    );
    if (!result.roomId) {
      setProblem(t("walk.cannotAdd"));
      return;
    }
    const visits = [...state.visits, { roomId: result.roomId, entry: state.entry, width, depth }];
    go({
      step: "next",
      house: result.house,
      visits: visits.map((v) => ({ ...v, entry: moveEntry(v.entry, result.by) })),
      at: state.visits.length,
    });
  };

  const goThrough = (side: Side) => {
    const from = state.visits[state.at];
    if (!from) return;
    go({
      step: "use",
      entry: wallMiddle(from.entry, from.width, from.depth, side),
      width: "",
      depth: "",
      windows: [],
    });
  };

  const newName = (n: number) => named("edit.newRoom", { n });
  /** A measured value into the plan; then the next measure opens. False if it does not fit. */
  const setMeasure = (measure: RoomMeasure, value: number): boolean => {
    const roomId = state.room;
    if (!roomId) return false;
    const before = roomMeasures(state.house, roomId);
    const i = before.findIndex((m) => sameMeasure(m.measure, measure));
    const unchanged = Math.abs((before[i]?.value ?? Number.NaN) - value) < 0.0005;
    const house = unchanged
      ? state.house
      : setRoomMeasure(state.house, roomId, measure, value, newName);
    if (house === state.house && !unchanged) return false;
    const after = roomMeasures(house, roomId);
    const j = after.findIndex((m) => sameMeasure(m.measure, measure));
    const next = after[(j >= 0 ? j : i) + 1]?.measure;
    if (unchanged) setState({ ...state, measure: next });
    else go({ house, measure: next });
    return true;
  };

  const floor = floors.find((f) => f.id === floorId);
  const here = state.visits[state.at];
  const roomCount = roomsOnFloor(state.house, floorId).length;
  const measured = state.house.apartment.rooms.find((r) => r.id === state.room);
  const measuredName = measured ? localize(measured.name, language) : "";
  const pending =
    state.entry && (state.step === "depth" || state.step === "windows") && sizeOk(state.width)
      ? roomRect(
          state.entry,
          parse(state.width),
          sizeOk(state.depth) ? parse(state.depth) : parse(state.width),
        )
      : undefined;

  const question = (key: MessageKey, params?: Record<string, string | number>) => (
    <h2 ref={heading} tabIndex={-1} class="walk__question">
      {t(key, params)}
    </h2>
  );

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="walk" t={t}>
        <div class="walk">
          <h1>{t("walk.title")}</h1>
          {state.step !== "measure" && (
            <Preview
              house={state.house}
              floorId={floorId}
              pending={pending}
              t={t}
              language={language}
            />
          )}

          {state.step === "start" && (
            <section class="walk__step">
              {question("walk.qStart")}
              <p>{t("walk.intro")}</p>
              {floors.length > 1 && (
                <label class="walk__field">
                  {t("walk.floor")}
                  <select
                    value={floorId}
                    onChange={(event) => {
                      setFloorId(event.currentTarget.value);
                    }}
                  >
                    {floors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {localize(f.name, language)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <p class="walk__hint">
                {t(roomCount > 0 ? "walk.startNext" : "walk.startFirst", {
                  floor: floor ? localize(floor.name, language) : "",
                })}
              </p>
              <button
                type="button"
                class="primary walk__go"
                onClick={() => {
                  go({ step: "use", entry: firstEntry(state.house, floorId) });
                }}
              >
                {t("walk.begin")}
              </button>
              {roomCount > 0 && (
                <button
                  type="button"
                  class="walk__go"
                  onClick={() => {
                    go({ step: "measurePick" });
                  }}
                >
                  {t("walk.measureRooms")}
                </button>
              )}
            </section>
          )}

          {state.step === "measurePick" && (
            <section class="walk__step">
              {question("walk.qMeasurePick")}
              <p class="walk__hint">{t("walk.measureIntro")}</p>
              <div class="walk__choices">
                {roomsOnFloor(state.house, floorId).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      go({ step: "measure", room: r.id, measure: undefined });
                    }}
                  >
                    {localize(r.name, language)}
                  </button>
                ))}
              </div>
            </section>
          )}

          {state.step === "measure" && state.room && (
            <section class="walk__step">
              {question("walk.qMeasure", { room: measuredName })}
              <MeasureRoom
                house={state.house}
                roomId={state.room}
                selected={state.measure}
                t={t}
                language={language}
                onSelect={(measure) => {
                  setState({ ...state, measure });
                }}
                onSet={setMeasure}
              />
              <div class="walk__more">
                <button
                  type="button"
                  onClick={() => {
                    go({ step: "measurePick", measure: undefined });
                  }}
                >
                  {t("walk.measureOther")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    go({ step: "start", room: undefined, measure: undefined });
                  }}
                >
                  {t("walk.measureDone")}
                </button>
              </div>
            </section>
          )}

          {state.step === "use" && (
            <section class="walk__step">
              {question("walk.qUse")}
              <div class="walk__choices">
                {ROOM_USES.map((use) => (
                  <button
                    key={use}
                    type="button"
                    onClick={() => {
                      go({ step: "width", use });
                    }}
                  >
                    {t(USE_KEY[use])}
                  </button>
                ))}
              </div>
            </section>
          )}

          {(state.step === "width" || state.step === "depth") && (
            <form
              class="walk__step"
              onSubmit={(event) => {
                event.preventDefault();
                const value = state.step === "width" ? state.width : state.depth;
                if (!sizeOk(value)) {
                  setProblem(t("walk.sizeProblem"));
                  return;
                }
                go({ step: state.step === "width" ? "depth" : "windows" });
              }}
            >
              {question(state.step === "width" ? "walk.qWidth" : "walk.qDepth", {
                room: t(USE_KEY[state.use]),
              })}
              <label class="walk__field">
                {t("walk.metres")}
                <input
                  key={state.step}
                  inputMode="decimal"
                  autoComplete="off"
                  value={state.step === "width" ? state.width : state.depth}
                  aria-invalid={problem !== ""}
                  aria-describedby="walk-problem"
                  onInput={(event) => {
                    const value = event.currentTarget.value;
                    setState(
                      state.step === "width"
                        ? { ...state, width: value }
                        : { ...state, depth: value },
                    );
                  }}
                />
              </label>
              <button type="submit" class="primary walk__go">
                {t("walk.next")}
              </button>
            </form>
          )}

          {state.step === "windows" && (
            <section class="walk__step">
              {question("walk.qWindows")}
              <div class="walk__choices walk__choices--sides">
                {SIDES.map((side) => (
                  <button
                    key={side}
                    type="button"
                    aria-pressed={state.windows.includes(side)}
                    onClick={() => {
                      setState({
                        ...state,
                        windows: state.windows.includes(side)
                          ? state.windows.filter((s) => s !== side)
                          : [...state.windows, side],
                      });
                    }}
                  >
                    {t(SIDE_KEY[side])}
                  </button>
                ))}
              </div>
              <button type="button" class="primary walk__go" onClick={addRoomHere}>
                {t(state.windows.length === 0 ? "walk.noWindows" : "walk.next")}
              </button>
            </section>
          )}

          {state.step === "next" && (
            <section class="walk__step">
              {question("walk.qNext", {
                room: here ? visitName(here) : "",
              })}
              <div class="walk__choices walk__choices--sides">
                {SIDES.map((side) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => {
                      goThrough(side);
                    }}
                  >
                    {t("walk.doorTo", { side: t(SIDE_KEY[side]) })}
                  </button>
                ))}
              </div>
              <div class="walk__more">
                {state.visits.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      go({ step: "pick" });
                    }}
                  >
                    {t("walk.otherRoom")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    go({ step: "done" });
                  }}
                >
                  {t("walk.finish")}
                </button>
              </div>
            </section>
          )}

          {state.step === "pick" && (
            <section class="walk__step">
              {question("walk.qPick")}
              <div class="walk__choices">
                {state.visits.map((v, i) => (
                  <button
                    key={v.roomId}
                    type="button"
                    onClick={() => {
                      go({ step: "next", at: i });
                    }}
                  >
                    {visitName(v)}
                  </button>
                ))}
              </div>
            </section>
          )}

          {state.step === "done" && (
            <section class="walk__step">
              {question("walk.qDone", { count: roomCount })}
              <p>{t("walk.doneText")}</p>
              <a class="primary walk__go" href="./plan-editor.html">
                {t("walk.toEditor")}
              </a>
            </section>
          )}

          {problem && (
            <p id="walk-problem" class="walk__problem" role="alert">
              {problem}
            </p>
          )}
          {history.length > 0 && state.step !== "start" && (
            <button type="button" class="walk__back" onClick={back}>
              {t("walk.back")}
            </button>
          )}
        </div>
      </Workspace>
    </>
  );
}

/** The plan so far, small, with the room being described drawn dashed. */
function Preview({
  house,
  floorId,
  pending,
  t,
  language,
}: {
  house: House;
  floorId: string;
  pending: { x: number; y: number; width: number; depth: number } | undefined;
  t: Translate;
  language: Language;
}) {
  const rooms = roomsOnFloor(house, floorId);
  const walls = wallsOnFloor(house, floorId);
  const points = [
    ...rooms.flatMap((r) => roomOutline(r)),
    ...(pending
      ? [
          { x: pending.x, y: pending.y },
          { x: pending.x + pending.width, y: pending.y + pending.depth },
        ]
      : []),
  ];
  if (points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs) - 0.5;
  const y = Math.min(...ys) - 0.5;
  const width = Math.max(...xs) + 0.5 - x;
  const depth = Math.max(...ys) + 0.5 - y;
  const label = Math.max(width, depth) / 22;
  return (
    <svg
      class="walk__preview"
      viewBox={`${x} ${y} ${width} ${depth}`}
      role="img"
      aria-label={t("walk.preview", { count: rooms.length })}
    >
      {rooms.map((r) => (
        <g key={r.id}>
          <polygon
            class="walk__room"
            points={roomOutline(r)
              .map((p) => `${p.x},${p.y}`)
              .join(" ")}
          />
          <text
            class="walk__room-name"
            x={r.area.x + r.area.width / 2}
            y={r.area.y + r.area.depth / 2}
            font-size={label}
          >
            {localize(r.name, language)}
          </text>
        </g>
      ))}
      {walls.map((w) => (
        <line
          key={w.id}
          class="walk__wall"
          x1={w.start.x}
          y1={w.start.y}
          x2={w.end.x}
          y2={w.end.y}
        />
      ))}
      {openingsOnFloor(house, floorId).map((o) => (
        <line
          key={o.id}
          class={`walk__opening walk__opening--${o.kind}`}
          x1={o.start.x}
          y1={o.start.y}
          x2={o.end.x}
          y2={o.end.y}
        />
      ))}
      {pending && (
        <rect
          class="walk__pending"
          x={pending.x}
          y={pending.y}
          width={pending.width}
          height={pending.depth}
        />
      )}
    </svg>
  );
}
