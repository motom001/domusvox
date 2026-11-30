import { UpdateNotice } from "./components/UpdateNotice.tsx";
import {
  localize,
  summarize,
  type Command,
  type Device,
  type Floor,
  type House,
  type Integration,
} from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { FloorPlan } from "./components/FloorPlan.tsx";
import { RoomList } from "./components/RoomList.tsx";
import { StatusLine } from "./components/StatusLine.tsx";
import { createTranslator, languageName, LANGUAGES } from "./i18n/index.ts";
import { pickLanguage, saveSettings, type Settings, type View } from "./settings.ts";
import { statusText } from "./status-text.ts";
import { useStates } from "./use-states.ts";

/** Entry level first, then upwards, then basements: the order people walk a house. */
function floorsInReadingOrder(house: House): Floor[] {
  const rank = (f: Floor) => (f.level >= 0 ? f.level : 1000 - f.level);
  return [...house.building.floors].sort((a, b) => rank(a) - rank(b));
}

export interface AppProps {
  readonly house: House;
  readonly integration: Integration;
  readonly initialSettings: Settings;
  readonly initialView: View;
  readonly demo?: boolean;
}

export function App({ house, integration, initialSettings, initialView, demo }: AppProps) {
  const [settings, setSettings] = useState(initialSettings);
  const [view, setView] = useState<View>(initialView);
  const readingOrder = useMemo(() => floorsInReadingOrder(house), [house]);
  const [floorId, setFloorId] = useState(readingOrder[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const states = useStates(integration);

  const { language } = settings;
  const t = useMemo(() => createTranslator(language), [language]);
  const summary = summarize(house, states);
  const text = statusText(summary, house, t, language);
  const floor = house.building.floors.find((f) => f.id === floorId) ?? readingOrder[0];

  useEffect(() => {
    saveSettings(settings);
    const root = document.documentElement;
    root.lang = settings.language;
    root.classList.toggle("large-text", settings.largeText);
    root.classList.toggle("high-contrast", settings.highContrast);
  }, [settings]);

  useEffect(() => {
    document.title = `${t("app.title")} · DomusVox`;
  }, [t]);

  const onCommand = (device: Device, command: Command) => {
    setError(null);
    integration.execute(command).catch(() => {
      setError(t("device.switchFailed", { device: localize(device.name, language) }));
    });
  };

  return (
    <>
      {/* On the wall: reloads by itself for a new version once nobody is using it. */}
      <UpdateNotice t={t} autoReload />
      <header class="header">
        <div class="header__title">
          <h1>{t("app.title")}</h1>
          <p class="header__house">{localize(house.building.name, language)}</p>
        </div>
        <div class="toolbar" role="group" aria-label={t("app.settings")}>
          {LANGUAGES.length > 1 && (
            <div class="segmented" role="group" aria-label={t("settings.language")}>
              {LANGUAGES.map((code) => (
                <button
                  key={code}
                  type="button"
                  lang={code}
                  aria-pressed={code === language}
                  onClick={() => {
                    setSettings({ ...settings, language: code });
                    pickLanguage(code);
                  }}
                >
                  {languageName(code)}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            class="toggle"
            aria-pressed={settings.largeText}
            onClick={() => {
              setSettings({ ...settings, largeText: !settings.largeText });
            }}
          >
            {t("settings.largeText")}
          </button>
          <button
            type="button"
            class="toggle"
            aria-pressed={settings.highContrast}
            onClick={() => {
              setSettings({ ...settings, highContrast: !settings.highContrast });
            }}
          >
            {t("settings.highContrast")}
          </button>
        </div>
      </header>

      <main class="main">
        <StatusLine summary={summary} text={text} heading={t("status.heading")} />

        <div role="alert" class={error ? "alert" : "visually-hidden"}>
          {error}
        </div>

        <div class="controls">
          <div class="segmented" role="group" aria-label={t("view.label")}>
            <button
              type="button"
              aria-pressed={view === "plan"}
              onClick={() => {
                setView("plan");
              }}
            >
              {t("view.plan")}
            </button>
            <button
              type="button"
              aria-pressed={view === "list"}
              onClick={() => {
                setView("list");
              }}
            >
              {t("view.list")}
            </button>
          </div>
          {view === "plan" && readingOrder.length > 1 && (
            <div class="segmented" role="group" aria-label={t("floor.label")}>
              {[...readingOrder].reverse().map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={f.id === floor?.id}
                  onClick={() => {
                    setFloorId(f.id);
                  }}
                >
                  {localize(f.name, language)}
                </button>
              ))}
            </div>
          )}
        </div>

        {view === "plan" && floor ? (
          <FloorPlan
            house={house}
            floor={floor}
            states={states}
            language={language}
            t={t}
            onCommand={onCommand}
          />
        ) : (
          <RoomList
            house={house}
            floors={readingOrder}
            states={states}
            language={language}
            t={t}
            onCommand={onCommand}
          />
        )}
      </main>

      <footer class="footer">
        {demo && <p>{t("app.demoNotice")}</p>}
        <p>
          <a href="./setup.html">{t("app.setup")}</a>
          {" · "}
          <a href="./house-3d.html">{t("app.preview3d")}</a>
        </p>
        <p>
          DomusVox · <a href="https://github.com/motom001/domusvox">{t("app.source")}</a> ·
          Apache-2.0
        </p>
      </footer>
    </>
  );
}
