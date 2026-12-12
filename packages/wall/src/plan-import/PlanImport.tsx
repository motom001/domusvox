import {
  detectPlanFile,
  localize,
  PLAN_FILE_LIMIT,
  PLAN_SOURCES,
  roomOutline,
  type DetectedPlan,
  type House,
  type PlanFormat,
  type PlanImportResult,
  type PlanSource,
} from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { setPageTitle } from "../homes/store.ts";
import {
  createTranslator,
  formatList,
  type Language,
  type MessageKey,
  type Translate,
} from "../i18n/index.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";

/** Why a file could not be read, per reader. */
const ERROR_KEY: Readonly<Record<string, MessageKey>> = {
  "not-json": "import.error.notJson",
  "no-building": "import.error.noBuilding",
  "no-floors": "import.error.noFloors",
  "no-rooms": "import.error.noRooms",
  "newer-version": "import.error.newer",
  "not-sh3d": "import.error.notSh3d",
  "too-old": "import.error.tooOld",
  broken: "import.error.broken",
  empty: "import.error.empty",
  "not-fml": "import.error.notFml",
  "fml-xml": "import.error.fmlXml",
  "not-ifc": "import.error.notIfc",
};

/** What a reader leaves out, by kind. */
const LEFT_OUT_KEY: Readonly<Record<string, MessageKey>> = {
  plot: "import.left.plot",
  roof: "import.left.roof",
  stairs: "import.left.stairs",
  furniture: "import.left.furniture",
  device: "import.left.device",
  opening: "import.left.opening",
  room: "import.left.room",
  walls: "import.left.walls",
  light: "import.left.light",
  curve: "import.left.curve",
  drawing: "import.left.drawing",
  background: "import.left.background",
  design: "import.left.design",
  wall: "import.left.wall",
};

/** What a reader answers; 3D Floorplan also says whether the file named its version. */
type ReadResult = PlanImportResult & { readonly unversioned?: boolean };

/** The readers DomusVox has, each loaded only when such a file is dropped. */
const READERS: Partial<
  Record<PlanFormat, (bytes: Uint8Array, name: string) => Promise<ReadResult>>
> = {
  floorplan3d: async (bytes) =>
    (await import("@domusvox/floorplan3d")).readFloorplan3d(new TextDecoder().decode(bytes)),
  sh3d: async (bytes, name) => (await import("@domusvox/sweethome3d")).readSweetHome3d(bytes, name),
  fml: async (bytes, name) =>
    (await import("@domusvox/floorplanner")).readFloorplanner(bytes, name),
  ifc: async (bytes, name) => (await import("@domusvox/ifc")).readIfc(bytes, name),
};

type Ok = Extract<ReadResult, { ok: true }>;

const MARGIN = 0.5;
const pts = (points: readonly { x: number; y: number }[]) =>
  points.map((p) => `${String(p.x)},${String(p.y)}`).join(" ");

const sourceKey = (id: PlanSource) => `import.source.${id}` as const;

/** Pages that read a format DomusVox already takes over elsewhere. */
type Elsewhere = "openplan3d" | "scan" | "picture";
const ELSEWHERE_PAGE: Record<Elsewhere | "smarthome", string> = {
  openplan3d: "./plan-editor.html",
  scan: "./scan-check.html",
  picture: "./plan-editor.html",
  smarthome: "./setup.html#address",
};

/**
 * What happens to a recognised file: read right here, read on another page,
 * or recognised but not read yet (#41 DXF and DWG).
 */
const WAY: Record<PlanFormat, "here" | Elsewhere | "planned"> = {
  floorplan3d: "here",
  openplan3d: "openplan3d",
  usdz: "scan",
  gltf: "scan",
  image: "picture",
  pdf: "picture",
  sh3d: "here",
  fml: "here",
  ifc: "here",
  dxf: "planned",
  dwg: "planned",
};

/** Formats of one program only: the program needs no second mention. */
const OWN_FORMAT = new Set<PlanFormat>(["sh3d", "fml", "floorplan3d", "openplan3d"]);

/** What became of the dropped file. */
type Outcome =
  | { readonly kind: "too-big" }
  | { readonly kind: "unknown" }
  | {
      readonly kind: "recognised";
      readonly detected: DetectedPlan;
      readonly result?: ReadResult;
    };

/**
 * Bring your plan from another planner (#742): the person says where they
 * started (optional) and drops the file or ZIP they exported there. DomusVox
 * recognises the format by its content and either reads it here (3D Floorplan,
 * #401), sends the person to the page that reads it, or says that it knows
 * the file but cannot read it yet. Every file is read in this browser and
 * checked first; nothing is kept until the person takes it over, and taking
 * it over is a new version of the open home.
 */
