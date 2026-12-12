import { setPageTitle } from "../homes/store.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { stepFromHash } from "../components/subviews.ts";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import {
  SiteSourceError,
  boundingRect,
  compassOf,
  candidateToSite,
  estimateLevels,
  withOutlineFrom,
  findParcels,
  groundAt,
  sourcesFor,
  packagesFor,
  facades,
  facadeRoles,
  floorName,
  houseFromSetup,
  withOuterWalls,
  localize,
  lookupBuildings,
  siteFromScratch,
  type AddressMatch,
  type AerialSource,
  type BuildingCandidate,
  type BuildingLookup,
  type FetchLike,
  type RankedBuilding,
  type FacadeRole,
  type Site,
  type SiteFacade,
  type SiteSource,
  type Surroundings,
} from "@domusvox/core";
import { EXAMPLE_ADDRESS, exampleFetch } from "@domusvox/osm/example";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  createTranslator,
  formatList,
  type Language,
  type MessageKey,
  type Translate,
} from "../i18n/index.ts";
import { ChoiceList } from "../components/ChoiceList.tsx";
import { floorKindsOf, gablesOf, RoofFloors, roofOf } from "./RoofFloors.tsx";
import { AdvancedSources } from "./AdvancedSources.tsx";
import { SmartHomeFirst } from "./SmartHomeFirst.tsx";
import { BuildingMap } from "./BuildingMap.tsx";
import {
  ParcelChoices,
  chosenParcels,
  offeredParcels,
  orderParcels,
  othersOnParcels,
  orderNumbers,
  parcelLabel,
  plotForParcels,
} from "./Parcels.tsx";
import {
  CATALOGUE,
  acceptPackage,
  buildSources,
  declinePackage,
  hasServerCache,
  loadPackages,
  loadSourceSettings,
  saveSourceSettings,
  type SourceSettings,
} from "./sources.ts";
import { RegionOffer } from "./RegionOffer.tsx";
import { ExtentPicker, chosenExtent } from "./ExtentPicker.tsx";
import { ScratchStep } from "./ScratchStep.tsx";
import { SourceComparison } from "./SourceComparison.tsx";
import { Findings } from "./Findings.tsx";
import { FrameStep } from "./FrameStep.tsx";
import { detectLocateDevice, LocateHelp } from "./LocateHelp.tsx";
import {
  INITIAL,
  STEPS,
  clearSetup,
  loadSetup,
  saveSetup,
  type AreaChoice,
  type GardenChoice,
  type SetupState,
} from "./state.ts";

/**
 * How long the search for the buildings may take before it stops and says so
 * (#312). The public Overpass servers can take more than a minute when busy.
 */
export const LOOKUP_LIMIT_MS = 45_000;
/** After this long the progress says that the public servers are often busy. */
const LOOKUP_SLOW_MS = 15_000;

/** What one data source is doing while the buildings are looked up (#312). */
interface SourceProgress {
  readonly id: string;
  readonly name: string;
  readonly state: "asking" | "waiting" | "done" | "failed";
  /** When a busy source asks again (for "waiting"), as Date.now(). */
  readonly retryAt?: number;
  /** The last switch to another server of the same service, and why. */
  readonly fallback?: {
    readonly from: string;
    readonly to: string;
    readonly slow: boolean;
    /** Map tiles with the same data instead of another server (#324). */
    readonly tiles?: boolean;
  };
}

/** A newly chosen building starts without the roof and floor answers of the last one. */
const FRESH_HOUSE = { roof: undefined, gables: undefined, floorKinds: undefined } as const;

const STEP_TITLE: Record<SetupState["step"], MessageKey> = {
  address: "setup.step.address",
  house: "setup.step.house",
  area: "setup.step.area",
  done: "setup.step.frame",
};

function errorMessage(error: unknown): MessageKey {
  if (error instanceof SiteSourceError) {
    if (error.code === "network") return "setup.error.network";
    if (error.code === "busy") return "setup.error.busy";
  }
  return "setup.error.other";
}

/**
 * Why the buildings could not be had (#312). The address was found just
 * before, so the connection works: a "network" error here is almost always a
 * busy map service whose error page the browser may not read (no CORS header).
 */
function buildingsErrorMessage(error: unknown): MessageKey {
  const offline = (navigator as Partial<Navigator>).onLine === false;
  if (offline) return "setup.error.network";
  if (error instanceof SiteSourceError && (error.code === "network" || error.code === "busy")) {
    return "setup.error.mapBusy";
  }
  return errorMessage(error);
}

/**
 * The setup assistant, "Start from the address": address, find the house,
 * your own area, then on to the rooms. One step per screen, every step can be
 * undone, progress stays in this browser (R1), all choices work without the
 * drawing (Z6).
 */
