import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { pickLanguage } from "../settings.ts";
import { localize, roomsOnFloor, type DeviceStates, type House } from "@domusvox/core";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { createTranslator, languageName, type Language } from "../i18n/index.ts";
import { buildHouseScene, type HouseScene } from "./scene.ts";
import {
  clampView,
  DEFAULT_VIEW,
  HouseRenderer,
  webglAvailable,
  type Palette,
  type ScreenPoint,
  type View,
} from "./renderer.ts";

export interface HouseChoice {
  readonly id: "demo" | "mine";
  readonly house: House;
  readonly states: () => DeviceStates;
  readonly subscribe: (listener: (states: DeviceStates) => void) => () => void;
}

/** Colours from the Hallway View's theme, so light, dark and high contrast carry over. */
function paletteFromTheme(): Palette {
  const style = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const open = v("--open-bg", "#b3261e");
  return {
    background: v("--bg", "#f6f5f2"),
    room: v("--room", "#ffffff"),
    roomLit: v("--active-bg", "#ffd75e"),
    slab: v("--surface", "#ffffff"),
    wall: v("--border", "#8a8a92"),
    shell: v("--muted", "#4a4a50"),
    window: v("--focus", "#1a5fd6"),
    door: v("--wall", "#3a3a40"),
    markers: {
      on: v("--active-bg", "#ffd75e"),
      off: v("--border", "#8a8a92"),
      open,
      closed: v("--ok-text", "#0d4a22"),
      down: v("--accent", "#2f3fb8"),
      up: v("--border", "#8a8a92"),
      unknown: v("--border", "#8a8a92"),
    },
  };
}

const STEP = { azimuth: 15, elevation: 10, zoom: 1.2 } as const;

/**
 * The early 3D preview of the house (feature F23). The picture is a bonus:
 * everything it shows is also in the text below, and every movement works
 * with buttons and the keyboard as well as with touch.
 */
export function House3D({
  choices,
  initialLanguage,
}: {
  choices: readonly HouseChoice[];
  initialLanguage: Language;
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const otherLanguage: Language = language === "de" ? "en" : "de";
  const [choiceId, setChoiceId] = useState(choices[0]?.id ?? "demo");
  const choice = choices.find((c) => c.id === choiceId) ?? choices[0];
  const [states, setStates] = useState<DeviceStates>(() => choice?.states() ?? new Map());
  const [level, setLevel] = useState<number | null>(null);
  const [roofShown, setRoofShown] = useState(true);
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  const [labels, setLabels] = useState<readonly (ScreenPoint & { id: string; name: string })[]>([]);
  const [supported] = useState(webglAvailable);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<HouseRenderer | null>(null);
  const sceneRef = useRef<HouseScene | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  const house = choice?.house;
  const scene = useMemo(() => (house ? buildHouseScene(house, states) : null), [house, states]);
  sceneRef.current = scene;

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${t("house3d.title")} · DomusVox`;
  }, [language, t]);

  useEffect(() => {
    if (!choice) return;
    setStates(choice.states());
    setLevel(null);
    return choice.subscribe(setStates);
  }, [choice]);

  const nameOf = (roomId: string) => {
    const room = house?.apartment.rooms.find((r) => r.id === roomId);
    return room ? localize(room.name, language) : roomId;
  };
  const nameRef = useRef(nameOf);
  nameRef.current = nameOf;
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
          ...renderer.project(l.position.x, l.height + 2.6, l.position.y),
        })),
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
      if (sceneRef.current) renderer.setScene(sceneRef.current, paletteFromTheme());
    };
    dark.addEventListener("change", recolour);
    return () => {
      dark.removeEventListener("change", recolour);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [supported]);

  useEffect(() => {
    if (scene) rendererRef.current?.setScene(scene, paletteFromTheme());
  }, [scene]);

  useEffect(() => {
    rendererRef.current?.setLevel(level);
  }, [level]);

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
  const roomCount = house.apartment.rooms.length;

  return (
    <main class="house3d">
      <UpdateNotice t={t} />
      <header class="house3d__header">
        <h1>
          {t("house3d.title")} <span class="house3d__badge">{t("house3d.early")}</span>
        </h1>
        <button
          type="button"
          lang={otherLanguage}
          onClick={() => {
            setLanguage(otherLanguage);
            pickLanguage(otherLanguage);
          }}
        >
          {languageName(otherLanguage)}
        </button>
      </header>
      <p>{t("house3d.intro")}</p>

      <div class="house3d__controls">
        {choices.length > 1 && (
          <div class="segmented" role="group" aria-label={t("house3d.houseLabel")}>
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
          <div class="segmented" role="group" aria-label={t("house3d.floorLabel")}>
            <button
              type="button"
              aria-pressed={level === null}
              onClick={() => {
                setLevel(null);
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
                }}
              >
                {localize(f.name, language)}
              </button>
            ))}
          </div>
        )}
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
      </div>

      {supported ? (
        <>
          {/* A focusable 3D view that takes arrow keys, drag and pinch. The buttons below
              offer the same moves, and the text further down holds all it shows. */}
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
          <div
            class="house3d__view"
            role="application"
            aria-roledescription={t("house3d.viewRole")}
            aria-label={t("house3d.viewLabel", { house: localize(house.building.name, language) })}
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
                        {t("house3d.room", {
                          room: localize(room.name, language),
                          area: (label?.area ?? 0).toLocaleString(language),
                        })}
                        {lit && ` ${t("house3d.lightOn")}`}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
        <p>{t("house3d.limits")}</p>
      </section>

      <p class="house3d__back">
        <a href="./">{t("scan.back")}</a>
        {" · "}
        <a href="./setup.html">{t("app.setup")}</a>
      </p>
    </main>
  );
}
