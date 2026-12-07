import { DISPLAY_EVENT, isDark } from "../settings.ts";
import { setPageTitle } from "../homes/store.ts";
import { DeviceControl } from "../components/DeviceControl.tsx";
import { useEmbedAvailable } from "../plan-editor/OpenPlan3D.tsx";
import { OpenPlanView } from "./OpenPlanView.tsx";
import { clueWords, roomNames } from "../room-words.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { floor3dFromHash, homeSubViews } from "../components/subviews.ts";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import {
  compassOf,
  describeRooms,
  localize,
  roomsOnFloor,
  sunDirection,
  sunPosition,
  type Command,
  type Device,
  type DeviceStates,
  type GeoPoint,
  type House,
  type Integration,
} from "@domusvox/core";
import { PendingContext, useCommands } from "../use-commands.ts";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { createTranslator, formatList, type Language } from "../i18n/index.ts";
import { buildHouseScene, sunnyRooms, type HouseScene } from "./scene.ts";
import { LOOKS, lookOf, saveLook, type LookId } from "./looks.ts";
import type { Weather, WeatherHour } from "@domusvox/open-meteo";
import {
  clampView,
  DEFAULT_VIEW,
  HouseRenderer,
  webglAvailable,
  type ScreenPoint,
  type View,
} from "./renderer.ts";

const NO_DEVICES: readonly Device[] = [];
const NO_ROOMS: readonly string[] = [];

export interface HouseChoice {
  /** Switches a light or moves a shutter; missing for a house without a smart home yet. */
  readonly execute?: (command: Command) => Promise<void>;
  readonly id: "demo" | "mine";
  readonly house: House;
  readonly states: () => DeviceStates;
  readonly subscribe: (listener: (states: DeviceStates) => void) => () => void;
  /** Where messages about commands come from ("Homey did not respond"), if it is a smart home. */
  readonly integration?: Integration;
}

/**
 * A made-up place for the demo house in the middle of Germany (no real home),
 * so the sun works before anyone set up their own house.
 */
const DEMO_PLACE: GeoPoint = { lat: 51, lon: 10 };