export function Setup({ initialLanguage }: { initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [state, setState] = useState<SetupState>(loadSetup);
  const [sourceSettings, setSourceSettings] = useState<SourceSettings>(loadSourceSettings);
  const [serverCache, setServerCache] = useState(false);
  useEffect(() => {
    void hasServerCache().then(setServerCache);
  }, []);
  /** The regional packages the person said yes to, once loaded (#299). */
  const [packages, setPackages] = useState<readonly SiteSource[]>([]);
  const accepted = sourceSettings.accepted ?? [];
  useEffect(() => {
    let current = true;
    void loadPackages(accepted).then((loaded) => {
      if (current) setPackages(loaded);
    });
    return () => {
      current = false;
    };
  }, [accepted.join(" ")]);
  const sources = useMemo(
    () => buildSources(sourceSettings, serverCache, packages),
    [sourceSettings, serverCache, packages],
  );
  /** The sources asked for buildings; the address search always uses OpenStreetMap. */
  const active = sources.filter((s) => !sourceSettings.off.includes(s.id));
  // The region's aerial photos (#265); never for the example.
  const aerialSource =
    state.example || !state.place
      ? undefined
      : sourcesFor(active, state.place).find((s) => s.aerial)?.aerial;
  /** The last address the buildings were looked up for, to ask again after a package was loaded. */
  const lastMatch = useRef<AddressMatch | undefined>(undefined);
  const lastExample = useRef(false);
  /**
   * An address in a region with a data package not yet said yes or no to:
   * asked before any map service, so its data is there from the start (#317).
   */
  const [askFirst, setAskFirst] = useState<
    { readonly match: AddressMatch; readonly example: boolean } | undefined
  >();
  /** Counts the lookups, so a stopped or replaced one changes nothing any more (#312). */
  const lookupRun = useRef(0);
  const [progress, setProgress] = useState<
    { readonly since: number; readonly sources: readonly SourceProgress[] } | undefined
  >();
  const [now, setNow] = useState(() => Date.now());
  const waiting = progress !== undefined;
  useEffect(() => {
    if (!waiting) return;
    setNow(Date.now());
    const tick = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(tick);
    };
  }, [waiting]);
  const [offerLoading, setOfferLoading] = useState(false);
  const changeSources = (settings: SourceSettings) => {
    setSourceSettings(settings);
    saveSourceSettings(settings);
  };
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<MessageKey | undefined>();
  const [problem, setProblem] = useState<MessageKey | undefined>();
  const [matches, setMatches] = useState<readonly AddressMatch[]>([]);
  const [savedNote, setSavedNote] = useState(false);
  /** What was there before "Start over", so it can be undone instead of asking first. */
  const [beforeStart, setBeforeStart] = useState<SetupState>();
  const heading = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const stepIndex = STEPS.indexOf(state.step);
  const reachedIndex = Math.max(stepIndex, STEPS.indexOf(state.reached ?? "address"));
  /** Set while the person opens a step from the step list, which changes nothing. */
  const jumping = useRef(false);
  const lastStep = useRef(state.step);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("setup.title"));
  }, [language, t]);

  useEffect(() => {
    saveSetup(state);
  }, [state]);

  // Remember how far the person got. Going on from an earlier step after changing it
  // marks the later steps already done as "please check".
  useEffect(() => {
    const from = STEPS.indexOf(lastStep.current);
    lastStep.current = state.step;
    const jumped = jumping.current;
    jumping.current = false;
    setState((current) => {
      const here = STEPS.indexOf(current.step);
      const reached = Math.max(here, STEPS.indexOf(current.reached ?? "address"));
      const later =
        !jumped && here > from && reached > here ? STEPS.slice(here + 1, reached + 1) : [];
      const toCheck = [...new Set([...(current.toCheck ?? []), ...later])].filter(
        (s) => s !== current.step,
      );
      return {
        ...current,
        reached: STEPS[reached] ?? current.step,
        ...(toCheck.length > 0 ? { toCheck } : { toCheck: undefined }),
      };
    });
  }, [state.step]);

  // The step is part of the address (#house), so the views tree can lead to any step reached.
  useEffect(() => {
    if (stepFromHash(window.location.hash) !== state.step) {
      window.history.replaceState(null, "", `#${state.step}`);
    }
  }, [state.step]);

  useEffect(() => {
    const follow = () => {
      const step = stepFromHash(window.location.hash);
      if (!step) return;
      setState((current) => {
        const reached = Math.max(
          STEPS.indexOf(current.step),
          STEPS.indexOf(current.reached ?? "address"),
        );
        if (step === current.step || STEPS.indexOf(step) > reached) return current;
        jumping.current = true;
        return { ...current, step };
      });
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
    };
  }, []);

  // Moving to another step puts the focus on its heading, so screen readers read it.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    heading.current?.focus();
  }, [state.step]);

  const update = (change: Partial<SetupState>) => {
    setSavedNote(false);
    setBeforeStart(undefined);
    setProblem(undefined);
    setState((current) => ({ ...current, ...change }));
  };

  // A home set up before the shell existed (#298) gets it when its frame is shown
  // again: other households' full floors and basements with the outer walls.
  useEffect(() => {
    if (state.step !== "done" || !state.house) return;
    const framed = withOuterWalls(state.house);
    if (framed !== state.house) setState((current) => ({ ...current, house: framed }));
  }, [state.step, state.house]);

  const fetchFor = (example: boolean): FetchLike | undefined =>
    example ? exampleFetch : undefined;

  // The parcels around the chosen building (#77), once the buildings are in:
  // drawn on the map, and the buildings on the own parcel are suggested as
  // part of the plot. Bordering parcels can be added.
  const askedParcel = useRef<string | undefined>(undefined);
  const [parcelFailed, setParcelFailed] = useState(false);
  const [parcelTry, setParcelTry] = useState(0);
  const [parcelLoading, setParcelLoading] = useState(false);
  useEffect(() => {
    const building = state.buildings?.find((b) => b.candidate.id === state.chosenId);
    // As soon as the first buildings are in: a slow map service (Overpass is
    // often busy) must not hold the parcels back.
    if (state.step !== "house" || !building || !state.place) return;
    const id = building.candidate.id;
    if (state.parcels?.buildingId === id || askedParcel.current === id) return;
    // Another building on the same parcels (e.g. merged with later map data): keep them.
    const parcels = state.parcels;
    const rings = parcels?.chosen.flatMap((i) => (parcels.all[i] ? [parcels.all[i]] : []));
    if (parcels && rings && othersOnParcels([building], rings, undefined).length > 0) {
      setState((current) =>
        current.chosenId === id && current.parcels === parcels
          ? { ...current, parcels: { ...parcels, buildingId: id } }
          : current,
      );
      return;
    }
    askedParcel.current = id;
    const place = state.place;
    if (
      !sourcesFor(active, place).some(
        (s) => s.parcels !== undefined || s.parcel !== undefined || s.numberedParcels !== undefined,
      )
    )
      return;
    setParcelLoading(true);
    const fetch = fetchFor(state.example);
    void findParcels(building.candidate, place, active, {
      language,
      ...(fetch ? { fetch } : {}),
    }).then((found) => {
      setParcelLoading(false);
      const all = orderParcels(found.parcels);
      const numbers = orderNumbers(found.parcels, found.numbers);
      const own = all[0];
      // Say so when the land register did not answer, so it can be asked again.
      setParcelFailed(!own && found.failed.length > 0);
      if (!own) {
        if (found.failed.length > 0) askedParcel.current = undefined;
        return;
      }
      setState((current) => {
        if (current.chosenId !== id) return current;
        const buildings = current.buildings ?? [];
        const onParcel = othersOnParcels(buildings, [own], id);
        const suggest = current.plot === undefined && onParcel.length > 0;
        return {
          ...current,
          parcels: { buildingId: id, all, chosen: [0], ...(numbers ? { numbers } : {}) },
          ...(suggest
            ? {
                plot: Object.fromEntries(
                  onParcel.map((other) => [
                    other,
                    t("setup.plotDefaultName", {
                      n: buildings.findIndex((b) => b.candidate.id === other) + 1,
                    }),
                  ]),
                ),
              }
            : {}),
        };
      });
    });
  }, [state.step, state.chosenId, state.buildings, state.place, state.parcels, parcelTry]);

  // The ground at the chosen building (#302), where a source knows ground heights.
  const askedGround = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (state.step !== "house" || !state.place || !state.chosenId) return;
    const id = state.chosenId;
    if (state.ground?.buildingId === id || askedGround.current === id) return;
    const location = matchFromState(state)?.location;
    if (!location) return;
    if (!sourcesFor(active, state.place).some((s) => s.groundHeight !== undefined)) return;
    askedGround.current = id;
    const fetch = fetchFor(state.example);
    groundAt(active, state.place, location, { language, ...(fetch ? { fetch } : {}) })
      .then((ground) => {
        if (!ground) return;
        setState((current) => {
          if (current.chosenId === id) return { ...current, ground: { ...ground, buildingId: id } };
          // Another building meanwhile: ask again when it comes back.
          askedGround.current = undefined;
          return current;
        });
      })
      .catch(() => {
        // No ground heights this time; asked again for the next building.
        askedGround.current = undefined;
      });
  }, [state.step, state.chosenId, state.place, active.map((s) => s.id).join(" ")]);

  /** Shows what the sources found so far; the first answer opens the house step. */
  function showLookup(
    lookup: BuildingLookup,
    example: boolean,
    place: SetupState["place"],
    asked: readonly SiteSource[],
  ) {
    setMatches([]);
    setSavedNote(false);
    setProblem(undefined);
    setState((current) => {
      // The person has moved on: a late answer changes nothing any more.
      if (current.step !== "address" && current.step !== "house") return current;
      const keep =
        current.step === "house" &&
        lookup.buildings.some((b) => b.candidate.id === current.chosenId);
      const best = lookup.buildings[0];
      const levels = best ? candidateToSite(best.candidate).levels : undefined;
      return {
        ...current,
        step: "house",
        example,
        scratch: undefined,
        // Described by hand before: keep the answers to compare with the map (#78).
        compareWith: current.scratch
          ? { ...current.scratch, levels: current.levels ?? 1 }
          : current.compareWith,
        buildings: lookup.buildings,
        place,
        used: lookup.used,
        failed: lookup.failed.map((f) => f.source),
        failedNames: Object.fromEntries(
          lookup.failed.map((f) => [
            f.source,
            asked.find((s) => s.id === f.source)?.attribution.source ?? f.source,
          ]),
        ),
        failedDetail: Object.fromEntries(
          lookup.failed.map((f) => [
            f.source,
            f.error instanceof SiteSourceError
              ? `${f.error.code}, ${f.error.message}`
              : String(f.error),
          ]),
        ),
        roads: lookup.roads,
        ...(keep
          ? {}
          : {
              chosenId: best?.candidate.id,
              levels: levels ?? 1,
              plot: undefined,
              parcels: undefined,
              streetSides: undefined,
              ...FRESH_HOUSE,
            }),
      };
    });
  }

  async function findBuildings(
    match: AddressMatch,
    example: boolean,
    settings: SourceSettings = sourceSettings,
  ) {
    lastMatch.current = match;
    lastExample.current = example;
    const run = ++lookupRun.current;
    const mine = () => lookupRun.current === run;
    const place = {
      ...(match.country ? { country: match.country } : {}),
      ...(match.region ? { region: match.region } : {}),
    };
    setAskFirst(undefined);
    // A package for this place, not yet answered: ask before any map service (#317).
    // Not for the example, which sends nothing anyway.
    const unanswered = packagesFor(CATALOGUE, place, match.location).find(
      (pack) =>
        !(settings.accepted ?? []).includes(pack.id) &&
        !(settings.declined ?? []).includes(pack.id),
    );
    if (unanswered && !example) {
      setMatches([]);
      setBusy(undefined);
      setProgress(undefined);
      setAskFirst({ match, example });
      return;
    }
    askedParcel.current = undefined;
    setProblem(undefined);
    setBusy("setup.loadingBuildings");
    const controller = new AbortController();
    let limit: ReturnType<typeof setTimeout> | undefined;
    try {
      // The packages said yes to may still be loading (just now, or right after opening the page).
      const loaded = await loadPackages(settings.accepted ?? []);
      if (!mine()) return;
      const asked = buildSources(settings, serverCache, loaded).filter(
        (s) => !settings.off.includes(s.id),
      );
      // Each source's answer is shown as it comes (#312).
      const mark = (id: string, state: SourceProgress["state"], retryAt?: number) => {
        if (!mine()) return;
        setProgress(
          (current) =>
            current && {
              ...current,
              sources: current.sources.map((s) =>
                s.id === id
                  ? {
                      id: s.id,
                      name: s.name,
                      state,
                      ...(retryAt !== undefined ? { retryAt } : {}),
                      // Waiting again after the map tiles failed too: that note is over (#324).
                      ...(s.fallback && !(s.fallback.tiles && state === "waiting")
                        ? { fallback: s.fallback }
                        : {}),
                    }
                  : s,
              ),
            },
        );
      };
      const watched = asked.map((source): SiteSource => {
        const buildings = source.buildings?.bind(source);
        if (!buildings) return source;
        return {
          ...source,
          buildings: (location, options) =>
            buildings(location, options).then(
              (found) => {
                mark(source.id, "done");
                return found;
              },
              (error: unknown) => {
                mark(source.id, "failed");
                throw error;
              },
            ),
        };
      });
      setProgress({
        since: Date.now(),
        sources: sourcesFor(asked, place)
          .filter((s) => s.buildings !== undefined)
          .map((s) => ({ id: s.id, name: s.attribution.source, state: "asking" })),
      });
      const timedOut = new Promise<"timeout">((resolve) => {
        limit = setTimeout(() => {
          resolve("timeout");
        }, LOOKUP_LIMIT_MS);
      });
      const lookup = await Promise.race([
        lookupBuildings(
          match,
          watched,
          {
            language,
            signal: controller.signal,
            // A busy service asks again after a pause: say so, with the seconds left.
            onRetry: ({ source, waitMs }) => {
              mark(source, "waiting", Date.now() + waitMs);
            },
            // Another server of the same service: say where to and why.
            onFallback: ({ source, from, to, reason, tiles }) => {
              if (!mine()) return;
              setProgress(
                (current) =>
                  current && {
                    ...current,
                    sources: current.sources.map((s) =>
                      s.id === source
                        ? {
                            ...s,
                            state: "asking",
                            fallback: {
                              from,
                              to,
                              slow: reason === "slow",
                              ...(tiles ? { tiles } : {}),
                            },
                          }
                        : s,
                    ),
                  },
              );
            },
            ...(example ? { fetch: exampleFetch } : {}),
          },
          (partial) => {
            // An answer without buildings (e.g. from a package with ground heights only)
            // must not drop the building already chosen.
            if (!mine() || partial.used.length === 0 || partial.buildings.length === 0) return;
            showLookup(partial, example, place, asked);
            setBusy("setup.loadingMore");
          },
        ),
        timedOut,
      ]);
      if (!mine()) return;
      if (lookup === "timeout") {
        controller.abort();
        // What came so far stays; with nothing at all, say so plainly.
        setProblem("setup.error.timeout");
        return;
      }
      showLookup(lookup, example, place, asked);
    } catch (error) {
      if (mine()) setProblem(buildingsErrorMessage(error));
    } finally {
      clearTimeout(limit);
      if (mine()) {
        setBusy(undefined);
        setProgress(undefined);
      }
    }
  }

  /** Stops waiting for the buildings (#312); the address can be searched again. */
  function stopLookup() {
    lookupRun.current++;
    setBusy(undefined);
    setProgress(undefined);
    setProblem("setup.searchStopped");
  }

  /** Uses the device's position instead of a typed address (only when the person asks). */
  function locate() {
    const geolocation = (navigator as Partial<Navigator>).geolocation;
    const osm = sources.find((source) => source.reverse !== undefined);
    if (!geolocation || !osm?.reverse) {
      setProblem("setup.locateUnsupported");
      return;
    }
    setProblem(undefined);
    setMatches([]);
    setBusy("setup.locating");
    geolocation.getCurrentPosition(
      (position) => {
        const location = { lat: position.coords.latitude, lon: position.coords.longitude };
        osm
          .reverse?.(location, { language })
          .then(async (match) => {
            if (match) {
              // The address found for the position stands in the field, so it is plain what was found.
              setQuery(match.label);
              await findBuildings(match, false);
            } else {
              setProblem("setup.noMatch");
              setBusy(undefined);
            }
          })
          .catch((error: unknown) => {
            setProblem(errorMessage(error));
            setBusy(undefined);
          });
      },
      (error) => {
        setBusy(undefined);
        setProblem(error.code === 1 ? "setup.locateDenied" : "setup.locateFailed");
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
    );
  }

  async function search(text: string, example: boolean) {
    const osm = sources.find((s) => s.searchAddress !== undefined);
    if (!osm?.searchAddress) return;
    setProblem(undefined);
    setMatches([]);
    setBusy("setup.searching");
    let found: AddressMatch[];
    try {
      const fetch = fetchFor(example);
      found = await osm.searchAddress(text, { language, ...(fetch ? { fetch } : {}) });
    } catch (error) {
      setProblem(errorMessage(error));
      setBusy(undefined);
      return;
    }
    setBusy(undefined);
    const [first] = found;
    if (!first) {
      setProblem("setup.noMatch");
    } else if (found.length === 1) {
      await findBuildings(first, example);
    } else {
      setMatches(found);
      update({ example });
    }
  }

  /** A regional package for the place of the house, not yet said yes or no to (#299). */
  const pending = askFirst?.match ?? (waiting ? lastMatch.current : undefined);
  const offerPlace = pending
    ? {
        ...(pending.country ? { country: pending.country } : {}),
        ...(pending.region ? { region: pending.region } : {}),
      }
    : state.place;
  const offer = offerPlace
    ? packagesFor(
        CATALOGUE,
        offerPlace,
        (pending ?? lastMatch.current ?? matchFromState(state))?.location,
      ).find(
        (pack) => !accepted.includes(pack.id) && !(sourceSettings.declined ?? []).includes(pack.id),
      )
    : undefined;

  const offerCard = offer
    ? (() => {
        const pack = offer;
        const example = askFirst ? askFirst.example : waiting ? lastExample.current : state.example;
        return (
          <RegionOffer
            t={t}
            language={language}
            pack={pack}
            loading={offerLoading}
            first={askFirst !== undefined}
            onAccept={() => {
              const settings = acceptPackage(sourceSettings, pack.id);
              changeSources(settings);
              setOfferLoading(true);
              const match = askFirst?.match ?? lastMatch.current ?? matchFromState(state);
              void (async () => {
                try {
                  if (match) await findBuildings(match, example, settings);
                } finally {
                  setOfferLoading(false);
                }
              })();
            }}
            onDecline={() => {
              const settings = declinePackage(sourceSettings, pack.id);
              changeSources(settings);
              // Asked before the search: go on with the other sources.
              if (askFirst) void findBuildings(askFirst.match, askFirst.example, settings);
            }}
          />
        );
      })()
    : undefined;

  const back = () => {
    const previous = STEPS[stepIndex - 1];
    if (previous) update({ step: previous });
  };

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="setup" t={t}>
        <div class="setup">
          <header class="setup__header">
            {/* Once every step is done, the assistant is where the house is changed later. */}
            <h1>{t(reachedIndex === STEPS.length - 1 ? "setup.titleDone" : "setup.title")}</h1>
          </header>
          <UpdateNotice t={t} />

          <p class="setup__progress">
            <span>
              {reachedIndex === STEPS.length - 1
                ? t("setup.progressDone")
                : t("setup.progress", { step: stepIndex + 1, total: STEPS.length })}
            </span>
            <progress max={STEPS.length} value={reachedIndex + 1} aria-hidden="true" />
          </p>
          {/* Steps already reached can be opened again; later ones wait for the earlier answers.
              They stand here on every screen: the views on the left keep only the three steps
              of the Workbench (#356). */}
          <nav class="setup__steps" aria-label={t("setup.stepsLabel")}>
            <ol>
              {STEPS.map((step, i) => {
                const title = t(
                  step === "house" && state.scratch ? "setup.step.describe" : STEP_TITLE[step],
                );
                const check = state.toCheck?.includes(step) ?? false;
                return (
                  <li key={step}>
                    {i <= reachedIndex && step !== state.step ? (
                      <button
                        type="button"
                        class="setup__step-link"
                        onClick={() => {
                          jumping.current = true;
                          update({ step });
                        }}
                      >
                        {title}
                        {check && (
                          <span class="setup__check-again"> · {t("setup.checkAgain")}</span>
                        )}
                      </button>
                    ) : (
                      <span aria-current={step === state.step ? "step" : undefined}>
                        {title}
                        {i > reachedIndex && (
                          <span class="visually-hidden"> ({t("setup.stepLater")})</span>
                        )}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>

          <section class="setup__step" aria-labelledby="setup-step">
            <h2 id="setup-step" ref={heading} tabIndex={-1}>
              {t(
                state.step === "house" && state.scratch
                  ? "setup.step.describe"
                  : STEP_TITLE[state.step],
              )}
            </h2>

            {/* Smart home first (#366): connect it, or take the address from its location. */}
            {state.step === "address" && state.scratch === undefined && (
              <SmartHomeFirst
                t={t}
                lookUp={(location) => {
                  const osm = sources.find((source) => source.reverse !== undefined);
                  return osm?.reverse
                    ? osm.reverse(location, { language })
                    : Promise.resolve(undefined);
                }}
                onChoose={(match) => {
                  // The suggested address stands in the field, so it is plain what was taken.
                  setQuery(match.label);
                  void findBuildings(match, false);
                }}
              />
            )}
            {state.step === "address" && (
              <AddressStep
                t={t}
                query={query}
                setQuery={setQuery}
                busy={busy !== undefined}
                status={busy ? t(busy) : undefined}
                problem={problem ? t(problem) : undefined}
                locateDenied={problem === "setup.locateDenied"}
                onLocate={locate}
                matches={matches}
                onSearch={(example) => void search(example ? EXAMPLE_ADDRESS : query, example)}
                onChoose={(match) => void findBuildings(match, state.example)}
                described={state.scratch !== undefined}
                onScratch={() => {
                  setMatches([]);
                  update({
                    step: "house",
                    example: false,
                    scratch: state.scratch ?? { front: 10, depth: 12 },
                    buildings: [],
                    roads: [],
                    used: [],
                    failed: [],
                    chosenId: undefined,
                    levels: state.levels ?? 2,
                  });
                }}
                sends={active.map((s) => localize(s.sends, language))}
                progress={
                  askFirst
                    ? offerCard
                    : progress && (
                        <SearchProgress
                          t={t}
                          sources={progress.sources}
                          seconds={Math.max(0, Math.floor((now - progress.since) / 1000))}
                          now={now}
                          onStop={stopLookup}
                        >
                          {offerCard}
                        </SearchProgress>
                      )
                }
                advanced={
                  <AdvancedSources
                    t={t}
                    language={language}
                    sources={sources.filter((s) => !CATALOGUE.some((p) => p.id === s.id))}
                    packages={CATALOGUE}
                    settings={sourceSettings}
                    onChange={changeSources}
                  />
                }
              />
            )}

            {state.step === "house" && state.scratch && (
              <ScratchStep
                t={t}
                language={language}
                state={state}
                onChange={update}
                onConfirm={() => {
                  update({
                    step: "area",
                    area: state.area ?? "house",
                    garden: state.garden ?? "none",
                  });
                }}
              >
                <RoofFloors
                  t={t}
                  language={language}
                  site={chosenSite(state)}
                  state={state}
                  onChange={update}
                />
              </ScratchStep>
            )}

            {state.step === "house" && offerCard}

            {state.step === "house" && !state.scratch && (
              <HouseStep
                status={busy ? t(busy) : undefined}
                t={t}
                language={language}
                state={state}
                parcelFailed={parcelFailed}
                parcelLoading={parcelLoading}
                aerial={aerialSource}
                onRetryParcels={() => {
                  setParcelFailed(false);
                  setParcelTry((n) => n + 1);
                }}
                onChange={update}
                onConfirm={() => {
                  update({
                    step: "area",
                    area: state.area ?? "house",
                    garden: state.garden ?? "none",
                  });
                }}
              />
            )}

            {state.step === "area" && (
              <AreaStep
                t={t}
                language={language}
                state={state}
                onChange={update}
                onConfirm={() => {
                  // The aerial photo goes along for the plan, if it was on (#552).
                  const site = chosenSite(state, state.aerial !== false ? aerialSource : undefined);
                  if (!site) return;
                  const extent = chosenExtent(state, site.outline);
                  const roof = roofOf(state, site);
                  const house = houseFromSetup({
                    site,
                    levels: state.levels ?? 1,
                    basement: state.basement ?? false,
                    floorKinds: floorKindsOf(state, roof),
                    ...(state.basementShare !== undefined
                      ? { basementShare: state.basementShare }
                      : {}),
                    roof,
                    gables: gablesOf(state, site, roof),
                    area:
                      state.area === "apartment"
                        ? {
                            kind: "apartment",
                            levels: state.apartmentLevels ?? [],
                            ...(extent ? { extent } : {}),
                          }
                        : { kind: "house" },
                    garden: state.garden ?? "none",
                  });
                  // Coming back to change an answer keeps what was added later:
                  // rooms, walls and devices on floors that still exist.
                  const before = state.house;
                  const floorIds = new Set(house.building.floors.map((f) => f.id));
                  const kept = before
                    ? {
                        ...house,
                        apartment: {
                          ...house.apartment,
                          rooms: before.apartment.rooms.filter((r) => floorIds.has(r.floorId)),
                          ...(before.apartment.walls
                            ? {
                                walls: before.apartment.walls.filter((w) =>
                                  floorIds.has(w.floorId),
                                ),
                              }
                            : {}),
                          ...(before.apartment.openings
                            ? {
                                openings: before.apartment.openings.filter((o) =>
                                  floorIds.has(o.floorId),
                                ),
                              }
                            : {}),
                        },
                        household: before.household,
                      }
                    : house;
                  const chosen = state.buildings?.find((b) => b.candidate.id === state.chosenId);
                  // The frame: outer walls on every own floor (#206). Windows, doors and rooms
                  // are drawn in openPlan3D (#207). The buildings and roads around are no longer needed.
                  update({
                    step: "done",
                    house: withOuterWalls(kept),
                    buildings: chosen ? [chosen] : [],
                    roads: [],
                  });
                }}
              />
            )}

            {state.step === "done" && state.house && (
              <>
                <DoneStep t={t} language={language} state={state} />
                <FrameStep t={t} language={language} house={state.house} />
              </>
            )}

            {/* On the first step, status and problems appear at the button that started them. */}
            <div role="status" class="setup__status">
              {busy && state.step !== "address" && state.step !== "house" && <p>{t(busy)}</p>}
              {problem && state.step !== "address" && <p class="setup__error">{t(problem)}</p>}
              {savedNote && <p class="setup__saved">{t("setup.laterSaved")}</p>}
            </div>
          </section>

          <nav class="setup__nav" aria-label={t("setup.title")}>
            {stepIndex > 0 && (
              <button type="button" class="toggle" onClick={back}>
                {t("setup.back")}
              </button>
            )}
            {state.step !== "done" && (
              <button
                type="button"
                class="toggle"
                onClick={() => {
                  saveSetup(state);
                  setSavedNote(true);
                }}
              >
                {t("setup.later")}
              </button>
            )}
            {stepIndex > 0 && (
              <button
                type="button"
                class="toggle"
                onClick={() => {
                  // Everything goes, not just the step: the state is replaced, not merged.
                  const before = state;
                  clearSetup();
                  setMatches([]);
                  setQuery("");
                  setBusy(undefined);
                  setProblem(undefined);
                  setSavedNote(false);
                  setState(INITIAL);
                  setBeforeStart(before);
                }}
              >
                {t("setup.startOver")}
              </button>
            )}
            <p role="status" class="setup__undo">
              {beforeStart && (
                <>
                  {t("setup.startedOver")}{" "}
                  <button
                    type="button"
                    class="toggle"
                    onClick={() => {
                      setState(beforeStart);
                      setBeforeStart(undefined);
                    }}
                  >
                    {t("setup.startOverUndo")}
                  </button>
                </>
              )}
            </p>
          </nav>
        </div>
      </Workspace>
    </>
  );
}

function AddressStep({
  t,
  query,
  setQuery,
  busy,
  status,
  problem,
  locateDenied = false,
  onLocate,
  matches,
  onSearch,
  onChoose,
  onScratch,
  described = false,
  sends,
  progress,
  advanced,
}: {
  t: Translate;
  query: string;
  setQuery: (q: string) => void;
  busy: boolean;
  /** What is happening right now, shown at the buttons that started it. */
  status: string | undefined;
  problem: string | undefined;
  /** The browser refused the position without asking: show how to allow it (#399). */
  locateDenied?: boolean;
  onLocate: () => void;
  matches: readonly AddressMatch[];
  onSearch: (example: boolean) => void;
  onChoose: (match: AddressMatch) => void;
  onScratch: () => void;
  /** The house was described by hand; a search now compares the map with it (#78). */
  described?: boolean;
  sends: readonly string[];
  /** What the search for the buildings is waiting for, with a way to stop it (#312). */
  progress?: ComponentChildren;
  /** The "Advanced" section with the data sources (#91). */
  advanced: ComponentChildren;
}) {
  const [picked, setPicked] = useState(0);
  return (
    <>
      <p>{t("setup.addressIntro")}</p>
      {described && <p class="setup__hint">{t("setup.compareIntro")}</p>}
      <form
        class="setup__form"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch(false);
        }}
      >
        <label for="setup-address">{t("setup.addressLabel")}</label>
        <input
          id="setup-address"
          type="text"
          autocomplete="street-address"
          required
          minLength={3}
          value={query}
          disabled={busy}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
          }}
        />
        <button type="submit" class="primary" disabled={busy} aria-busy={busy}>
          {busy ? t("setup.working") : t("setup.find")}
        </button>
        <p class="setup__or">{t("setup.or")}</p>
        <button type="button" class="toggle" disabled={busy} onClick={onLocate}>
          {t("setup.locate")}
        </button>
        <p class="setup__hint">{t("setup.locateHint")}</p>
        {/* The result right below the buttons, as in Ablago (#272). */}
        <div role="status" class="setup__status setup__status--here">
          {status && <p class="result result--info">{status}</p>}
          {problem && <p class="result result--warn">{problem}</p>}
        </div>
        {locateDenied && (
          <LocateHelp
            t={t}
            device={detectLocateDevice(navigator.userAgent, navigator.maxTouchPoints)}
          />
        )}
      </form>
      {progress}

      {matches.length > 1 && (
        <fieldset class="setup__choices">
          <legend>{t("setup.whichAddress")}</legend>
          {matches.map((match, i) => (
            <label key={match.id} class="setup__choice">
              <input
                type="radio"
                name="setup-match"
                checked={picked === i}
                onChange={() => {
                  setPicked(i);
                }}
              />
              <span>{match.label}</span>
            </label>
          ))}
          <button
            type="button"
            class="primary"
            disabled={busy}
            onClick={() => {
              const match = matches[picked];
              if (match) onChoose(match);
            }}
          >
            {t("setup.useAddress")}
          </button>
        </fieldset>
      )}

      <details class="setup__privacy">
        <summary>{t("setup.privacyHeading")}</summary>
        <ul>
          {sends.map((line) => (
            <li key={line}>{line}</li>
          ))}
          <li>{t("setup.privacyAddress")}</li>
        </ul>
      </details>

      <p class="setup__example">
        <button
          type="button"
          class="toggle"
          disabled={busy}
          onClick={() => {
            onSearch(true);
          }}
        >
          {t("setup.example")}
        </button>
        <span>{t("setup.exampleNote")}</span>
      </p>

      <section class="setup__scratch" aria-labelledby="setup-scratch">
        <h3 id="setup-scratch">{t("setup.scratchHeading")}</h3>
        <p>{t("setup.scratchIntro")}</p>
        <button type="button" class="toggle" disabled={busy} onClick={onScratch}>
          {t("setup.scratchStart")}
        </button>
      </section>

      {advanced}
    </>
  );
}

function describe(t: Translate, building: RankedBuilding): string {
  const c = building.candidate;
  const parts = [
    c.label ? t("setup.buildingNumber", { label: c.label }) : t("setup.building"),
    building.distance === 0
      ? t("setup.atAddress")
      : t("setup.away", { distance: Math.round(building.distance) }),
    t("setup.footprint", { area: building.area }),
  ];
  if (c.levels) parts.push(t("setup.floorsKnown", { count: c.levels }));
  return parts.join(" · ");
}

function HouseStep({
  status,
  t,
  language,
  state,
  parcelFailed = false,
  parcelLoading = false,
  aerial,
  onRetryParcels,
  onChange,
  onConfirm,
}: {
  /** What is still loading, shown above the buildings. */
  status: string | undefined;
  t: Translate;
  language: Language;
  state: SetupState;
  /** The land register did not answer when asked for the parcels (#77). */
  parcelFailed?: boolean;
  /** The parcels are still being fetched. */
  parcelLoading?: boolean;
  /** An aerial photo for the region, if there is one (#265); never for the example. */
  aerial?: AerialSource | undefined;
  onRetryParcels?: () => void;
  onChange: (change: Partial<SetupState>) => void;
  onConfirm: () => void;
}) {
  const buildings = state.buildings ?? [];
  const chosen = buildings.find((b) => b.candidate.id === state.chosenId);
  const candidate = chosen ? chosenCandidate(state, chosen.candidate) : undefined;
  const site = candidate ? candidateToSite(candidate, surroundings(state)) : undefined;
  // The source of the outline first (#59).
  const sources = candidate
    ? [candidate.attribution, ...(candidate.also ?? [])]
        .map((a) => a.text)
        .filter((text, i, all) => all.indexOf(text) === i)
    : [];

  if (buildings.length === 0) {
    return (
      <>
        <p>{t("setup.noBuildings")}</p>
        <SourceNotes t={t} state={state} />
      </>
    );
  }

  const rect = site ? boundingRect(site.outline) : undefined;
  const unnamed = Object.values(state.plot ?? {}).some((name) => name.trim() === "");
  const rings = chosenParcels(state);
  const parcels = state.parcels;
  const setParcels = (chosen: number[]) => {
    if (!parcels) return;
    onChange({
      plot: plotForParcels(state, chosen, (n) => t("setup.plotDefaultName", { n })),
      parcels: { ...parcels, chosen },
    });
  };
  const sides = site ? facades(site.outline) : [];
  const [a, b] = sides;

  return (
    <>
      <div role="status" class="setup__status">
        {status && <p class="setup__busy">{status}</p>}
      </div>
      <div class="setup__house">
        <BuildingMap
          buildings={buildings}
          chosenId={state.chosenId}
          plotIds={Object.keys(state.plot ?? {})}
          parcels={
            rings && parcels
              ? offeredParcels(parcels.all, parcels.chosen).map((i) => ({
                  ring: parcels.all[i] ?? [],
                  letter: parcelLabel(parcels, i),
                  chosen: parcels.chosen.includes(i),
                  onTap: () => {
                    if (i === 0) return;
                    setParcels(
                      parcels.chosen.includes(i)
                        ? parcels.chosen.filter((c) => c !== i)
                        : [...parcels.chosen, i],
                    );
                  },
                }))
              : []
          }
          aerial={aerial && state.aerial !== false ? aerial : undefined}
          label={t("setup.mapLabel")}
          north={t("setup.northShort")}
          t={t}
        />
        <ChoiceList
          label={t("setup.isThisYours")}
          name="setup-building"
          summary={
            chosen
              ? `${String(buildings.indexOf(chosen) + 1)}. ${describe(t, chosen)}`
              : t("setup.noneChosen")
          }
          choices={buildings.map((building, i) => ({
            value: building.candidate.id,
            label: <Numbered n={i + 1} text={describe(t, building)} />,
          }))}
          selected={state.chosenId ? [state.chosenId] : []}
          onChange={([id]) => {
            const building = buildings.find((b) => b.candidate.id === id);
            if (!building) return;
            const levels = candidateToSite(building.candidate).levels;
            // Still on the same plot: keep the parcels and the plot; else ask again.
            const kept =
              parcels && rings && othersOnParcels([building], rings, undefined).length > 0
                ? { ...parcels, buildingId: building.candidate.id }
                : undefined;
            const plot =
              parcels && !kept ? undefined : without(state.plot ?? {}, building.candidate.id);
            onChange({
              chosenId: building.candidate.id,
              levels: levels ?? 1,
              parcels: kept,
              plot,
              streetSides: undefined,
              outlineSource: undefined,
              ...FRESH_HOUSE,
            });
          }}
        />
      </div>
      {aerial && (
        <p class="setup__hint setup__aerial-note">
          <button
            type="button"
            class="toggle"
            aria-pressed={state.aerial !== false}
            onClick={() => {
              onChange({ aerial: state.aerial === false });
            }}
          >
            {t("setup.aerialShow")}
          </button>{" "}
          {state.aerial !== false && (
            <span>
              {aerial.attribution.text}. {aerial.age ? localize(aerial.age, language) : ""}
            </span>
          )}
        </p>
      )}
      {state.ground && state.ground.buildingId === state.chosenId && (
        <GroundNote t={t} language={language} ground={state.ground} />
      )}
      {chosen && (
        <SourceComparison
          t={t}
          language={language}
          candidate={chosen.candidate}
          chosen={state.outlineSource}
          onChoose={(source) => {
            // A new outline has new sides: the street sides are worked out again.
            onChange({ outlineSource: source, streetSides: undefined });
          }}
        />
      )}
      {state.compareWith && site && (
        <Comparison
          t={t}
          language={language}
          own={state.compareWith}
          site={site}
          onChange={onChange}
        />
      )}
      {!rings && parcelLoading && (
        <p class="setup__hint" aria-live="polite">
          {t("setup.parcelLoading")}
        </p>
      )}
      {!rings && parcelFailed && (
        <p class="setup__hint">
          {t("setup.parcelFailed")}{" "}
          <button type="button" class="toggle" onClick={onRetryParcels}>
            {t("setup.parcelRetry")}
          </button>
        </p>
      )}
      {rings && (
        <>
          <p class="setup__hint">
            {t(
              othersOnParcels(buildings, rings, state.chosenId).length > 0
                ? "setup.parcelHintOthers"
                : "setup.parcelHint",
            )}
          </p>
          <ParcelChoices t={t} language={language} state={state} onToggle={setParcels} />
        </>
      )}

      {buildings.length > 1 && (
        <PlotChoices
          t={t}
          language={language}
          buildings={buildings}
          state={state}
          onChange={onChange}
        />
      )}

      {site && rect && (
        <section class="setup__facts" aria-labelledby="setup-facts">
          <h3 id="setup-facts">{t("setup.facts")}</h3>
          <p>
            {t("setup.factFootprint", {
              area: chosen?.area ?? 0,
              width: rect.width.toLocaleString(language, { maximumFractionDigits: 1 }),
              depth: rect.depth.toLocaleString(language, { maximumFractionDigits: 1 }),
            })}
          </p>
          {a && b && (
            <p>
              {t("setup.factSides", {
                a: t(`compass.${a.facing}` as MessageKey),
                b: t(`compass.${b.facing}` as MessageKey),
              })}
            </p>
          )}
          <label class="setup__field">
            <span>{t("setup.factFloors")}</span>
            <input
              type="number"
              min={1}
              max={60}
              inputMode="numeric"
              value={state.levels ?? 1}
              aria-describedby="setup-floors-hint"
              onInput={(event) => {
                const n = Math.round(Number(event.currentTarget.value));
                if (Number.isFinite(n) && n >= 1 && n <= 60) onChange({ levels: n });
              }}
            />
          </label>
          <p id="setup-floors-hint" class="setup__hint">
            {t("setup.floorsHint")}
          </p>
          <label class="setup__check">
            <input
              type="checkbox"
              checked={state.basement ?? false}
              onChange={(event) => {
                onChange({ basement: event.currentTarget.checked });
              }}
            />
            <span>{t("setup.basement")}</span>
          </label>
          <RoofFloors t={t} language={language} site={site} state={state} onChange={onChange} />
          <Sides
            t={t}
            language={language}
            facades={site.facades ?? []}
            onStreet={(indices) => {
              onChange({ streetSides: indices });
            }}
          />
          <p class="setup__sources">
            {t("setup.sources", { sources: formatList(language, sources) })}
          </p>
        </section>
      )}

      <SourceNotes t={t} state={state} />

      {unnamed && <p class="setup__error">{t("setup.plotNameMissing")}</p>}
      <button type="button" class="primary" disabled={!chosen || unnamed} onClick={onConfirm}>
        {t("setup.confirmHouse")}
      </button>
    </>
  );
}

/**
 * The person's own answers next to what the map says (#78), after they
 * described the house by hand and looked up the address later. They decide
 * which to keep; nothing changes until they do.
 */
function Comparison({
  t,
  language,
  own,
  site,
  onChange,
}: {
  t: Translate;
  language: Language;
  own: NonNullable<SetupState["compareWith"]>;
  site: Site;
  onChange: (change: Partial<SetupState>) => void;
}) {
  const metres = (n: number) => n.toLocaleString(language, { maximumFractionDigits: 1 });
  const rect = boundingRect(site.outline);
  const size = (a: number, b: number) =>
    t("setup.compareSizeValue", { a: metres(a), b: metres(b), area: Math.round(a * b) });
  const rows = [
    {
      what: t("setup.compareSize"),
      own: size(own.front, own.depth),
      map: size(rect.width, rect.depth),
    },
    {
      what: t("setup.compareLevels"),
      own: String(own.levels),
      map: site.levels !== undefined ? String(site.levels) : t("setup.compareUnknown"),
    },
  ];
  return (
    <section class="setup__facts" aria-labelledby="setup-compare">
      <h3 id="setup-compare">{t("setup.compareHeading")}</h3>
      <table class="setup__table">
        <thead>
          <tr>
            <td />
            <th scope="col">{t("setup.compareOwn")}</th>
            <th scope="col">{t("setup.compareMap")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.what}>
              <th scope="row">{row.what}</th>
              <td>{row.own}</td>
              <td>{row.map}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="setup__hint">{t("setup.compareHint")}</p>
      <p class="setup__actions">
        <button
          type="button"
          class="toggle"
          onClick={() => {
            // The outline from the map; the floors as the person knows them.
            onChange({ compareWith: undefined, levels: own.levels });
          }}
        >
          {t("setup.compareTakeMap")}
        </button>{" "}
        <button
          type="button"
          class="toggle"
          onClick={() => {
            const { levels, ...scratch } = own;
            onChange({
              scratch,
              levels,
              compareWith: undefined,
              buildings: [],
              roads: [],
              used: [],
              failed: [],
              chosenId: undefined,
              plot: undefined,
              parcels: undefined,
            });
          }}
        >
          {t("setup.compareKeepOwn")}
        </button>
      </p>
    </section>
  );
}

/**
 * What the search for the buildings is waiting for (#312): one line per data
 * source, the seconds so far, a calm hint when it takes long, and a way to stop.
 * Only state changes are announced; the seconds are not read out.
 */
function SearchProgress({
  t,
  sources,
  seconds,
  now,
  onStop,
  children,
}: {
  t: Translate;
  sources: readonly SourceProgress[];
  seconds: number;
  now: number;
  onStop: () => void;
  children?: ComponentChildren;
}) {
  const key = {
    asking: "setup.progressAsking",
    waiting: "setup.progressBusy",
    done: "setup.progressDone",
    failed: "setup.progressFailed",
  } as const;
  return (
    <section class="setup__search-progress" aria-labelledby="setup-progress">
      <h3 id="setup-progress" class="setup__progress-heading">
        {t("setup.progressHeading")}
      </h3>
      <ul aria-live="polite">
        <li class="is-done">
          <span aria-hidden="true">✓ </span>
          {t("setup.progressAddress")}
        </li>
        {sources
          // Once the pause is over, the busy source is being asked again.
          .map((source) =>
            source.state === "waiting" && (source.retryAt ?? 0) <= now
              ? { ...source, state: "asking" as const }
              : source,
          )
          .map((source) => (
            <li key={source.id} class={`is-${source.state}`}>
              <span aria-hidden="true">
                {source.state === "done" ? "✓ " : source.state === "failed" ? "✗ " : "… "}
              </span>
              {t(key[source.state], { source: source.name })}
              {source.state === "asking" && (
                <span aria-hidden="true"> · {t("setup.progressSeconds", { seconds })}</span>
              )}
              {source.state === "waiting" && source.retryAt !== undefined && (
                <span aria-hidden="true">
                  {" "}
                  ·{" "}
                  {t("setup.progressRetry", {
                    seconds: Math.max(0, Math.ceil((source.retryAt - now) / 1000)),
                  })}
                </span>
              )}
              {source.fallback && (
                <>
                  <br />
                  <small>
                    {t(
                      source.fallback.tiles
                        ? "setup.progressFallbackTiles"
                        : source.fallback.slow
                          ? "setup.progressFallbackSlow"
                          : "setup.progressFallback",
                      {
                        from: source.fallback.from,
                        to: source.fallback.to,
                      },
                    )}
                  </small>
                </>
              )}
            </li>
          ))}
        {seconds * 1000 >= LOOKUP_SLOW_MS && <li class="setup__hint">{t("setup.progressSlow")}</li>}
      </ul>
      <p>
        <button type="button" class="toggle" onClick={onStop}>
          {t("setup.progressStop")}
        </button>
      </p>
      {children}
    </section>
  );
}

/** How high the ground lies at the house and which way it falls (#302). */
function GroundNote({
  t,
  language,
  ground,
}: {
  t: Translate;
  language: Language;
  ground: NonNullable<SetupState["ground"]>;
}) {
  const metres = (n: number) => n.toLocaleString(language, { maximumFractionDigits: 1 });
  return (
    <p class="setup__hint">
      {ground.fall < 0.3
        ? t("setup.groundLevel", { height: metres(ground.height) })
        : t("setup.groundSlope", {
            height: metres(ground.height),
            fall: metres(ground.fall),
            across: metres(ground.across),
            direction: t(`compass.${compassOf(ground.towards)}` as MessageKey),
          })}{" "}
      <small>{ground.attribution.text}</small>
    </p>
  );
}

/**
 * The address of the house as far as the setup keeps it: the region and the
 * middle of the chosen building. Used to ask again after a reload.
 */
function matchFromState(state: SetupState): AddressMatch | undefined {
  const chosen = state.buildings?.find((b) => b.candidate.id === state.chosenId);
  const outline = chosen?.candidate.outline ?? [];
  if (outline.length === 0) return undefined;
  const n = outline.length;
  return {
    id: "setup:house",
    label: "",
    location: {
      lat: outline.reduce((sum, p) => sum + p.lat, 0) / n,
      lon: outline.reduce((sum, p) => sum + p.lon, 0) / n,
    },
    ...(state.place?.country ? { country: state.place.country } : {}),
    ...(state.place?.region ? { region: state.place.region } : {}),
  };
}

/** A copy of a record without one key. */
function without(record: Readonly<Record<string, string>>, key: string): Record<string, string> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
}

