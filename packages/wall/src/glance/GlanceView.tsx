import {
  airHints,
  isOutside,
  liveFlow,
  localize,
  openness,
  roomInsideOf,
  type ClimateHistory,
  type Command,
  type Device,
  type DeviceStates,
  type Floor,
  type House,
  type Room,
  type StatusSummary,
} from "@domusvox/core";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { useMaySwitch } from "../access.ts";
import { airText } from "../components/AirLine.tsx";
import { formatList, formatPower, type Language, type Translate } from "../i18n/index.ts";
import { roomNames } from "../room-words.ts";
import {
  driedRooms,
  heatsOutside,
  loadLowered,
  lowerHeating,
  LOWERED,
  openByHand,
  raiseHeating,
  roomLights,
  roomWarmth,
  saveLowered,
  THEMES,
  type Theme,
} from "./facts.ts";
import { GlancePlan } from "./GlancePlan.tsx";
import { NumberPad } from "./NumberPad.tsx";
import "./glance.css";

/** So many open windows or doors get a sentence each; more are counted. */
const SINGLY = 2;
/** The lights go out one after another, so everyone sees what happens. */
const LIGHT_AFTER_LIGHT_MS = 380;
/** How long the goodbye stays before the plan is back. */
const GOODBYE_MS = 12_000;
/** How long an answer to a tap on the plan stays. */
const NOTE_MS = 6000;

type Going = "leave" | "night";

export interface GlanceViewProps {
  readonly house: House;
  readonly floors: readonly Floor[];
  readonly floor: Floor;
  readonly states: DeviceStates;
  readonly summary: StatusSummary;
  readonly history: ClimateHistory;
  readonly language: Language;
  readonly t: Translate;
  /** The home's id, for what this tablet remembers about it. */
  readonly homeId: string;
  readonly demo: boolean;
  readonly pending: ReadonlyMap<string, unknown>;
  readonly error: string | null;
  /** What the house memory says is due, if anything. */
  readonly memoryLine?: string | undefined;
  readonly onCommand: (device: Device, command: Command) => void;
  readonly onFloor: (floorId: string) => void;
}

/** Since when each window or door has stood open, as far as this page saw it open. */
function useOpenSince(states: DeviceStates): ReadonlyMap<string, number> {
  const since = useRef(new Map<string, number>());
  const known = useRef<ReadonlySet<string> | undefined>(undefined);
  const [, setMinute] = useState(0);
  useEffect(() => {
    const open = new Set(
      [...states].flatMap(([id, s]) => (s.kind === "contact" && s.open ? [id] : [])),
    );
    for (const id of open) {
      // What was already open when the page came may be open for hours: no time is claimed.
      if (known.current && !known.current.has(id)) since.current.set(id, Date.now());
    }
    for (const id of since.current.keys()) if (!open.has(id)) since.current.delete(id);
    known.current = open;
  }, [states]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setMinute((n) => n + 1);
    }, 30_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return since.current;
}

/**
 * The home at a glance on the hallway tablet (#850): one large plan of the
 * floor as glowing lines, beside it the time, what matters now in whole
 * sentences, and the few things people do in passing: look at light, air or
 * warmth, leave, go to bed.
 */