/** Today at this many minutes after local midnight. */
function todayAt(minutes: number): Date {
  const date = new Date();
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return date;
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const nowMinutes = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

const WEATHER_KEY = "domusvox.house3d.weather";
/** Ask Open-Meteo again after half an hour at the earliest. */
const WEATHER_FRESH_MS = 30 * 60 * 1000;

const AIR_KEY = "domusvox.house3d.air";

/** Whether the air layer is on, on this device (the hallway tablet keeps it). */
function loadAirShown(): boolean {
  try {
    return localStorage.getItem(AIR_KEY) === "on";
  } catch {
    return false;
  }
}

function saveAirShown(on: boolean): void {
  try {
    localStorage.setItem(AIR_KEY, on ? "on" : "off");
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
}

function loadWeatherWanted(): boolean {
  try {
    return localStorage.getItem(WEATHER_KEY) === "on";
  } catch {
    return false;
  }
}

function saveWeatherWanted(on: boolean): void {
  try {
    localStorage.setItem(WEATHER_KEY, on ? "on" : "off");
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
}

type WeatherTools = typeof import("@domusvox/open-meteo");

type WeatherState =
  | { readonly status: "off" | "loading" | "failed" }
  | { readonly status: "ok"; readonly weather: Weather; readonly tools: WeatherTools };

const STEP = { azimuth: 15, elevation: 10, zoom: 1.2 } as const;

/**
 * The early 3D preview of the house (feature F23). The picture is a bonus:
 * everything it shows is also in the text below, and every movement works
 * with buttons and the keyboard as well as with touch.
 */
export function House3D({
  choices,
  initialLanguage,
  initialLook = "natural",
}: {
  choices: readonly HouseChoice[];
  initialLanguage: Language;
  initialLook?: LookId;
}) {
  const [lookId, setLookId] = useState<LookId>(initialLook);
  const lookRef = useRef(lookId);
  lookRef.current = lookId;
  const currentLook = () => lookOf(lookRef.current, isDark());
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [choiceId, setChoiceId] = useState(choices[0]?.id ?? "demo");
  const choice = choices.find((c) => c.id === choiceId) ?? choices[0];
  const [states, setStates] = useState<DeviceStates>(() => choice?.states() ?? new Map());
  const [level, setLevel] = useState<number | null>(null);
  const [roofShown, setRoofShown] = useState(true);
  const [sunShown, setSunShown] = useState(false);
  const [airShown, setAirShown] = useState(loadAirShown);
  const [minutes, setMinutes] = useState(nowMinutes);
  const [weatherWanted, setWeatherWanted] = useState(loadWeatherWanted);
  const [weather, setWeather] = useState<WeatherState>({ status: "off" });
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [labels, setLabels] = useState<readonly (ScreenPoint & { id: string; name: string })[]>([]);
  const [spots, setSpots] = useState<
    readonly (ScreenPoint & { id: string; deviceIds: readonly string[] })[]
  >([]);
  const [supported] = useState(webglAvailable);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<HouseRenderer | null>(null);
  const sceneRef = useRef<HouseScene | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  const house = choice?.house;
  // Commands as in the Hallway View (D53): "switching" until the state answers.
  const integration = useMemo<Integration>(
    () =>
      choice?.integration ?? {
        id: choice?.id ?? "none",
        states: () => choice?.states() ?? new Map(),
        subscribe: (listener) => choice?.subscribe(listener) ?? (() => undefined),
        execute: (command) =>
          choice?.execute
            ? choice.execute(command)
            : Promise.reject(new Error("No smart home connected yet.")),
      },
    [choice],
  );
  const {
    pending,
    error: commandError,
    onCommand,
  } = useCommands(integration, house?.household.devices ?? NO_DEVICES, states, t, language);
  const scene = useMemo(() => (house ? buildHouseScene(house, states) : null), [house, states]);
  sceneRef.current = scene;

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("house3d.title"));
  }, [language, t]);

  // The floor shown is part of the address (#floor=<id>), so the views tree can lead to it.
  const levelFromHash = (): number | null => {
    const id = floor3dFromHash(window.location.hash);
    return house?.building.floors.find((f) => f.id === id)?.level ?? null;
  };

  useEffect(() => {
    if (!choice) return;
    setStates(choice.states());
    setLevel(levelFromHash());
    return choice.subscribe(setStates);
  }, [choice]);

  useEffect(() => {
    const follow = () => {
      setLevel(levelFromHash());
    };
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
    };
  });

  const sayRoomOf = house ? roomNames(house, language, t) : undefined;
  const nameOf = (roomId: string) => {
    const name = sayRoomOf?.(roomId) ?? "";
    return name === "" ? roomId : name;
  };
  const nameRef = useRef(nameOf);
  nameRef.current = nameOf;
  const roomOf = (deviceId: string) =>
    house?.household.devices.find((d) => d.id === deviceId)?.roomId;
  const roomOfRef = useRef(roomOf);
  roomOfRef.current = roomOf;
  const levelRef = useRef(level);
  levelRef.current = level;

  // Room names follow the picture: placed after every new frame.
  const placeLabels = () => {
    const renderer = rendererRef.current;
    const current = sceneRef.current;
    if (!renderer || !current) return;
    const shownLevel = levelRef.current ?? Math.max(...current.floors.map((f) => f.level));
    const floorIds = new Set(current.floors.filter((f) => f.level === shownLevel).map((f) => f.id));
    setLabels(
      current.labels
        .filter((l) => floorIds.has(l.floorId))
        .map((l) => ({
          id: l.roomId,
          name: nameRef.current(l.roomId),
          ...renderer.project(l.position.x, l.height + 0.3, l.position.y),
        })),
    );
    // Lights and shutters to tap, and windows and doors that are open (#115), gathered
    // per room just above the room's name so the buttons never cover each other.
    const tappable = current.markers.filter(
      (m) =>
        floorIds.has(m.floorId) &&
        (m.kind === "light" || m.kind === "shutter" || m.state === "open"),
    );
    setSpots(
      current.labels
        .filter((l) => floorIds.has(l.floorId))
        .map((l) => ({
          id: l.roomId,
          deviceIds: tappable
            .filter((m) => roomOfRef.current(m.deviceId) === l.roomId)
            .map((m) => m.deviceId),
          ...renderer.project(l.position.x, l.height + 0.3, l.position.y),
        }))
        .filter((spot) => spot.deviceIds.length > 0),
    );
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!supported || !canvas) return;
    let renderer: HouseRenderer;
    try {
      renderer = new HouseRenderer(canvas, placeLabels);
    } catch {
      return;
    }
    rendererRef.current = renderer;
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const recolour = () => {
      if (sceneRef.current) renderer.setScene(sceneRef.current, currentLook());
    };
    dark.addEventListener("change", recolour);
    // Light or dark chosen in the Display menu (#272).
    document.addEventListener(DISPLAY_EVENT, recolour);
    return () => {
      dark.removeEventListener("change", recolour);
      document.removeEventListener(DISPLAY_EVENT, recolour);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [supported]);

  useEffect(() => {
    if (scene) rendererRef.current?.setScene(scene, currentLook());
  }, [scene, lookId]);

  useEffect(() => {
    rendererRef.current?.setLevel(level);
  }, [level]);

  const place = house?.building.site?.location ?? DEMO_PLACE;
  // openPlan3D's view mode when the container serves it; else our own simpler 3D.
  const openPlan = useEmbedAvailable();
  const [tappedRoom, setTappedRoom] = useState<string | undefined>(undefined);
  const sun = useMemo(() => sunPosition(place, todayAt(minutes)), [place, minutes]);

  // Weather only after the person switched it on; the package loads on demand.
  const placeKey = `${String(place.lat)},${String(place.lon)}`;
  const weatherRef = useRef(weather);
  weatherRef.current = weather;
  useEffect(() => {
    if (!sunShown || !weatherWanted) return;
    const known = weatherRef.current;
    if (known.status === "ok" && Date.now() - known.weather.fetchedAt < WEATHER_FRESH_MS) return;
    let cancelled = false;
    setWeather({ status: "loading" });
    import("@domusvox/open-meteo")
      .then(async (tools) => {
        const fetched = await tools.fetchWeather(place);
        if (cancelled) return;
        setWeather(
          fetched.hours.length > 0
            ? { status: "ok", weather: fetched, tools }
            : { status: "failed" },
        );
      })
      .catch(() => {
        if (!cancelled) setWeather({ status: "failed" });
      });
    return () => {
      cancelled = true;
    };
    // Asked again when switched on, for another house, or when the data is old.
  }, [sunShown, weatherWanted, placeKey]);

  const hour: WeatherHour | undefined =
    weatherWanted && weather.status === "ok"
      ? weather.tools.weatherAt(weather.weather, minutes)
      : undefined;
  const share = hour && weather.status === "ok" ? weather.tools.sunShare(hour) : 1;

  useEffect(() => {
    const strength =
      sun.altitude > 0
        ? Math.min(1, 0.25 + Math.sin((sun.altitude * Math.PI) / 180) * 1.2) * share
        : 0;
    rendererRef.current?.setSun(sunShown ? { direction: sunDirection(sun), strength } : null);
  }, [sunShown, sun, scene, share]);

  useEffect(() => {
    rendererRef.current?.setRoof(roofShown);
  }, [roofShown]);

  useEffect(() => {
    rendererRef.current?.setView(view);
  }, [view]);

  useEffect(() => {
    placeLabels();
    // Language change: new names, same positions.
  }, [language]);

  const move = (change: Partial<{ azimuth: number; elevation: number; zoom: number }>) => {
    setView((v) => {
      return clampView({
        azimuth: v.azimuth + (change.azimuth ?? 0),
        elevation: v.elevation + (change.elevation ?? 0),
        zoom: v.zoom * (change.zoom ?? 1),
      });
    });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const actions: Record<string, () => void> = {
      ArrowLeft: () => {
        move({ azimuth: -STEP.azimuth });
      },
      ArrowRight: () => {
        move({ azimuth: STEP.azimuth });
      },
      ArrowUp: () => {
        move({ elevation: STEP.elevation });
      },
      ArrowDown: () => {
        move({ elevation: -STEP.elevation });
      },
      "+": () => {
        move({ zoom: 1 / STEP.zoom });
      },
      "=": () => {
        move({ zoom: 1 / STEP.zoom });
      },
      "-": () => {
        move({ zoom: STEP.zoom });
      },
      Home: () => {
        setView(DEFAULT_VIEW);
      },
    };
    const action = actions[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };
  const onPointerMove = (event: PointerEvent) => {
    const map = pointers.current;
    const last = map.get(event.pointerId);
    if (!last) return;
    const now = { x: event.clientX, y: event.clientY };
    if (map.size === 1) {
      move({ azimuth: -(now.x - last.x) * 0.4, elevation: (now.y - last.y) * 0.3 });
    } else if (map.size === 2) {
      const other = [...map.entries()].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(last.x - other.x, last.y - other.y);
        const after = Math.hypot(now.x - other.x, now.y - other.y);
        if (before > 0 && after > 0) move({ zoom: before / after });
      }
    }
    map.set(event.pointerId, now);
  };
  const onPointerUp = (event: PointerEvent) => {
    pointers.current.delete(event.pointerId);
  };

  if (!choice || !house || !scene) return null;
  const floorsBottomUp = [...house.building.floors].sort((a, b) => a.level - b.level);
  const sunny = sunnyRooms(house, states, sun).map((id) => {
    const room = house.apartment.rooms.find((r) => r.id === id);
    return room ? localize(room.name, language) : id;
  });
  const sunText =
    sun.altitude <= 0
      ? t("house3d.sunDown", { time: clock(minutes) })
      : `${t("house3d.sunAt", {
          direction: t(`compass.${compassOf(sun.azimuth)}`),
          height: Math.round(sun.altitude),
        })} ${
          share < 0.3
            ? t("house3d.sunHidden")
            : sunny.length > 0
              ? t("house3d.sunnyRooms", { rooms: formatList(language, sunny) })
              : t("house3d.noSunnyRooms")
        }${house.building.site?.location ? "" : ` ${t("house3d.demoPlace")}`}`;
  const weatherText =
    hour && weather.status === "ok"
      ? t("house3d.weatherAt", {
          sky: t(`house3d.sky.${weather.tools.skyOf(hour)}`),
          clouds: Math.round(hour.cloudCover),
          temperature: hour.temperature.toLocaleString(language, { maximumFractionDigits: 1 }),
          rain:
            hour.precipitation > 0
              ? t("house3d.rainAmount", {
                  mm: hour.precipitation.toLocaleString(language, { maximumFractionDigits: 1 }),
                })
              : t("house3d.noRain"),
        })
      : undefined;
  // Each room also in everyday words (#62): its windows, the side they face, a door to the outside.
  const words = describeRooms(house);
  // Two rooms with the same name (two scanned "Bedroom"s) get the words that tell them apart.
  const sayRoom = roomNames(house, language, t);
  const where = (roomId: string, name: string, area: number) => {
    const room = words.find((w) => w.roomId === roomId);
    const said = sayRoom(roomId);
    const shown = said === "" ? name : said;
    const size = area.toLocaleString(language);
    const clues = room
      ? clueWords(
          house,
          room,
          room.windows > 0 ? ["windows", "side", "outsideDoor"] : ["outsideDoor"],
          language,
          t,
        )
      : "";
    return clues
      ? t("house3d.roomWhere", { room: shown, area: size, where: clues })
      : t("house3d.room", { room: shown, area: size });
  };
  const roomCount = house.apartment.rooms.length;

  return (
    <PendingContext.Provider value={pending}>
      <AppHeader area="home" t={t} language={language} onLanguage={setLanguage} />
      <Workspace
        area="home"
        current="3d"
        t={t}
        sub={homeSubViews(house, language, t, {
          page: "3d",
          floorId:
            level === null ? undefined : house.building.floors.find((f) => f.level === level)?.id,
        })}
      >
        <div class="house3d">
          <header class="house3d__header">
            <h1>
              {t("house3d.title")} <span class="house3d__badge">{t("house3d.early")}</span>
            </h1>
          </header>
          <UpdateNotice t={t} />
          <p>{t("house3d.intro")}</p>

          <div class="house3d__controls">
            {choices.length > 1 && (
              <div class="segmented" role="group" aria-label={t("house3d.houseLabel")}>
                {/* The title is shown as well, so the rows can be told apart at a glance. */}
                <span class="segmented__title" aria-hidden="true">
                  {t("house3d.houseLabel")}
                </span>
                {choices.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={c.id === choice.id}
                    onClick={() => {
                      setChoiceId(c.id);
                    }}
                  >
                    {t(c.id === "demo" ? "house3d.demoHouse" : "house3d.myHome")}
                  </button>
                ))}
              </div>
            )}
            {floorsBottomUp.length > 1 && (
              <div class="segmented only-narrow" role="group" aria-label={t("house3d.floorLabel")}>
                {/* The title is shown as well, so the rows can be told apart at a glance. */}
                <span class="segmented__title" aria-hidden="true">
                  {t("house3d.floorLabel")}
                </span>
                <button
                  type="button"
                  aria-pressed={level === null}
                  onClick={() => {
                    setLevel(null);
                    window.history.replaceState(null, "", "#floor=all");
                  }}
                >
                  {t("house3d.allFloors")}
                </button>
                {floorsBottomUp.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={level === f.level}
                    onClick={() => {
                      setLevel(f.level);
                      window.history.replaceState(null, "", `#floor=${encodeURIComponent(f.id)}`);
                    }}
                  >
                    {localize(f.name, language)}
                  </button>
                ))}
              </div>
            )}
            <div class="segmented" role="group" aria-label={t("house3d.lookLabel")}>
              {/* The title is shown as well, so the rows can be told apart at a glance. */}
              <span class="segmented__title" aria-hidden="true">
                {t("house3d.lookLabel")}
              </span>
              {LOOKS.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={id === lookId}
                  onClick={() => {
                    setLookId(id);
                    saveLook(id);
                  }}
                >
                  {t(`house3d.look.${id}`)}
                </button>
              ))}
            </div>
            {scene.roof && (
              <button
                type="button"
                class="toggle"
                aria-pressed={roofShown}
                onClick={() => {
                  setRoofShown(!roofShown);
                }}
              >
                {t("house3d.roof")}
              </button>
            )}
            <button
              type="button"
              class="toggle"
              aria-pressed={sunShown}
              onClick={() => {
                setSunShown(!sunShown);
              }}
            >
              {t("house3d.sun")}
            </button>
            {supported && openPlan && (
              <button
                type="button"
                class="toggle"
                aria-pressed={airShown}
                onClick={() => {
                  setAirShown(!airShown);
                  saveAirShown(!airShown);
                }}
              >
                {t("house3d.air")}
              </button>
            )}
          </div>

          {sunShown && (
            <div class="house3d__sun">
              <label class="house3d__time">
                <span>{t("house3d.time", { time: clock(minutes) })}</span>
                <input
                  type="range"
                  min={0}
                  max={1439}
                  step={15}
                  value={minutes}
                  aria-valuetext={clock(minutes)}
                  onInput={(event) => {
                    setMinutes(Number(event.currentTarget.value));
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setMinutes(nowMinutes());
                }}
              >
                {t("house3d.now")}
              </button>
              <button
                type="button"
                class="toggle"
                aria-pressed={weatherWanted}
                onClick={() => {
                  setWeatherWanted(!weatherWanted);
                  saveWeatherWanted(!weatherWanted);
                }}
              >
                {t("house3d.weather")}
              </button>
              <p class="house3d__sunText">{sunText}</p>
              <div class="house3d__weather" role="status">
                {!weatherWanted && <p>{t("house3d.weatherNote")}</p>}
                {weatherWanted && weather.status === "loading" && (
                  <p>{t("house3d.weatherLoading")}</p>
                )}
                {weatherWanted && weather.status === "failed" && (
                  <p>{t("house3d.weatherFailed")}</p>
                )}
                {weatherText && (
                  <p>
                    {weatherText}{" "}
                    <a href="https://open-meteo.com/" rel="noopener noreferrer" target="_blank">
                      {t("house3d.weatherSource")}
                    </a>
                  </p>
                )}
              </div>
            </div>
          )}

          {supported && openPlan ? (
            <>
              {/* The house as the editor draws it (#298); a tap on a room shows its devices. */}
              <div class="house3d__stage">
                <OpenPlanView
                  house={house}
                  states={states}
                  place={place}
                  air={airShown}
                  sunny={sunShown && share >= 0.3 ? sunnyRooms(house, states, sun) : NO_ROOMS}
                  language={language}
                  t={t}
                  onRoom={setTappedRoom}
                />
              </div>
              {tappedRoom && (
                <section class="house3d__room" aria-labelledby="house3d-room" aria-live="polite">
                  <h2 id="house3d-room">{nameOf(tappedRoom)}</h2>
                  {house.household.devices.filter((d) => d.roomId === tappedRoom).length === 0 ? (
                    <p>{t("house3d.roomNoDevices")}</p>
                  ) : (
                    <div class="house3d__room-list">
                      {house.household.devices
                        .filter((d) => d.roomId === tappedRoom)
                        .map((device) => (
                          <DeviceControl
                            key={device.id}
                            device={device}
                            state={states.get(device.id)}
                            roomName={nameOf(device.roomId)}
                            language={language}
                            t={t}
                            variant="plan"
                            onCommand={onCommand}
                          />
                        ))}
                    </div>
                  )}
                </section>
              )}
              <div role="alert" class={commandError ? "alert" : "visually-hidden"}>
                {commandError}
              </div>
            </>
          ) : supported ? (
            <>
              <div class="house3d__stage">
                {/* A focusable 3D view that takes arrow keys, drag and pinch. The buttons below
              offer the same moves, and the text further down holds all it shows. */}
                {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
                <div
                  class="house3d__view"
                  role="application"
                  aria-roledescription={t("house3d.viewRole")}
                  aria-label={t("house3d.viewLabel", {
                    house: localize(house.building.name, language),
                  })}
                  aria-describedby="house3d-keys"
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                  tabIndex={0}
                  data-azimuth={Math.round(view.azimuth)}
                  data-elevation={Math.round(view.elevation)}
                  onKeyDown={onKeyDown}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                  onWheel={(event) => {
                    event.preventDefault();
                    move({ zoom: event.deltaY > 0 ? STEP.zoom : 1 / STEP.zoom });
                  }}
                >
                  <canvas ref={canvasRef} class="house3d__canvas" aria-hidden="true" />
                  <div class="house3d__labels" aria-hidden="true">
                    {labels
                      .filter((l) => l.visible)
                      .map((l) => (
                        <span
                          key={l.id}
                          class="house3d__label"
                          style={{ left: `${String(l.x)}px`, top: `${String(l.y)}px` }}
                        >
                          {l.name}
                        </span>
                      ))}
                  </div>
                </div>
                {/* Devices in the picture work like the buttons in the Hallway View, also by keyboard. */}
                <div class="house3d__devices" role="group" aria-label={t("house3d.devicesLabel")}>
                  {spots
                    .filter((spot) => spot.visible)
                    .map((spot) => (
                      <div
                        key={spot.id}
                        class="house3d__room-devices"
                        style={{ left: `${String(spot.x)}px`, top: `${String(spot.y)}px` }}
                      >
                        {spot.deviceIds.map((id) => {
                          const device = house.household.devices.find((d) => d.id === id);
                          if (!device) return null;
                          return (
                            <div key={id} class="house3d__device">
                              <DeviceControl
                                device={device}
                                state={states.get(device.id)}
                                roomName={nameOf(device.roomId)}
                                language={language}
                                t={t}
                                variant="plan"
                                onCommand={onCommand}
                              />
                            </div>
                          );
                        })}
                      </div>
                    ))}
                </div>
              </div>
              <div role="alert" class={commandError ? "alert" : "visually-hidden"}>
                {commandError}
              </div>
              <p id="house3d-keys" class="house3d__hint">
                {t("house3d.keys")}
              </p>
              <div class="house3d__buttons" role="group" aria-label={t("house3d.moveLabel")}>
                <button
                  type="button"
                  onClick={() => {
                    move({ azimuth: -STEP.azimuth });
                  }}
                >
                  {t("house3d.turnLeft")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    move({ azimuth: STEP.azimuth });
                  }}
                >
                  {t("house3d.turnRight")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    move({ elevation: STEP.elevation });
                  }}
                >
                  {t("house3d.fromAbove")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    move({ elevation: -STEP.elevation });
                  }}
                >
                  {t("house3d.fromSide")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    move({ zoom: 1 / STEP.zoom });
                  }}
                >
                  {t("house3d.closer")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    move({ zoom: STEP.zoom });
                  }}
                >
                  {t("house3d.further")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setView(DEFAULT_VIEW);
                  }}
                >
                  {t("house3d.reset")}
                </button>
              </div>
            </>
          ) : (
            <p class="house3d__notice" role="status">
              {t("house3d.noWebgl")}
            </p>
          )}

          <section class="house3d__text" aria-labelledby="house3d-text">
            <h2 id="house3d-text">{t("house3d.textHeading")}</h2>
            <p>
              {t("house3d.summary", {
                house: localize(house.building.name, language),
                floors: t("house3d.floors", { count: floorsBottomUp.length }),
                rooms: t("house3d.rooms", { count: roomCount }),
              })}
              {scene.hasShell && ` ${t("house3d.shell")}`}
            </p>
            {scene.plot.length > 0 && (
              <p>
                {t("house3d.plot", {
                  buildings: formatList(
                    language,
                    scene.plot.map((b) =>
                      t("house3d.plotBuilding", {
                        name: b.name,
                        floors: t("house3d.floors", { count: b.levels }),
                      }),
                    ),
                  ),
                })}
              </p>
            )}
            {[...floorsBottomUp].reverse().map((floor) => {
              const rooms = roomsOnFloor(house, floor.id);
              return (
                <section key={floor.id} aria-labelledby={`house3d-floor-${floor.id}`}>
                  <h3 id={`house3d-floor-${floor.id}`}>{localize(floor.name, language)}</h3>
                  {rooms.length === 0 ? (
                    <p>{t("house3d.noRooms")}</p>
                  ) : (
                    <ul>
                      {rooms.map((room) => {
                        const label = scene.labels.find((l) => l.roomId === room.id);
                        const lit = scene.areas.find((a) => a.roomId === room.id)?.lit ?? false;
                        return (
                          <li key={room.id}>
                            {where(room.id, localize(room.name, language), label?.area ?? 0)}
                            {lit && ` ${t("house3d.lightOn")}`}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
            {sunShown && <p>{sunText}</p>}
            {sunShown && weatherText && <p>{weatherText}</p>}
            <p>{t("house3d.limits")}</p>
          </section>
        </div>
      </Workspace>
    </PendingContext.Provider>
  );
}