/**
 * Further buildings on the same plot (#77): a checkbox for each other
 * building, and a name for each ticked one. Works without the drawing.
 */
function PlotChoices({
  t,
  language,
  buildings,
  state,
  onChange,
}: {
  t: Translate;
  language: Language;
  buildings: readonly RankedBuilding[];
  state: SetupState;
  onChange: (change: Partial<SetupState>) => void;
}) {
  const plot = state.plot ?? {};
  const others = buildings
    .map((building, i) => ({ building, n: i + 1 }))
    .filter(({ building }) => building.candidate.id !== state.chosenId);
  const ticked = others.filter(({ building }) => building.candidate.id in plot);
  return (
    <section class="setup__plot" aria-describedby="setup-plot-hint">
      <ChoiceList
        label={t("setup.plotQuestion")}
        name="setup-plot"
        multiple
        summary={
          ticked.length === 0
            ? t("setup.plotNone")
            : formatList(
                language,
                ticked.map(({ building }) => plot[building.candidate.id] ?? ""),
              )
        }
        choices={others.map(({ building, n }) => ({
          value: building.candidate.id,
          label: <Numbered n={n} text={describe(t, building)} />,
        }))}
        selected={ticked.map(({ building }) => building.candidate.id)}
        onChange={(ids) => {
          onChange({
            plot: Object.fromEntries(
              ids.map((id) => {
                const n = buildings.findIndex((b) => b.candidate.id === id) + 1;
                return [id, plot[id] ?? t("setup.plotDefaultName", { n })];
              }),
            ),
          });
        }}
      />
      <p id="setup-plot-hint" class="setup__hint">
        {t("setup.plotHint")}
      </p>
      {ticked.map(({ building, n }) => {
        const id = building.candidate.id;
        const nameId = `setup-plot-${String(n)}`;
        const levelsId = `setup-plot-levels-${String(n)}`;
        const levels =
          state.plotLevels?.[id] ??
          estimateLevels(building.candidate.levels, building.candidate.height) ??
          1;
        return (
          <div key={id} class="setup__plot-building">
            <label class="setup__field" for={nameId}>
              <span>{t("setup.plotName", { n })}</span>
              <input
                id={nameId}
                type="text"
                maxLength={60}
                value={plot[id]}
                onInput={(event) => {
                  onChange({ plot: { ...plot, [id]: event.currentTarget.value } });
                }}
              />
            </label>
            <label class="setup__field" for={levelsId}>
              <span>{t("setup.plotLevels", { n })}</span>
              <input
                id={levelsId}
                type="number"
                min={1}
                max={60}
                inputMode="numeric"
                value={levels}
                onInput={(event) => {
                  const value = Math.round(Number(event.currentTarget.value));
                  if (Number.isFinite(value) && value >= 1 && value <= 60) {
                    onChange({ plotLevels: { ...state.plotLevels, [id]: value } });
                  }
                }}
              />
            </label>
          </div>
        );
      })}
    </section>
  );
}

