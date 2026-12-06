import {
  describeFloorChange,
  floorToLaserlog,
  laserlogLink,
  roundTripFromLink,
  RoundTripError,
  takeFromLaserlog,
  type RoundTrip,
} from "@domusvox/openplan3d";
import { localize, type House, type LocalizedName } from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { currentHome } from "../homes/store.ts";

/**
 * "Measure with laserlog" (#296, docs/concept/14-laserlog.md): a link that opens the
 * shown floor in laserlog, which measures it room by room and brings it back here.
 * The floor travels after the `#`, so nothing is uploaded.
 */
/** The link that opens a floor in laserlog, or `failed` when this browser cannot make it. */
export function useLaserlogLink(
  house: House,
  floorId: string | undefined,
  language: Language,
): { link: string | undefined; failed: boolean } {
  const [link, setLink] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const floor = house.building.floors.find((f) => f.id === floorId);
  useEffect(() => {
    let current = true;
    setLink(undefined);
    setFailed(false);
    if (!floor) return;
    const entry = currentHome();
    const here = new URL(window.location.href);
    here.hash = "";
    here.search = "";
    try {
      const trip = floorToLaserlog(house, floor.id, {
        home: {
          id: entry?.id ?? "home",
          name: entry ? localize(entry.name, language) : localize(house.building.name, language),
        },
        returnTo: here.toString(),
        language,
      });
      laserlogLink(trip).then(
        (made) => {
          if (current) setLink(made);
        },
        () => {
          if (current) setFailed(true);
        },
      );
    } catch {
      setFailed(true);
    }
    return () => {
      current = false;
    };
  }, [house, floor, language]);
  return { link, failed };
}

export function Laserlog({
  house,
  floorId,
  language,
  t,
}: {
  house: House;
  floorId: string;
  language: Language;
  t: Translate;
}) {
  const { link, failed } = useLaserlogLink(house, floorId, language);
  const floor = house.building.floors.find((f) => f.id === floorId);
  if (!floor) return null;
  const name = localize(floor.name, language);
  return (
    <section class="editor__file" aria-labelledby="editor-laserlog">
      <h2 id="editor-laserlog">{t("edit.laserlogTitle")}</h2>
      <p class="editor__keys">{t("edit.laserlogNote")}</p>
      {link ? (
        <p>
          <a href={link} target="_blank" rel="noopener noreferrer">
            {t("edit.laserlogOpen", { floor: name })}
          </a>
        </p>
      ) : (
        failed && <p class="editor__keys">{t("edit.laserlogNoLink")}</p>
      )}
    </section>
  );
}

/**
 * A floor back from laserlog (#297): the plan page opened with `#/laserlog/v1/…`. Shows in
 * words what changes and takes it over only on "Take over"; undo works as for every edit.
 */
export function LaserlogBack({
  house,
  mine,
  language,
  t,
  newName,
  onTake,
}: {
  house: House;
  /** The page shows the person's own house (not the example). */
  mine: boolean;
  language: Language;
  t: Translate;
  newName: (n: number) => LocalizedName;
  onTake: (next: House, said: string, floorId: string | undefined) => void;
}) {
  const [trip, setTrip] = useState<RoundTrip | undefined>();
  const [problem, setProblem] = useState<"" | "unreadable" | "newer" | "other-home" | "demo">("");
  useEffect(() => {
    const read = () => {
      const link = window.location.href;
      if (!link.includes("#/laserlog/v1/")) return;
      // The floor is not kept in the address: reload and back stay clean.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      take(link);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => {
      window.removeEventListener("hashchange", read);
    };
  }, [mine]);
  function take(link: string) {
    roundTripFromLink(link).then(
      (read) => {
        if (!read) return;
        if (!mine) setProblem("demo");
        else if (read.home.id !== (currentHome()?.id ?? "home")) setProblem("other-home");
        else setTrip(read);
      },
      (error: unknown) => {
        setProblem(
          error instanceof RoundTripError && error.code === "newer-version"
            ? "newer"
            : "unreadable",
        );
      },
    );
  }
  const taken = useMemo(
    () => (trip ? takeFromLaserlog(house, trip, { newName, language }) : undefined),
    // Worked out once for the house as it was when the floor came.
    [trip],
  );
  if (problem)
    return (
      <section class="editor__file" aria-labelledby="editor-laserlog-back">
        <h2 id="editor-laserlog-back">{t("edit.laserlogBackTitle")}</h2>
        <p role="status">{t(`edit.laserlogBack.${problem}`)}</p>
        <button
          type="button"
          onClick={() => {
            setProblem("");
          }}
        >
          {t("edit.laserlogBackOk")}
        </button>
      </section>
    );
  if (!trip || !taken) return null;
  const lines = describeFloorChange(taken.change, language);
  const floorId = taken.house.building.floors.find((f) => f.level === trip.floor.level)?.id;
  return (
    <section class="editor__file" aria-labelledby="editor-laserlog-back">
      <h2 id="editor-laserlog-back">{t("edit.laserlogBackFloor", { floor: trip.floor.name })}</h2>
      <p>{t("edit.laserlogBackNote")}</p>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div class="toolbar">
        <button
          type="button"
          class="primary"
          onClick={() => {
            setTrip(undefined);
            onTake(taken.house, t("edit.saidLaserlogTaken", { floor: trip.floor.name }), floorId);
          }}
        >
          {t("edit.laserlogBackTake")}
        </button>
        <button
          type="button"
          onClick={() => {
            setTrip(undefined);
          }}
        >
          {t("edit.laserlogBackDrop")}
        </button>
      </div>
    </section>
  );
}
