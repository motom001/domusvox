import { AppHeader, ViewsNav } from "./components/AppHeader.tsx";
import { Workspace } from "./components/Workspace.tsx";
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
import { createTranslator } from "./i18n/index.ts";
import { type Settings, type View } from "./settings.ts";
import { statusText } from "./status-text.ts";
import { useStates } from "./use-states.ts";

/** Entry level first, then upwards, then basements: the order people walk a house. */
function floorsInReadingOrder(house: House): Floor[] {
  const rank = (f: Floor) => (f.level >= 0 ? f.level : 1000 - f.level);
  return [...house.building.floors].sort((a, b) => rank(a) - rank(b));
}

/** A house the view can show: the person's own from the setup assistant, or the demo house. */
export interface Home {
  readonly id: "mine" | "demo";
  readonly house: House;
  readonly integration: Integration;
}

const HOME_KEY = "domusvox.home";

function savedHome(): string | undefined {
  try {
    return localStorage.getItem(HOME_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function viewFromHash(): View | undefined {
  const hash = window.location.hash.slice(1);
  return hash === "plan" || hash === "list" ? hash : undefined;
}

export interface AppProps {
  /** The houses to choose from; the first is shown unless the person chose another. */
  readonly homes: readonly Home[];
  readonly initialSettings: Settings;
  readonly initialView: View;
}

export function App({ homes, initialSettings, initialView }: AppProps) {
  const [homeId, setHomeId] = useState(() => {
    const saved = savedHome();
    return homes.find((h) => h.id === saved)?.id ?? homes[0]?.id ?? "demo";
  });
  const home = homes.find((h) => h.id === homeId) ?? homes[0];
  if (!home) throw new Error("No house to show.");
  const { house, integration } = home;
  const demo = home.id === "demo";
  const [language, setLanguage] = useState(initialSettings.language);
  // The view is part of the address (#plan, #list), so links lead to it and Back works.
  const [view, setView] = useState<View>(() => viewFromHash() ?? initialView);
  useEffect(() => {
    const follow = () => {
      setView(viewFromHash() ?? initialView);
    };
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
    };
  }, [initialView]);
  const readingOrder = useMemo(() => floorsInReadingOrder(house), [house]);
  const [floorId, setFloorId] = useState(readingOrder[0]?.id ?? "");
  const chooseHome = (id: Home["id"]) => {
    setHomeId(id);
    setFloorId(floorsInReadingOrder(homes.find((h) => h.id === id)?.house ?? house)[0]?.id ?? "");
    setError(null);
    try {
      localStorage.setItem(HOME_KEY, id);
    } catch {
      // Not kept; the choice holds for this visit.
    }
  };
  const [error, setError] = useState<string | null>(null);
  const states = useStates(integration);

  const t = useMemo(() => createTranslator(language), [language]);
  const summary = summarize(house, states);
  const text = statusText(summary, house, t, language);
  const floor = house.building.floors.find((f) => f.id === floorId) ?? readingOrder[0];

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
      <AppHeader area="home" t={t} language={language} onLanguage={setLanguage} quickDisplay />

      <Workspace
        side={
          <>
            <div class="main__title">
              <h1>{t("app.title")}</h1>
              <p class="main__house">{localize(house.building.name, language)}</p>
            </div>
            <ViewsNav area="home" current={view} t={t} />
            <StatusLine summary={summary} text={text} heading={t("status.heading")} />

            <div role="alert" class={error ? "alert" : "visually-hidden"}>
              {error}
            </div>

            <div class="controls">
              {homes.length > 1 && (
                <div class="segmented" role="group" aria-label={t("home.label")}>
                  {homes.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      aria-pressed={h.id === home.id}
                      onClick={() => {
                        chooseHome(h.id);
                      }}
                    >
                      {t(h.id === "demo" ? "home.demo" : "home.mine")}
                    </button>
                  ))}
                </div>
              )}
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
          </>
        }
      >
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
      </Workspace>

      <footer class="footer">
        {demo && <p>{t("app.demoNotice")}</p>}
        <p>
          DomusVox · <a href="https://github.com/motom001/domusvox">{t("app.source")}</a> ·
          Apache-2.0
        </p>
      </footer>
    </>
  );
}