/** A building's text with its number from the drawing. */
function Numbered({ n, text }: { n: number; text: string }) {
  return (
    <>
      <span class="setup__number" aria-hidden="true">
        {n}
      </span>{" "}
      {text}
    </>
  );
}

/** The chosen building with the outline from the source the person picked (#59). */
function chosenCandidate(state: SetupState, candidate: BuildingCandidate): BuildingCandidate {
  return state.outlineSource ? withOutlineFrom(candidate, state.outlineSource) : candidate;
}

/** The house as chosen on the map, or as described from scratch (#78). */
function chosenSite(state: SetupState, aerial?: AerialSource): Site | undefined {
  // Only the state, for the building code the plan check names (#780); never the address.
  const region = state.place?.region;
  const chosen = state.buildings?.find((b) => b.candidate.id === state.chosenId);
  const site = state.scratch
    ? siteFromScratch({ ...state.scratch, levels: state.levels ?? 1 })
    : chosen
      ? candidateToSite(chosenCandidate(state, chosen.candidate), {
          ...surroundings(state),
          ...(aerial ? { aerial } : {}),
        })
      : undefined;
  const streets = state.streetSides;
  const placed = site && region && !state.scratch ? { ...site, region } : site;
  if (!placed?.facades || !streets) return placed;
  // The person knows best which side faces the street.
  return {
    ...placed,
    facades: placed.facades.map((f) =>
      f.kind === "shared" ? f : { ...f, kind: streets.includes(f.index) ? "street" : "other" },
    ),
  };
}

