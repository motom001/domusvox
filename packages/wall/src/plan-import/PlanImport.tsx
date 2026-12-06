import { localize, roomOutline, type House } from "@domusvox/core";
import type { Floorplan3dResult, LeftOutKind, ReadError } from "@domusvox/floorplan3d";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { setPageTitle } from "../homes/store.ts";
import { createTranslator, formatList, type Language, type MessageKey } from "../i18n/index.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";

const ERROR_KEY: Record<ReadError, MessageKey> = {
  "not-json": "import.error.notJson",
  "no-building": "import.error.noBuilding",
  "no-floors": "import.error.noFloors",
  "no-rooms": "import.error.noRooms",
  "newer-version": "import.error.newer",
};

const LEFT_OUT_KEY: Record<LeftOutKind, MessageKey> = {
  plot: "import.left.plot",
  roof: "import.left.roof",
  stairs: "import.left.stairs",
  furniture: "import.left.furniture",
  device: "import.left.device",
  opening: "import.left.opening",
  room: "import.left.room",
  walls: "import.left.walls",
};

type Ok = Extract<Floorplan3dResult, { ok: true }>;

const MARGIN = 0.5;
const pts = (points: readonly { x: number; y: number }[]) =>
  points.map((p) => `${String(p.x)},${String(p.y)}`).join(" ");

/**
 * Bring a floor plan from 3D Floorplan (#401): the file is read in this
 * browser, checked and shown first; nothing is kept until the person takes
 * it over. Taking it over is a new version of the open home, so the old
 * drawing can come back from the versions.
 */
export function PlanImport({ initialLanguage }: { initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [result, setResult] = useState<Floorplan3dResult | undefined>();
  const [fileName, setFileName] = useState("");
  const [done, setDone] = useState(false);
  const own = useMemo(() => loadOwnHouse(), []);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("import.title"));
  }, [language, t]);

  async function read(file: File) {
    setDone(false);
    setFileName(file.name);
    // Loaded on demand: the reader is only needed on this page.
    const { readFloorplan3d } = await import("@domusvox/floorplan3d");
    setResult(readFloorplan3d(await file.text()));
  }

  function takeOver(ok: Ok) {
    void import("@domusvox/floorplan3d").then(({ takeIntoHouse }) => {
      const current = own.kind === "mine" ? own.house : undefined;
      saveSetup(
        { ...loadSetup(), step: "done", house: takeIntoHouse(current, ok.house) },
        "import",
      );
      setDone(true);
    });
  }

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="plan-edit" t={t}>
        <div class="scan">
          <header class="scan__header">
            <h1>{t("import.title")}</h1>
          </header>
          <UpdateNotice t={t} />
          <p>{t("import.intro")}</p>
          <p class="scan__privacy">{t("scan.privacy")}</p>

          <label class="scan__file">
            <span>{t("import.choose")}</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void read(file);
              }}
            />
          </label>

          <div role="status" class="scan__status">
            {result && !result.ok && <p class="scan__error">{t(ERROR_KEY[result.error])}</p>}
            {result?.ok && (
              <p>
                {t("import.found", {
                  file: fileName,
                  floors: result.floors.length,
                  rooms: result.floors.reduce((n, f) => n + f.rooms, 0),
                  devices: result.house.household.devices.length,
                })}
              </p>
            )}
            {done && (
              <p>
                {t("import.done")} <a href="./plan-editor.html">{t("import.toPlan")}</a>
              </p>
            )}
          </div>

          {result?.ok && !done && (
            <>
              <section aria-labelledby="import-floors">
                <h2 id="import-floors">{t("import.check")}</h2>
                <ul>
                  {result.floors.map((floor) => (
                    <li key={floor.name}>
                      <strong>{floor.name}</strong>:{" "}
                      {t("import.floorLine", {
                        rooms: floor.rooms,
                        doors: floor.doors,
                        windows: floor.windows,
                        devices: floor.devices,
                      })}
                    </li>
                  ))}
                </ul>
                {result.unversioned && <p class="note">{t("import.unversioned")}</p>}
                {result.leftOut.length > 0 && (
                  <>
                    <h3>{t("import.leftOut")}</h3>
                    <ul>
                      {result.leftOut.map((item) => (
                        <li key={item.kind}>
                          {t(LEFT_OUT_KEY[item.kind], {
                            count: item.count,
                            names: formatList(language, [...item.names]),
                          })}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>

              <Preview house={result.house} language={language} heading={t("import.preview")} />

              <section aria-labelledby="import-take">
                <h2 id="import-take">{t("import.takeHeading")}</h2>
                <p>
                  {own.kind === "mine"
                    ? t("import.replaces", { name: localize(own.house.building.name, language) })
                    : t("import.newHouse")}
                </p>
                <button
                  type="button"
                  class="toggle"
                  onClick={() => {
                    takeOver(result);
                  }}
                >
                  {t("import.take")}
                </button>
              </section>
            </>
          )}
        </div>
      </Workspace>
    </>
  );
}

/** One drawing per floor: rooms, walls, doors and windows. The list above says the same in words. */
function Preview({
  house,
  language,
  heading,
}: {
  house: House;
  language: Language;
  heading: string;
}) {
  return (
    <section class="scan__plan" aria-labelledby="import-preview">
      <h2 id="import-preview">{heading}</h2>
      {house.building.floors.map((floor) => {
        const rooms = house.apartment.rooms.filter((r) => r.floorId === floor.id);
        const walls = (house.apartment.walls ?? []).filter((w) => w.floorId === floor.id);
        const openings = (house.apartment.openings ?? []).filter((o) => o.floorId === floor.id);
        const xs = rooms.flatMap((r) => roomOutline(r).map((p) => p.x));
        const ys = rooms.flatMap((r) => roomOutline(r).map((p) => p.y));
        if (xs.length === 0) return null;
        const width = Math.max(...xs) + 2 * MARGIN;
        const depth = Math.max(...ys) + 2 * MARGIN;
        return (
          <figure key={floor.id}>
            <figcaption>{localize(floor.name, language)}</figcaption>
            <svg
              viewBox={`${String(-MARGIN)} ${String(-MARGIN)} ${String(width)} ${String(depth)}`}
              aria-hidden="true"
              class="scan__svg"
            >
              {rooms.map((room) => (
                <polygon key={room.id} points={pts(roomOutline(room))} class="import__room" />
              ))}
              {walls.map((w) => (
                <line
                  key={w.id}
                  x1={w.start.x}
                  y1={w.start.y}
                  x2={w.end.x}
                  y2={w.end.y}
                  class="import__wall"
                />
              ))}
              {openings.map((o) => (
                <line
                  key={o.id}
                  x1={o.start.x}
                  y1={o.start.y}
                  x2={o.end.x}
                  y2={o.end.y}
                  class={o.kind === "window" ? "import__window" : "import__door"}
                />
              ))}
              {rooms.map((room) => (
                <text
                  key={`${room.id}-name`}
                  x={room.area.x + room.area.width / 2}
                  y={room.area.y + room.area.depth / 2}
                  class="import__label"
                >
                  {localize(room.name, language)}
                </text>
              ))}
            </svg>
          </figure>
        );
      })}
    </section>
  );
}
