import { currentHome, setPageTitle } from "./homes/store.ts";
import { useMouldDays } from "./components/landlord-share.ts";
import { AppHeader } from "./components/AppHeader.tsx";
import { Workspace } from "./components/Workspace.tsx";
import { UpdateNotice } from "./components/UpdateNotice.tsx";
import {
  airPaths,
  dayOf,
  localize,
  summarize,
  type Openness,
  type Floor,
  type House,
  type Integration,
} from "@domusvox/core";
import { loadSetup, saveSetup } from "./setup/state.ts";
import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { FloorPlan } from "./components/FloorPlan.tsx";
import { GlanceView } from "./glance/GlanceView.tsx";
import { floorFromHash, homeSubViews } from "./components/subviews.ts";
import { OutsideList } from "./components/OutsideList.tsx";
import { RoomList } from "./components/RoomList.tsx";
import { RoomPanel } from "./components/RoomPanel.tsx";
import { DeviceSearch } from "./components/DeviceSearch.tsx";
import { CalmScreen } from "./components/CalmScreen.tsx";
import { StatusLine } from "./components/StatusLine.tsx";
import type { AirTrial } from "./components/AirSection.tsx";
import { AirLine, useClimateHistory } from "./components/AirLine.tsx";
import { LeavingCheck } from "./components/LeavingCheck.tsx";
import { MemoryLine, MemoryPanel } from "./components/MemoryPanel.tsx";
import { NewDevices, useHubStatus } from "./components/NewDevices.tsx";
import { CoreLink } from "@domusvox/hub";
import { dueLine } from "./components/memory-text.ts";
import { ablagoInfo, type AblagoInfo } from "./components/ablago-client.ts";
import { createTranslator, type Language, type Translate } from "./i18n/index.ts";
import { type Settings, type View } from "./settings.ts";
import { statusText } from "./status-text.ts";
import { PendingContext, useCommands } from "./use-commands.ts";
import { loadLook, saveLook, type LookId } from "./house-3d/looks.ts";
import { useStates } from "./use-states.ts";
import { PictureContext } from "./components/CameraView.tsx";
import { DoorbellAlert } from "./components/DoorbellAlert.tsx";
import { Favourites } from "./components/Favourites.tsx";
import { FavouritesContext, loadFavourites, toggleFavourite } from "./favourites.ts";
import { LaundryLine } from "./components/LaundryLine.tsx";
import { LaundryContext, loadLaundry, toggleLaundry } from "./laundry.ts";
import { AlarmAlert } from "./components/AlarmAlert.tsx";
import { MaySwitchContext, MayUnlockContext, mayDo, useMe } from "./access.ts";
import { startHash, startPlace } from "./start.ts";
import { PowerPanel } from "./power/PowerLayer.tsx";
import { usePower } from "./power/use-power.ts";
import { notePrefs } from "./prefs.ts";

/** Entry level first, then upwards, then basements: the order people walk a house. */
function floorsInReadingOrder(house: House): Floor[] {
  const rank = (f: Floor) => (f.level >= 0 ? f.level : 1000 - f.level);
  return [...house.building.floors].sort((a, b) => rank(a) - rank(b));
}

/** The made-up place of the demo house, as in the 3D view. */
const DEMO_PLACE = { lat: 51, lon: 10 };

/** A house the view can show: the person's own from the setup assistant, or the demo house. */
export interface Home {
  readonly id: "mine" | "demo";
  readonly house: House;
  readonly integration: Integration;
}

/** Remembers that the person chose to look around the demo house (no own house yet). */
const HOME_KEY = "domusvox.home";

function wantsDemo(): boolean {
  if (new URLSearchParams(window.location.search).has("demo")) return true;
  try {
    return localStorage.getItem(HOME_KEY) === "demo";
  } catch {
    return false;
  }
}

/** The electrical plan (#power): the floor plan with the switch-off simulation, a view of its own. */
function powerFromHash(): boolean {
  return window.location.hash === "#power";
}

function viewFromHash(): View | undefined {
  const hash = window.location.hash.slice(1);
  if (hash.startsWith("plan/") || hash === "power") return "plan";
  if (hash === "glance" || hash.startsWith("glance/")) return "glance";
  return hash === "plan" || hash === "list" ? hash : undefined;
}

export interface AppProps {
  /** The person's own house, once they set it up; Home always shows it then. */
  readonly mine?: Home | undefined;
  /** The demo house, to try DomusVox out before setting up an own house. */
  readonly demo: Home;
  readonly initialSettings: Settings;
  readonly initialView: View;
  /** Wall mode (#190): the home fills the screen, small print sits in the Display menu. */
  readonly wall?: boolean;
}