/** What is around the chosen building: the other buildings and the roads (#61). */
function surroundings(state: SetupState): Surroundings {
  const parcels = chosenParcels(state);
  const buildings = state.buildings ?? [];
  return {
    neighbours: buildings.map((b) => b.candidate),
    roads: state.roads ?? [],
    plot: Object.entries(state.plot ?? {}).flatMap(([id, name]) => {
      const building = buildings.find((b) => b.candidate.id === id);
      const levels = state.plotLevels?.[id];
      return building && id !== state.chosenId
        ? [{ candidate: building.candidate, name, ...(levels !== undefined ? { levels } : {}) }]
        : [];
    }),
    ...(parcels ? { parcels } : {}),
  };
}

/** The sides of the house as a list: direction, length, street side or shared wall. */
function Sides({
  t,
  language,
  facades,
  onStreet,
}: {
  t: Translate;
  language: Language;
  facades: readonly SiteFacade[];
  /** The person corrects which sides face the street. */
  onStreet: (indices: number[]) => void;
}) {
  const shown = facades.filter((f) => f.length >= 2);
  if (shown.length === 0) return null;
  const direction = (f: SiteFacade) => t(`compass.${f.facing}` as MessageKey);
  const open = shown.filter((f) => f.kind !== "shared");
  const streets = open.filter((f) => f.kind === "street");
  // The garden is asked only later, so the side opposite the street is "the back" here.
  const allRoles = facadeRoles(facades);
  const roles = new Map(facades.map((f, i) => [f, allRoles[i]]));
  const roleWords: Partial<Record<FacadeRole, MessageKey>> = {
    street: "setup.sideStreet",
    shared: "setup.sideShared",
    back: "setup.sideBack",
  };
  return (
    <>
      <h4 class="setup__subheading">{t("setup.sidesHeading")}</h4>
      <ul class="setup__sides">
        {shown.map((f) => (
          <li key={f.index}>
            {t("setup.side", {
              direction: t(`compass.${f.facing}` as MessageKey),
              length: f.length.toLocaleString(language, { maximumFractionDigits: 1 }),
            })}
            {(() => {
              const role = roles.get(f);
              const words = role && roleWords[role];
              return (
                words && (
                  <strong>
                    {" · "}
                    {t(words)}
                  </strong>
                )
              );
            })()}
          </li>
        ))}
      </ul>
      {open.length > 0 && (
        <ChoiceList
          label={t("setup.streetQuestion")}
          name="setup-street"
          multiple
          summary={
            streets.length === 0
              ? t("setup.streetNone")
              : formatList(language, streets.map(direction))
          }
          choices={open.map((f) => ({
            value: String(f.index),
            label: t("setup.side", {
              direction: direction(f),
              length: f.length.toLocaleString(language, { maximumFractionDigits: 1 }),
            }),
          }))}
          selected={streets.map((f) => String(f.index))}
          onChange={(values) => {
            onStreet(values.map(Number));
          }}
        />
      )}
    </>
  );
}