export function GlanceView(props: GlanceViewProps) {
  const { house, floor, floors, states, summary, language, t, homeId, pending, onCommand } = props;
  const maySwitch = useMaySwitch();
  const [theme, setTheme] = useState<Theme>("light");
  const [going, setGoing] = useState<Going | undefined>(undefined);
  const [bye, setBye] = useState<Going | undefined>(undefined);
  const [roomId, setRoomId] = useState<string | undefined>(undefined);
  const [heatingRoom, setHeatingRoom] = useState<Room | undefined>(undefined);
  const [more, setMore] = useState(false);
  const [note, setNote] = useState<string | undefined>(undefined);
  const [lowered, setLowered] = useState(() => loadLowered(homeId, localStorage));
  const side = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    },
    [],
  );
  const later = (run: () => void, ms: number) => {
    timers.current.push(window.setTimeout(run, ms));
  };

  useEffect(() => {
    if (note === undefined) return;
    const timer = window.setTimeout(() => {
      setNote(undefined);
    }, NOTE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [note]);
  useEffect(() => {
    if (bye === undefined) return;
    const timer = window.setTimeout(() => {
      setBye(undefined);
    }, GOODBYE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [bye]);
  // What the side column shows changes completely; the focus follows to its heading.
  const page = going ?? bye ?? roomId ?? (more ? "more" : "");
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    side.current?.querySelector<HTMLElement>("[data-focus]")?.focus();
  }, [page]);

  const byId = new Map(house.household.devices.map((d) => [d.id, d]));
  const nameOf = roomNames(house, language, t);
  const send = useCallback(
    (command: Command) => {
      const device = house.household.devices.find((d) => d.id === command.deviceId);
      if (device) onCommand(device, command);
    },
    [house, onCommand],
  );
  const switchLight = (deviceId: string) => {
    const s = states.get(deviceId);
    if (s?.kind !== "light") return;
    send({ deviceId, action: s.on ? "turn_off" : "turn_on" });
  };
  const back = () => {
    setGoing(undefined);
    setBye(undefined);
    setRoomId(undefined);
    setMore(false);
  };

  const go = (how: Going, lower: boolean) => {
    summary.lightsOn.forEach((light, i) => {
      later(() => {
        send({ deviceId: light.id, action: "turn_off" });
      }, i * LIGHT_AFTER_LIGHT_MS);
    });
    if (lower) {
      const { commands, before } = lowerHeating(house, states);
      commands.forEach(send);
      // A thermostat that is down already keeps the value it had before that.
      const kept = { ...lowered, ...before };
      setLowered(kept);
      saveLowered(homeId, kept, localStorage);
    }
    setTheme("light");
    setGoing(undefined);
    setBye(how);
  };

  const room = house.apartment.rooms.find((r) => r.id === roomId);
  const heatingBack = raiseHeating(states, lowered);
  const classes = ["glance", `glance--${theme}`];
  if (going === "night" || bye === "night") classes.push("glance--night");
  if (room) classes.push("glance--room");

  return (
    <main class={classes.join(" ")} data-page={page}>
      <h1 class="visually-hidden">{t("view.glance")}</h1>
      <div class="glance-side" ref={side}>
        {going ? (
          <GoingList
            key={going}
            how={going}
            {...props}
            nameOf={nameOf}
            maySwitch={maySwitch}
            onLight={switchLight}
            onGo={(lower) => {
              go(going, lower);
            }}
            onBack={back}
          />
        ) : bye ? (
          <Goodbye how={bye} {...props} nameOf={nameOf} onBack={back} />
        ) : more ? (
          <More {...props} onBack={back} />
        ) : room ? (
          <>
            <h2 tabIndex={-1} data-focus>
              {localize(room.name, language)}
            </h2>
            <p class="glance-tip">{t(maySwitch ? "glance.tapLamp" : "glance.onlyLook")}</p>
            <RoomButtons
              room={room}
              house={house}
              states={states}
              t={t}
              onLight={switchLight}
              onBack={back}
              maySwitch={maySwitch}
            />
          </>
        ) : (
          <>
            <Clock {...props} />
            <Sentences
              {...props}
              nameOf={nameOf}
              heatingBack={maySwitch && heatingBack.length > 0}
              onHeatingBack={() => {
                heatingBack.forEach(send);
                setLowered({});
                saveLowered(homeId, {}, localStorage);
              }}
            />
            <div class="glance-do">
              <div
                class="glance-tabs glance-tabs--theme"
                role="group"
                aria-label={t("glance.show")}
              >
                {THEMES.map((id) => (
                  <button
                    key={id}
                    type="button"
                    data-theme={id}
                    aria-pressed={theme === id}
                    onClick={() => {
                      setTheme(id);
                    }}
                  >
                    {t(`glance.theme.${id}`)}
                  </button>
                ))}
              </div>
              <div class="glance-pair">
                <button
                  type="button"
                  class="glance-main"
                  onClick={() => {
                    setGoing("leave");
                  }}
                >
                  {t("leaving.button")}
                </button>
                <button
                  type="button"
                  class="glance-plain"
                  onClick={() => {
                    setGoing("night");
                  }}
                >
                  {t("glance.night")}
                </button>
              </div>
              {floors.length > 1 && (
                <div class="glance-tabs" role="group" aria-label={t("floor.label")}>
                  {[...floors]
                    .sort((a, b) => b.level - a.level)
                    .map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={f.id === floor.id}
                        onClick={() => {
                          props.onFloor(f.id);
                        }}
                      >
                        {localize(f.name, language)}
                      </button>
                    ))}
                </div>
              )}
              <div class="glance-pair">
                {/* The same home in two ways; the 3D picture has its own page. */}
                <div class="glance-tabs" role="group" aria-label={t("glance.picture")}>
                  <button type="button" aria-pressed="true">
                    {t("glance.flat")}
                  </button>
                  <a href={`./house-3d.html#floor=${encodeURIComponent(floor.id)}`}>
                    {t("glance.3d")}
                  </a>
                </div>
                <button
                  type="button"
                  class="glance-plain"
                  onClick={() => {
                    setMore(true);
                  }}
                >
                  {t("glance.more")}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      <GlancePlan
        house={house}
        floorId={room?.floorId ?? floor.id}
        states={states}
        theme={going || bye || room ? "light" : theme}
        language={language}
        t={t}
        pending={pending}
        maySwitch={maySwitch}
        only={room}
        onRoomLights={(r) => {
          const { lights, on } = roomLights(house, states, r.id);
          // Any light on: the tap puts all of them out. None on: it lights them all.
          for (const d of lights) {
            const s = states.get(d.id);
            if (s?.kind === "light" && s.on === on > 0)
              send({ deviceId: d.id, action: on > 0 ? "turn_off" : "turn_on" });
          }
        }}
        onLamp={switchLight}
        onOpenRoom={(r) => {
          setRoomId(r.id);
        }}
        onHeating={setHeatingRoom}
        onOpening={() => {
          setNote(t("leaving.closeByHand"));
        }}
      />
      <div role="status" class={note ? "glance-toast" : "visually-hidden"}>
        {note}
      </div>
      <div role="alert" class={props.error ? "glance-toast" : "visually-hidden"}>
        {props.error}
      </div>
      {heatingRoom && (
        <NumberPad
          room={localize(heatingRoom.name, language)}
          warmth={roomWarmth(house, states, heatingRoom.id)}
          language={language}
          t={t}
          onSet={(celsius) => {
            for (const d of roomWarmth(house, states, heatingRoom.id).thermostats) {
              if (byId.has(d.id) && states.get(d.id)?.kind === "thermostat")
                send({ deviceId: d.id, action: "set_temperature", celsius });
            }
            setHeatingRoom(undefined);
          }}
          onClose={() => {
            setHeatingRoom(undefined);
          }}
        />
      )}
    </main>
  );
}

/** Everything shut and dark, said no stronger than DomusVox can see it (#845). */
const quietWords = (summary: StatusSummary, t: Translate) =>
  t(
    !summary.watching
      ? "status.nothingConnected"
      : summary.unseen.length > 0 || summary.unavailable.length > 0
        ? "status.seenGood"
        : "status.allGood",
  );

type NameOf = (roomId: string | undefined) => string;

/** The time, and how cold it is outside if a thermometer hangs there. */
function Clock({ house, states, language, t }: GlanceViewProps) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 10_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  const outside = house.household.devices.flatMap((d) => {
    const s = isOutside(house, d) ? states.get(d.id) : undefined;
    return s?.kind === "temperature" ? [s.celsius] : [];
  })[0];
  return (
    <p class="glance-clock">
      <b>{new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(now)}</b>
      <span>
        {outside === undefined
          ? new Intl.DateTimeFormat(language, {
              weekday: "long",
              day: "numeric",
              month: "long",
            }).format(now)
          : t("glance.outside", {
              temperature: `${new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(outside)}°`,
            })}
      </span>
    </p>
  );
}