export function App({ mine, demo, initialSettings, initialView, wall = false }: AppProps) {
  const [language, setLanguage] = useState(initialSettings.language);
  const t = useMemo(() => createTranslator(language), [language]);
  const [trying, setTrying] = useState(wantsDemo);

  // The same looks as the 3D view (#192), chosen in the Display menu and kept for both views.
  const [look, setLook] = useState<LookId>(() => loadLook(false));
  const home = mine ?? (trying ? demo : undefined);
  const demoShown = home?.id === "demo";

  useEffect(() => {
    setPageTitle(t("app.title"), demoShown ? t("homes.demoName") : undefined);
  }, [t, demoShown]);
  const header = (search?: ComponentChildren) => (
    <>
      {/* On the wall: reloads by itself for a new version once nobody is using it. */}
      <UpdateNotice t={t} autoReload />
      <AppHeader
        area="home"
        t={t}
        language={language}
        onLanguage={setLanguage}
        quickDisplay
        look={look}
        onLook={(id) => {
          setLook(id);
          saveLook(id);
        }}
        homeName={demoShown ? t("homes.demoName") : undefined}
        demoHome={demoShown}
        about={wall ? <About t={t} demo={home?.id === "demo"} /> : undefined}
        search={search}
      />
    </>
  );

  if (!home) {
    return (
      <>
        {header()}
        <Workspace area="home" current={viewFromHash() ?? initialView} t={t}>
          <Welcome
            t={t}
            onTry={() => {
              try {
                localStorage.setItem(HOME_KEY, "demo");
              } catch {
                // Not kept; the choice holds for this visit.
              }
              setTrying(true);
            }}
          />
        </Workspace>
        {!wall && <Footer t={t} demo={false} />}
      </>
    );
  }

  return (
    <HomeView
      key={home.id}
      home={home}
      header={header}
      t={t}
      language={language}
      initialView={initialView}
      wall={wall}
      look={look}
    />
  );
}

/** No own house yet: set one up, or look around the demo house first. */
function Welcome({ t, onTry }: { readonly t: Translate; readonly onTry: () => void }) {
  return (
    <section class="welcome" aria-labelledby="welcome-title">
      <h1 id="welcome-title">{t("app.title")}</h1>
      <p>{t("welcome.text")}</p>
      <p class="welcome__actions">
        <a class="primary" href="./setup.html">
          {t("welcome.setUp")}
        </a>
        <button type="button" class="secondary" onClick={onTry}>
          {t("welcome.tryDemo")}
        </button>
      </p>
    </section>
  );
}

/** The demo notice and where the source is: small print, under the page or in the Display menu. */
function About({ t, demo }: { readonly t: Translate; readonly demo: boolean }) {
  return (
    <>
      {demo && <p>{t("app.demoNotice")}</p>}
      <p>
        DomusVox · <a href="https://github.com/motom001/domusvox">{t("app.source")}</a> · Apache-2.0
      </p>
    </>
  );
}

function Footer({ t, demo }: { readonly t: Translate; readonly demo: boolean }) {
  return (
    <footer class="footer">
      <About t={t} demo={demo} />
    </footer>
  );
}

interface HomeViewProps {
  readonly home: Home;
  readonly header: (search?: ComponentChildren) => ComponentChildren;
  readonly t: Translate;
  readonly language: Language;
  readonly initialView: View;
  readonly wall: boolean;
  readonly look: LookId;
}

