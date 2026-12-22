import { sunPosition, type GeoPoint, type StatusSummary } from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import { formatTemperature, type Language, type Translate } from "../i18n/index.ts";
import { statusLook, type StatusText } from "../status-text.ts";
import { Icon } from "./Icon.tsx";
import { LOOK_ICONS } from "./StatusLine.tsx";

/** The weather switch of the 3D view; the calm screen asks for weather only when it is on. */
const WEATHER_KEY = "domusvox.house3d.weather";
/** Ask Open-Meteo again after half an hour at the earliest. */
const WEATHER_EVERY_MS = 30 * 60 * 1000;
/** Moves the content a little this often, so the screen does not burn in. */
const SHIFT_EVERY_MS = 3 * 60 * 1000;
const SHIFT_PX = 24;

/** How long nobody has to touch the tablet before it calms down: ?idle=<seconds>, else a minute. */
export function idleDelayMs(): number {
  const seconds = Number(new URLSearchParams(window.location.search).get("idle"));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60_000;
}

/** Night: the sun is below the horizon where the house stands, or 21 to 6 o'clock without a place. */
export function isNight(place: GeoPoint | undefined, now: Date): boolean {
  if (place) return sunPosition(place, now).altitude < -3;
  const hour = now.getHours();
  return hour >= 21 || hour < 6;
}

function weatherWanted(): boolean {
  try {
    return localStorage.getItem(WEATHER_KEY) === "on";
  } catch {
    return false;
  }
}

interface Outside {
  readonly celsius: number;
  readonly sky: string;
}

export interface CalmScreenProps {
  readonly summary: StatusSummary;
  readonly text: StatusText;
  readonly t: Translate;
  readonly language: Language;
  /** Where the house stands, for night and weather. */
  readonly place: GeoPoint | undefined;
  /** What the house memory says is due (#408), as its own calm line; nothing when none is due. */
  readonly memoryLine?: string | undefined;
  /** Called when the calm screen comes, e.g. to close an open room panel. */
  readonly onCalm?: () => void;
}

/**
 * The calm screen on the wall (#191): after a while without a touch, the
 * tablet shows the time, the date, the weather outside if switched on, and
 * the state of the home in one line. Something that needs attention stays
 * on it, in words and colour. It is dark and dimmer at night and moves a
 * little now and then against burn-in. Any touch or key brings the home back;
 * that touch does nothing else.
 */
export function CalmScreen({
  summary,
  text,
  t,
  language,
  place,
  memoryLine,
  onCalm,
}: CalmScreenProps) {
  const [calm, setCalm] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const [outside, setOutside] = useState<Outside | undefined>(undefined);
  const onCalmRef = useRef(onCalm);
  onCalmRef.current = onCalm;

  // Calm after the idle time without a touch, a key or a mouse move.
  useEffect(() => {
    const delay = idleDelayMs();
    let timer = window.setTimeout(() => {
      setCalm(true);
    }, delay);
    const awake = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setCalm(true);
      }, delay);
    };
    const events = ["pointerdown", "keydown", "pointermove", "wheel"] as const;
    for (const e of events) document.addEventListener(e, awake, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const e of events) document.removeEventListener(e, awake);
    };
  }, []);

  useEffect(() => {
    if (calm) onCalmRef.current?.();
  }, [calm]);

  // The clock, and a small move against burn-in, only while calm.
  useEffect(() => {
    if (!calm) return;
    setNow(new Date());
    const tick = window.setInterval(() => {
      setNow(new Date());
    }, 15_000);
    const move = window.setInterval(() => {
      setShift({
        x: Math.round((Math.random() * 2 - 1) * SHIFT_PX),
        y: Math.round((Math.random() * 2 - 1) * SHIFT_PX),
      });
    }, SHIFT_EVERY_MS);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(move);
    };
  }, [calm]);

  // The weather outside, only when switched on (in the 3D view) and the house has a place.
  const placeKey = place ? `${String(place.lat)},${String(place.lon)}` : "";
  useEffect(() => {
    if (!calm || !place || !weatherWanted()) return;
    let cancelled = false;
    const ask = () => {
      import("@domusvox/open-meteo")
        .then(async (tools) => {
          const weather = await tools.fetchWeather(place);
          const d = new Date();
          const hour = tools.weatherAt(weather, d.getHours() * 60 + d.getMinutes());
          if (!cancelled && hour)
            setOutside({
              celsius: hour.temperature,
              sky: t(`house3d.sky.${tools.skyOf(hour)}`),
            });
        })
        .catch(() => {
          // No weather then; the calm screen works without it.
        });
    };
    ask();
    const again = window.setInterval(ask, WEATHER_EVERY_MS);
    return () => {
      cancelled = true;
      window.clearInterval(again);
    };
    // Asked again for another place only.
  }, [calm, placeKey]);

  if (!calm) return null;
  const night = isNight(place, now);
  const time = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(
    now,
  );
  const date = new Intl.DateTimeFormat(language, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(now);

  return (
    <button
      type="button"
      class={`calm calm--${statusLook(summary)}${night ? " calm--night" : ""}`}
      onClick={() => {
        setCalm(false);
      }}
      onKeyDown={() => {
        setCalm(false);
      }}
      // The whole screen is the button; the first focus goes there so a key also wakes it.
      ref={(el) => {
        el?.focus({ preventScroll: true });
      }}
    >
      <span
        class="calm__content"
        style={{ transform: `translate(${String(shift.x)}px, ${String(shift.y)}px)` }}
      >
        {/* Read first, so the button says what a tap does; the visible text follows. */}
        <span class="visually-hidden">{t("calm.wake")}: </span>
        <span class="calm__time">{time}</span>
        <span class="calm__date">{date}</span>
        {outside && (
          <span class="calm__weather">
            {t("calm.outside", {
              temperature: formatTemperature(language, outside.celsius),
              sky: outside.sky,
            })}
          </span>
        )}
        <span class="calm__status">
          <Icon name={LOOK_ICONS[statusLook(summary)]} />
          <span>
            <span class="calm__headline">{text.headline}</span>
            {text.lines.length > 0 && <span class="calm__lines">{text.lines.join(" · ")}</span>}
          </span>
        </span>
        {memoryLine && <span class="calm__memory">{memoryLine}</span>}
      </span>
    </button>
  );
}