/** "Kitchen: the window is open": one per window or door, or how many there are. */
function openSentences(
  { house, states, summary, language, t }: GlanceViewProps,
  nameOf: NameOf,
  since: ReadonlyMap<string, number>,
): string[] {
  const devices = openByHand(house, summary);
  if (devices.length > SINGLY) {
    return [
      t("glance.manyOpen", {
        count: devices.length,
        rooms: formatList(language, [...new Set(devices.map((d) => nameOf(d.roomId)))]),
      }),
    ];
  }
  return devices.map((d) => {
    const s = states.get(d.id);
    const params = { room: nameOf(d.roomId), device: localize(d.name, language) };
    if (s?.kind === "lock") return t("glance.sentence.unlocked", params);
    if (s?.kind === "contact" && openness(s) === "tilted")
      return t("glance.sentence.tilted", params);
    const from = since.get(d.id);
    const minutes = from === undefined ? 0 : Math.floor((Date.now() - from) / 60_000);
    if (d.kind === "gate") return t("glance.sentence.gate", params);
    if (minutes >= 5) {
      return t(d.kind === "window" ? "glance.sentence.windowFor" : "glance.sentence.doorFor", {
        ...params,
        count: minutes,
      });
    }
    return t(d.kind === "window" ? "glance.sentence.window" : "glance.sentence.door", params);
  });
}