function HomeView({ home, header, t, language, initialView, wall, look }: HomeViewProps) {
  const { integration } = home;
  // A change in the house memory (#407) shows at once; the own house keeps it as a new version.
  // In the demo house it lasts for this visit only, to try it out.
  const [edited, setEdited] = useState<House | undefined>(undefined);
  const house = edited ?? home.house;
  const changeHouse = useCallback(
    (next: House) => {
      setEdited(next);
      if (home.id === "mine") saveSetup({ ...loadSetup(), house: next }, "memory");
    },
    [home.id],
  );
  // A device placed from the "new device" notice (#13) is kept like one placed in the Workbench.
  const placeHouse = useCallback((next: House) => {
    setEdited(next);
    saveSetup({ ...loadSetup(), house: next }, "devices");
  }, []);
  const hubStatus = useHubStatus(integration instanceof CoreLink ? integration : undefined);
  // The view is part of the address (#plan, #list), so links lead to it and Back works.
  const [view, setView] = useState<View>(() => viewFromHash() ?? initialView);
  const readingOrder = useMemo(() => floorsInReadingOrder(house), [house]);
  // The floor is part of the address too (#plan/<floor>), so the views tree can lead to it.
  const [floorId, setFloorId] = useState(
    () => floorFromHash(window.location.hash) ?? readingOrder[0]?.id ?? "",
  );
  const [electrical, setElectrical] = useState(powerFromHash);
  useEffect(() => {
    const follow = () => {
      setView(viewFromHash() ?? initialView);
      setElectrical(powerFromHash());
      const fromHash = floorFromHash(window.location.hash);
      if (fromHash) setFloorId(fromHash);
    };
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
    };
  }, [initialView]);
  // The room whose panel is open (#193); closing it gives the focus back to the room.
  const [openRoom, setOpenRoom] = useState<string | undefined>(undefined);
  const closeRoom = useCallback(() => {
    setOpenRoom((roomId) => {
      if (roomId)
        requestAnimationFrame(() => {
          document
            .querySelector<HTMLElement>(`.room__open[data-room="${CSS.escape(roomId)}"]`)
            ?.focus();
        });
      return undefined;
    });
  }, []);
  useEffect(() => {
    setOpenRoom(undefined);
  }, [floorId, view]);

  // The tablet's own start (#415): its floor and view, its room marked "You are here".
  // Applied once when the server answered, unless the address named a view, and again
  // whenever the wall calms down.
  const access = useMe();
  const place = useMemo(
    () => startPlace(access?.tablet?.start, house, wall ? "glance" : "plan"),
    [access, house, wall],
  );
  const goToStart = useCallback(() => {
    if (!place) return;
    if (place.floor) setFloorId(place.floor);
    setView(place.view);
    window.history.replaceState(null, "", startHash(place));
  }, [place]);
  const started = useRef(false);
  useEffect(() => {
    if (!place || started.current) return;
    started.current = true;
    if (window.location.hash === "") goToStart();
  }, [place, goToStart]);
  const states = useStates(integration);
  // Doors and windows tried out for the air paths (#484); never moves a real window.
  const [trying, setTrying] = useState(false);
  const [tried, setTried] = useState<ReadonlyMap<string, Openness>>(new Map());
  const airTrial: AirTrial = {
    trying,
    tried,
    onTrying: (on) => {
      setTrying(on);
      if (!on) setTried(new Map());
    },
    onTry: (openingId, state) => {
      setTried((before) => {
        const next = new Map(before);
        if (state === undefined) next.delete(openingId);
        else next.set(openingId, state);
        return next;
      });
    },
  };
  // Humidity of the last 24 hours, for "the fan helps" (#483).
  const climateHistory = useClimateHistory(states);

  // The house memory (#408): one calm line under the status, and its panel.
  const today = dayOf(new Date());
  // The weekly mould summary for the landlord (#486): days are noted only while the tenant has it on.
  const shareHome = home.id === "mine" ? (currentHome()?.id ?? "mine") : "demo";
  useMouldDays(shareHome, house, states, climateHistory, today);
  const memoryDue = dueLine(house, today, language, t);
  // This tablet's favourites (#332), per home: the shared home id, or "demo".
  const [favouriteIds, setFavouriteIds] = useState<string[]>(() =>
    loadFavourites(shareHome, localStorage),
  );
  useEffect(() => {
    setFavouriteIds(loadFavourites(shareHome, localStorage));
  }, [shareHome]);
  const favourites = useMemo(
    () => ({
      ids: favouriteIds,
      toggle: (deviceId: string) => {
        setFavouriteIds(toggleFavourite(shareHome, deviceId, localStorage));
        notePrefs();
      },
    }),
    [favouriteIds, shareHome],
  );
  // Rooms where laundry dries (#229), per home, kept on this tablet for a day.
  const [laundryRooms, setLaundryRooms] = useState<ReadonlyMap<string, number>>(() =>
    loadLaundry(shareHome, localStorage, Date.now()),
  );
  useEffect(() => {
    setLaundryRooms(loadLaundry(shareHome, localStorage, Date.now()));
  }, [shareHome, states]);
  const laundry = useMemo(
    () => ({
      rooms: laundryRooms,
      toggle: (roomId: string) => {
        setLaundryRooms(toggleLaundry(shareHome, roomId, localStorage, Date.now()));
      },
    }),
    [laundryRooms, shareHome],
  );
  const [memoryOpen, setMemoryOpen] = useState(false);
  // Ablago for documents (#409), only for the own house and only where there is a DomusVox server.
  const [ablago, setAblago] = useState<AblagoInfo | undefined>(undefined);
  useEffect(() => {
    if (home.id !== "mine") return;
    let current = true;
    void ablagoInfo().then((info) => {
      if (current) setAblago(info);
    });
    return () => {
      current = false;
    };
  }, [home.id]);
  const closeMemory = useCallback(() => {
    setMemoryOpen(false);
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>("button.memory-line")?.focus();
    });
  }, []);
  useEffect(() => {
    if (openRoom) setMemoryOpen(false);
  }, [openRoom]);

  const summary = summarize(house, states);
  // Rooms that get fresh air now, or in the tried-out state (#484).
  const airedRooms = new Set(
    airPaths(house, states, trying ? tried : undefined)
      .filter((r) => r.status !== "none")
      .map((r) => r.roomId),
  );
  const text = statusText(summary, house, t, language, states);
  const floor = house.building.floors.find((f) => f.id === floorId) ?? readingOrder[0];
  // The electrical layer with its switch-off simulation, only in the floor plan.
  const power = usePower(house, floor?.id, language);
  const powerOn = electrical && view === "plan";

  const { pending, error, onCommand } = useCommands(
    integration,
    house.household.devices,
    states,
    t,
    language,
  );

  // Camera pictures come through the DomusVox server, if there is one (#438).
  const pictureOf = useCallback(
    (deviceId: string) => integration.picture?.(deviceId),
    [integration],
  );

  // A tablet that may only view shows states without switches (#414); the demo house is
  // simulated in this browser, so it can always be tried.
  const maySwitch = home.id === "demo" || mayDo(access, "switch");
  // Unlocking a door needs a tablet that may set up; locking only "switch" (#236).
  const mayUnlock = home.id === "demo" || mayDo(access, "setup");

  // Rooms with search results light up in the floor plan (#127).
  const [found, setFound] = useState<ReadonlySet<string>>(new Set());

  // Each time the wall calms down, the glance view starts afresh: light, no open list.
  const [calmed, setCalmed] = useState(0);
  const calm = wall && (
    <CalmScreen
      summary={summary}
      text={text}
      t={t}
      language={language}
      // The demo house stands at a made-up place in the middle of Germany.
      place={house.building.site?.location ?? (home.id === "demo" ? DEMO_PLACE : undefined)}
      memoryLine={memoryDue}
      onCalm={() => {
        closeRoom();
        setMemoryOpen(false);
        setCalmed((n) => n + 1);
        goToStart();
      }}
    />
  );
  const alerts = (
    <>
      <AlarmAlert house={house} states={states} language={language} t={t} />
      <DoorbellAlert
        house={house}
        states={states}
        language={language}
        t={t}
        pictureOf={pictureOf}
        cameraOf={integration.cameraOf?.bind(integration)}
      />
    </>
  );

  // One large plan for the hallway tablet (#850): the whole screen, without header and views.
  if (view === "glance" && floor) {
    return (
      <MaySwitchContext.Provider value={maySwitch}>
        <PictureContext.Provider value={pictureOf}>
          <UpdateNotice t={t} autoReload />
          {alerts}
          <GlanceView
            key={calmed}
            house={house}
            floors={readingOrder}
            floor={floor}
            states={states}
            summary={summary}
            history={climateHistory}
            language={language}
            t={t}
            homeId={shareHome}
            demo={home.id === "demo"}
            pending={pending}
            error={error}
            memoryLine={memoryDue}
            onCommand={onCommand}
            onFloor={(id) => {
              setFloorId(id);
              window.history.replaceState(null, "", `#glance/${encodeURIComponent(id)}`);
            }}
          />
          {calm}
        </PictureContext.Provider>
      </MaySwitchContext.Provider>
    );
  }

  return (
    <MaySwitchContext.Provider value={maySwitch}>
      <MayUnlockContext.Provider value={mayUnlock}>
        <FavouritesContext.Provider value={favourites}>
          <LaundryContext.Provider value={laundry}>
            {header(
              <DeviceSearch
                house={house}
                floors={readingOrder}
                states={states}
                language={language}
                t={t}
                onCommand={onCommand}
                onFound={setFound}
              />,
            )}
            <Workspace
              area="home"
              current={powerOn ? "power" : view}
              t={t}
              startFolded={wall}
              sub={homeSubViews(house, language, t, {
                page: "hallway",
                floorId: floor?.id,
                planShown: view === "plan" && !powerOn,
              })}
            >
              <PendingContext.Provider value={pending}>
                <PictureContext.Provider value={pictureOf}>
                  {alerts}
                  <div class="hallway">
                    <div class="main__title">
                      <h1>{t(powerOn ? "power.title" : "app.title")}</h1>
                      <p class="main__house">{localize(house.building.name, language)}</p>
                    </div>
                    {/* The electrical plan is a view for the trade: none of the everyday lines. */}
                    {!powerOn && (
                      <>
                        <StatusLine summary={summary} text={text} heading={t("status.heading")} />
                        <Favourites
                          house={house}
                          states={states}
                          language={language}
                          t={t}
                          onCommand={onCommand}
                        />
                        <AirLine
                          house={house}
                          states={states}
                          history={climateHistory}
                          language={language}
                          t={t}
                        />
                        <LaundryLine house={house} states={states} language={language} t={t} />
                        <LeavingCheck
                          house={house}
                          summary={summary}
                          states={states}
                          language={language}
                          t={t}
                          onCommand={onCommand}
                        />
                        {home.id === "mine" && mayDo(access, "setup") && (
                          <NewDevices
                            house={house}
                            status={hubStatus}
                            language={language}
                            t={t}
                            onHouse={placeHouse}
                          />
                        )}
                        <MemoryLine
                          line={memoryDue}
                          open={memoryOpen}
                          t={t}
                          onOpen={() => {
                            setOpenRoom(undefined);
                            setMemoryOpen(true);
                          }}
                        />
                      </>
                    )}

                    <div role="alert" class={error ? "alert" : "visually-hidden"}>
                      {error}
                    </div>

                    {memoryOpen && (
                      <MemoryPanel
                        house={house}
                        today={today}
                        language={language}
                        t={t}
                        onHouseChange={changeHouse}
                        ablago={ablago}
                        onAblago={setAblago}
                        onClose={closeMemory}
                      />
                    )}

                    {view === "plan" && !powerOn && openRoom && (
                      <RoomPanel
                        house={house}
                        roomId={openRoom}
                        states={states}
                        language={language}
                        t={t}
                        onCommand={onCommand}
                        onClose={closeRoom}
                        today={today}
                        onHouseChange={changeHouse}
                        ablago={ablago}
                        onAblago={setAblago}
                        climateHistory={climateHistory}
                        airTrial={airTrial}
                        shareHome={shareHome}
                      />
                    )}

                    {view === "plan" && readingOrder.length > 1 && (
                      <div class={powerOn ? "controls" : "controls only-narrow"}>
                        <div class="segmented" role="group" aria-label={t("floor.label")}>
                          {[...readingOrder].reverse().map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              aria-pressed={f.id === floor?.id}
                              onClick={() => {
                                setOpenRoom(undefined);
                                setFloorId(f.id);
                                if (!powerOn)
                                  window.history.replaceState(
                                    null,
                                    "",
                                    `#plan/${encodeURIComponent(f.id)}`,
                                  );
                              }}
                            >
                              {localize(f.name, language)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {powerOn && floor && (
                      <PowerPanel
                        house={house}
                        points={power.points}
                        hasLines={power.lines.length > 0}
                        simulate={power.simulate}
                        off={power.off}
                        deadCount={power.dead.size}
                        t={t}
                        onSimulate={power.setSimulate}
                        onModule={power.tapModule}
                        onAllOn={power.allOn}
                      />
                    )}

                    {view === "plan" && floor ? (
                      <>
                        <FloorPlan
                          house={house}
                          floor={floor}
                          states={states}
                          language={language}
                          t={t}
                          onCommand={onCommand}
                          onOpenRoom={setOpenRoom}
                          openRoomId={openRoom}
                          look={look}
                          found={found}
                          hereRoomId={place?.room}
                          aired={airedRooms}
                          alarms={new Set(summary.alarms.map((d) => d.roomId))}
                          power={
                            powerOn
                              ? {
                                  points: power.points,
                                  lines: power.lines,
                                  simulate: power.simulate,
                                  dead: power.dead,
                                  onTap: power.tapPoint,
                                }
                              : undefined
                          }
                        />
                        {!powerOn && (
                          <OutsideList
                            house={house}
                            states={states}
                            language={language}
                            t={t}
                            onCommand={onCommand}
                            standalone
                          />
                        )}
                      </>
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
                  </div>
                </PictureContext.Provider>
              </PendingContext.Provider>
            </Workspace>
            {!wall && <Footer t={t} demo={home.id === "demo"} />}
            {calm}
          </LaundryContext.Provider>
        </FavouritesContext.Provider>
      </MayUnlockContext.Provider>
    </MaySwitchContext.Provider>
  );
}