export function PlanImport({ initialLanguage }: { initialLanguage: Language }) {
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [source, setSource] = useState<PlanSource | undefined>();
  const [outcome, setOutcome] = useState<Outcome | undefined>();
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
    if (file.size > PLAN_FILE_LIMIT) {
      setOutcome({ kind: "too-big" });
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const detected = detectPlanFile(bytes, file.name);
    if (!detected) {
      setOutcome({ kind: "unknown" });
      return;
    }
    if (detected.source) setSource(detected.source);
    if (WAY[detected.format] !== "here") {
      setOutcome({ kind: "recognised", detected });
      return;
    }
    const reader = READERS[detected.format];
    setOutcome({
      kind: "recognised",
      detected,
      ...(reader ? { result: await reader(bytes, file.name) } : {}),
    });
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

  const chosen = PLAN_SOURCES.find((s) => s.id === source);
  const result = outcome?.kind === "recognised" ? outcome.result : undefined;

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="plan-edit" t={t}>
        <div class="scan bring">
          <header class="scan__header bring__header">
            <h1>{t("import.title")}</h1>
          </header>
          <UpdateNotice t={t} />
          <p class="bring__intro">{t("import.intro")}</p>

          <section class="bring__where" aria-labelledby="import-where">
            <h2 id="import-where">{t("import.where")}</h2>
            <p class="form-hint">{t("import.whereHint")}</p>
            <ul class="bring__sources">
              {PLAN_SOURCES.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    class="bring__source"
                    aria-pressed={s.id === source}
                    onClick={() => {
                      setSource(s.id);
                    }}
                  >
                    {t(sourceKey(s.id))}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section class="bring__file">
            {chosen && (
              <div class="bring__how" aria-live="polite">
                <h3>{t(sourceKey(chosen.id))}</h3>
                <p>{t(`import.how.${chosen.id}` as const)}</p>
                {chosen.paidExport && <p class="note">{t("import.paid")}</p>}
                {chosen.id === "smarthome" && (
                  <p>
                    <a class="primary bring__go" href={ELSEWHERE_PAGE.smarthome}>
                      {t("import.go.smarthome")}
                    </a>
                  </p>
                )}
              </div>
            )}
            <p class="scan__privacy">{t("scan.privacy")}</p>

            <label class="scan__file">
              <span>{t("import.choose")}</span>
              <input
                type="file"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void read(file);
                }}
              />
            </label>

            <div role="status" class="scan__status">
              {outcome?.kind === "too-big" && <p class="scan__error">{t("import.tooBig")}</p>}
              {outcome?.kind === "unknown" && <p class="scan__error">{t("import.unknown")}</p>}
              {outcome?.kind === "recognised" && (
                <Recognised
                  t={t}
                  file={fileName}
                  detected={outcome.detected}
                  result={outcome.result}
                />
              )}
              {done && (
                <p>
                  {t("import.done")} <a href="./plan-editor.html">{t("import.toPlan")}</a>
                </p>
              )}
            </div>
          </section>

          {result?.ok && !done && (
            <div class="bring__result">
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
                      {result.leftOut.flatMap((item) => {
                        const key = LEFT_OUT_KEY[item.kind];
                        return key
                          ? [
                              <li key={item.kind}>
                                {t(key, {
                                  count: item.count,
                                  names: formatList(language, [...item.names]),
                                })}
                              </li>,
                            ]
                          : [];
                      })}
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
            </div>
          )}
        </div>
      </Workspace>
    </>
  );
}

/** What the file is, and where it goes from here. */
function Recognised({
  t,
  file,
  detected,
  result,
}: {
  t: Translate;
  file: string;
  detected: DetectedPlan;
  result: ReadResult | undefined;
}) {
  const format = t(`import.format.${detected.format}` as const);
  const way = WAY[detected.format];
  return (
    <>
      <p>
        {detected.source && !OWN_FORMAT.has(detected.format)
          ? t("import.recognisedFrom", {
              file,
              format,
              source: t(sourceKey(detected.source)),
            })
          : t("import.recognised", { file, format })}
      </p>
      {way === "planned" && <p class="note">{t("import.planned")}</p>}
      {way !== "here" && way !== "planned" && (
        <p>
          {t(`import.elsewhere.${way}` as const)}{" "}
          <a class="primary bring__go" href={ELSEWHERE_PAGE[way]}>
            {t(`import.go.${way}` as const)}
          </a>
        </p>
      )}
      {result && !result.ok && (
        <p class="scan__error">{t(ERROR_KEY[result.error] ?? "import.error.broken")}</p>
      )}
      {result?.ok && (
        <p>
          {t("import.found", {
            file,
            floors: result.floors.length,
            rooms: result.floors.reduce((n, f) => n + f.rooms, 0),
            devices: result.house.household.devices.length,
          })}
        </p>
      )}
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