/** What matters now, by itself and in whole sentences; nothing to read when all is well. */
function Sentences({
  nameOf,
  heatingBack,
  onHeatingBack,
  ...props
}: GlanceViewProps & {
  readonly nameOf: NameOf;
  readonly heatingBack: boolean;
  readonly onHeatingBack: () => void;
}) {
  const { house, states, summary, history, language, t, memoryLine } = props;
  const since = useOpenSince(states);
  const open = openSentences(props, nameOf, since);
  const lit = [...new Set(summary.lightsOn.map((d) => nameOf(d.roomId)))];
  const now = Date.now();
  const dried = driedRooms(house, states, history, now);
  const outside = heatsOutside(house, states);
  const quiet = open.length === 0 && lit.length === 0;
  return (
    <div class="glance-say">
      <div role="status">
        {quiet && <p class="glance-say__good">{quietWords(summary, t)}</p>}
        {open.map((s) => (
          <p key={s} class="glance-say__open">
            {s}
          </p>
        ))}
        {lit.length > 0 && (
          <p class="glance-say__light">
            {t("glance.sentence.lights", {
              count: lit.length,
              rooms: formatList(language, lit),
            })}
          </p>
        )}
      </div>
      {outside.map((id) => (
        <p key={id}>{t("glance.sentence.heatsOutside", { room: nameOf(id) })}</p>
      ))}
      {airHints(house, states, history, now).map((hint) => (
        <p key={hint.roomId}>{airText(hint, house, language, t)}</p>
      ))}
      {dried.map((id) => (
        <p key={id}>{t("glance.sentence.dry", { room: nameOf(id) })}</p>
      ))}
      {summary.unavailable.length > 0 && (
        <p>{t("status.unavailable", unavailableParams(props, nameOf))}</p>
      )}
      {memoryLine && <p>{memoryLine}</p>}
      {heatingBack && (
        <p>
          {t("glance.lowered", { temperature: `${String(LOWERED)}°` })}{" "}
          <button type="button" class="glance-inline" onClick={onHeatingBack}>
            {t("glance.raise")}
          </button>
        </p>
      )}
    </div>
  );
}

const unavailableParams = ({ summary, language }: GlanceViewProps, nameOf: NameOf) => ({
  count: summary.unavailable.length,
  places: formatList(
    language,
    summary.unavailable
      .slice(0, 3)
      .map((d) => `${localize(d.name, language)} (${nameOf(d.roomId)})`),
  ),
});

/** Before leaving or going to bed: what is still open or on, and the question about the heating. */
function GoingList({
  how,
  nameOf,
  maySwitch,
  onLight,
  onGo,
  onBack,
  ...props
}: GlanceViewProps & {
  readonly how: Going;
  readonly nameOf: NameOf;
  readonly maySwitch: boolean;
  readonly onLight: (deviceId: string) => void;
  readonly onGo: (lower: boolean) => void;
  readonly onBack: () => void;
}) {
  const { house, states, summary, language, t, pending } = props;
  // No answer means the heating stays as it is.
  const [lower, setLower] = useState<boolean | undefined>(undefined);
  const open = openByHand(house, summary);
  const lights = summary.lightsOn;
  const nothing = open.length === 0 && lights.length === 0;
  const canLower = lowerHeating(house, states).commands.length > 0;
  const many = lights.length > 1;
  return (
    <>
      <h2 tabIndex={-1} data-focus>
        {t(nothing ? (how === "leave" ? "glance.allReady" : "glance.night") : "glance.wait")}
      </h2>
      <div class="glance-scroll">
        {nothing && <p class="glance-tip">{quietWords(summary, t)}</p>}
        <ul class="glance-list">
          {open.map((d) => (
            <li key={d.id} class="glance-list__open">
              <b>
                {localize(d.name, language)}, {nameOf(d.roomId)}
              </b>
              <span>{t("glance.byHand")}</span>
            </li>
          ))}
          {lights.map((d) => (
            <li key={d.id}>
              {maySwitch ? (
                <button
                  type="button"
                  disabled={pending.has(d.id)}
                  onClick={() => {
                    onLight(d.id);
                  }}
                >
                  <b>
                    {localize(d.name, language)}, {nameOf(d.roomId)}
                  </b>
                  <span>{t("glance.tapOff")}</span>
                </button>
              ) : (
                <div>
                  <b>
                    {localize(d.name, language)}, {nameOf(d.roomId)}
                  </b>
                </div>
              )}
            </li>
          ))}
        </ul>
        {summary.unseen.length > 0 && (
          <p class="glance-tip">
            {t("glance.lookYourself", {
              rooms: formatList(language, [
                ...new Set(summary.unseen.flatMap((o) => nameOf(roomInsideOf(house, o)?.id) || [])),
              ]),
            })}
          </p>
        )}
      </div>
      <div class="glance-do">
        {canLower && maySwitch && (
          <fieldset class="glance-ask">
            <legend>{t("glance.askHeating")}</legend>
            <div class="glance-tabs">
              <button
                type="button"
                aria-pressed={lower === true}
                onClick={() => {
                  setLower(true);
                }}
              >
                {t("glance.askYes", { temperature: `${String(LOWERED)}°` })}
              </button>
              <button
                type="button"
                aria-pressed={lower === false}
                onClick={() => {
                  setLower(false);
                }}
              >
                {t("glance.askNo")}
              </button>
            </div>
          </fieldset>
        )}
        <button
          type="button"
          class="glance-main"
          onClick={() => {
            onGo(lower === true);
          }}
        >
          {t(
            !maySwitch || lights.length === 0
              ? how === "leave"
                ? "glance.go"
                : "glance.sleep"
              : how === "leave"
                ? "glance.offAndGo"
                : "glance.offAndSleep",
            { count: many ? 2 : 1 },
          )}
        </button>
        <button type="button" class="glance-plain" onClick={onBack}>
          {t("glance.notYet")}
        </button>
      </div>
    </>
  );
}