function SourceNotes({ t, state }: { t: Translate; state: SetupState }) {
  return (
    <>
      {(state.failed ?? []).map((id) => {
        const source = state.failedNames?.[id] ?? id;
        return (
          <p key={id} class="setup__note">
            {t("setup.sourceFailed", { source })}
            {state.failedDetail?.[id] && (
              <>
                {" "}
                <small>{t("setup.sourceFailedDetail", { detail: state.failedDetail[id] })}</small>
              </>
            )}
          </p>
        );
      })}
    </>
  );
}

function AreaStep({
  t,
  language,
  state,
  onChange,
  onConfirm,
}: {
  t: Translate;
  language: Language;
  state: SetupState;
  onChange: (change: Partial<SetupState>) => void;
  onConfirm: () => void;
}) {
  const kinds = floorKindsOf(state, roofOf(state, chosenSite(state)));
  // Only floors people live on: not the basement, an unused attic or the top loft.
  const levels = kinds.flatMap((kind, level) =>
    kind === "full" || kind === "attic" ? [level] : [],
  );
  const own = state.apartmentLevels ?? [];
  const area: AreaChoice = state.area ?? "house";
  const garden: GardenChoice = state.garden ?? "none";
  const missingFloor = area === "apartment" && !own.some((l) => levels.includes(l));
  const outline = chosenSite(state)?.outline ?? [];
  const badExtent =
    area === "apartment" &&
    state.extentChoice === "custom" &&
    chosenExtent(state, outline) === undefined;

  return (
    <>
      <fieldset class="setup__choices">
        <legend>{t("setup.areaQuestion")}</legend>
        {(["house", "apartment"] as const).map((choice) => (
          <label key={choice} class="setup__choice">
            <input
              type="radio"
              name="setup-area"
              checked={area === choice}
              onChange={() => {
                onChange({ area: choice });
              }}
            />
            <span>{t(choice === "house" ? "setup.areaHouse" : "setup.areaApartment")}</span>
          </label>
        ))}
      </fieldset>

      {area === "apartment" && (
        <fieldset
          class="setup__choices"
          aria-describedby={missingFloor ? "setup-floor-missing" : undefined}
        >
          <legend>{t("setup.whichFloors")}</legend>
          {[...levels].reverse().map((level) => (
            <label key={level} class="setup__choice">
              <input
                type="checkbox"
                checked={own.includes(level)}
                onChange={(event) => {
                  const next = event.currentTarget.checked
                    ? [...own, level]
                    : own.filter((l) => l !== level);
                  onChange({ apartmentLevels: next.sort((x, y) => x - y) });
                }}
              />
              <span>{localize(floorName(level, kinds[level]), language)}</span>
            </label>
          ))}
          {missingFloor && (
            <p id="setup-floor-missing" class="setup__hint">
              {t("setup.chooseFloor")}
            </p>
          )}
        </fieldset>
      )}

      {area === "apartment" && outline.length >= 3 && (
        <ExtentPicker
          t={t}
          language={language}
          outline={outline}
          state={state}
          onChange={onChange}
        />
      )}

      <fieldset class="setup__choices" aria-describedby="setup-shared-note">
        <legend>{t("setup.gardenQuestion")}</legend>
        {(
          [
            ["private", "setup.gardenPrivate"],
            ["shared", "setup.gardenShared"],
            ["none", "setup.gardenNone"],
          ] as const
        ).map(([choice, key]) => (
          <label key={choice} class="setup__choice">
            <input
              type="radio"
              name="setup-garden"
              checked={garden === choice}
              onChange={() => {
                onChange({ garden: choice });
              }}
            />
            <span>{t(key)}</span>
          </label>
        ))}
        <p id="setup-shared-note" class="setup__hint">
          {t("setup.sharedNote")}
        </p>
      </fieldset>

      <button
        type="button"
        class="primary"
        disabled={missingFloor || badExtent}
        onClick={onConfirm}
      >
        {t("setup.continue")}
      </button>
    </>
  );
}

function DoneStep({ t, language, state }: { t: Translate; language: Language; state: SetupState }) {
  const house = state.house;
  if (!house) return null;
  const own = house.apartment.floorIds;
  const floors = house.building.floors.filter((f) => own?.includes(f.id));
  const aboveGround = house.building.floors.filter((f) => f.level >= 0).length;
  return (
    <>
      <p class="setup__success">{t("setup.doneHeading")}</p>
      <p>
        {own
          ? t("setup.doneSummaryApartment", {
              floors: formatList(
                language,
                floors.map((f) => localize(f.name, language)),
              ),
            })
          : t("setup.doneSummaryHouse", { count: aboveGround })}
      </p>
      <Findings t={t} language={language} house={house} />
    </>
  );
}