/** After leaving: what the house looks like now, never more than DomusVox can see. */
function Goodbye({
  how,
  nameOf,
  onBack,
  ...props
}: GlanceViewProps & {
  readonly how: Going;
  readonly nameOf: NameOf;
  readonly onBack: () => void;
}) {
  const { house, summary, language, t } = props;
  const left = [...openByHand(house, summary), ...summary.lightsOn];
  return (
    <>
      <h2 tabIndex={-1} data-focus>
        {t(how === "leave" ? "glance.bye" : "glance.sleepWell")}
      </h2>
      <p class="glance-tip" role="status">
        {left.length === 0
          ? quietWords(summary, t)
          : t("glance.stillOpen", {
              places: formatList(
                language,
                left.map((d) => `${localize(d.name, language)} (${nameOf(d.roomId)})`),
              ),
            })}
      </p>
      <div class="glance-do">
        <button type="button" class="glance-plain" onClick={onBack}>
          {t("glance.backToPlan")}
        </button>
      </div>
    </>
  );
}

/** What is not needed in passing: power use, and the ways to everything else. */
function More({
  house,
  states,
  language,
  t,
  demo,
  floor,
  onBack,
}: GlanceViewProps & { readonly onBack: () => void }) {
  const flow = liveFlow(house, states);
  return (
    <>
      <h2 tabIndex={-1} data-focus>
        {t("glance.more")}
      </h2>
      <div class="glance-scroll">
        {flow?.home !== undefined && (
          <p class="glance-say__good">
            {t("glance.power", { power: formatPower(language, flow.home) })}
          </p>
        )}
        {flow?.solar !== undefined && flow.solar > 0 && (
          <p class="glance-tip">
            {t("glance.solar", { power: formatPower(language, flow.solar) })}
          </p>
        )}
        <ul class="glance-list">
          <li>
            <a href={`#plan/${encodeURIComponent(floor.id)}`}>
              <b>{t("view.plan")}</b>
              <span>{t("glance.planHint")}</span>
            </a>
          </li>
          <li>
            <a href="#list">
              <b>{t("view.list")}</b>
              <span>{t("glance.listHint")}</span>
            </a>
          </li>
        </ul>
        {demo && <p class="glance-tip">{t("app.demoNotice")}</p>}
      </div>
      <div class="glance-do">
        <button type="button" class="glance-main" onClick={onBack}>
          {t("glance.backToPlan")}
        </button>
      </div>
    </>
  );
}

/** All lamps of the opened room at once, and the way back. */
function RoomButtons({
  room,
  house,
  states,
  t,
  onLight,
  onBack,
  maySwitch,
}: {
  readonly room: Room;
  readonly house: House;
  readonly states: DeviceStates;
  readonly t: Translate;
  readonly onLight: (deviceId: string) => void;
  readonly onBack: () => void;
  readonly maySwitch: boolean;
}) {
  const { lights, on } = roomLights(house, states, room.id);
  return (
    <div class="glance-do">
      {maySwitch && (
        <button
          type="button"
          class="glance-plain"
          onClick={() => {
            for (const d of lights) {
              const s = states.get(d.id);
              if (s?.kind === "light" && s.on === on > 0) onLight(d.id);
            }
          }}
        >
          {t(on > 0 ? "glance.allOff" : "glance.allOn")}
        </button>
      )}
      <button type="button" class="glance-main" onClick={onBack}>
        {t("glance.backToPlan")}
      </button>
    </div>
  );
}
