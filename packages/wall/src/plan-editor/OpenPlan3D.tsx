import { editorTopics, type CoverageLevel } from "@domusvox/core";
import { shownHere } from "../topics.ts";
import { isDark } from "../settings.ts";
import {
  acceptFinding,
  addSmokeAlarm,
  checkPlausibility,
  checkResult,
  equipHouse,
  escapeRoutes,
  REACH_KINDS,
  reachSources,
  smokeAlarmRooms,
  unguardedLegs,
  PASSAGE_MIN,
  WORKPLACE,
  reopenFinding,
  type AcceptedFinding,
  type PlanCheck,
  type Room,
  localize,
  openRing,
  roomOutline,
  withRoutes,
  withRisers,
  type Finding,
  type House,
  type LocalizedName,
  type Point,
  isPlotFloor,
} from "@domusvox/core";
import {
  applyOpenPlan,
  houseToOpenPlan,
  parcelOutline,
  parcelRings,
  OPENPLAN3D_APP,
  openPlanFileName,
  openPlanLink,
  OpenPlanLinkError,
  readOpenPlan,
  readOpenPlanFile,
  reverseTurn,
  sortedJson,
  straighteningTurn,
  turnPlan,
  turnPoints,
  type PlanTurn,
  trimChar,
  withEditorExtras,
  withPlot,
  withPlotLevel,
  editorRoof,
  roofFromProject,
  stairsFromProject,
  withStairs,
  routesFromProject,
  withProjectRoutes,
  withProjectRisers,
  risersFromProject,
  type EditorExtras,
  type PlotPhoto,
  editorFurnitureIds,
  asJson,
  onlyEmbeddedPictures,
  withHouseNames,
  type EditorRoom,
  type OpenPlan,
} from "@domusvox/openplan3d";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { wallsFromRooms } from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { editorConnections } from "./connection-labels.ts";
import { currentHome } from "../homes/store.ts";
import { FirstSteps } from "./FirstSteps.tsx";
import { currentStep, firstStepsOpen, keepFirstSteps } from "./first-steps.ts";
import { checkPlace, levelLabel, PlanCheckPanel } from "./PlanCheck.tsx";
import { floorsTopDown } from "../components/subviews.ts";
import { useLaserlogLink } from "./Laserlog.tsx";
import { roomNames } from "../room-words.ts";
import { planEquipment, shownPart } from "./plan-links.ts";
import { embeddedPicture } from "./embedded-picture.ts";
import { editorCatalog, packageColourKey, type EditorCatalogEntry } from "./editor-catalog.ts";
import { listInstalled } from "../packages/store.ts";
import { openPlanDoc } from "../shared-docs.ts";
import { sha256 } from "../packages/archive.ts";
import { keptNotes, movedNotes, withNotes } from "./kept-notes.ts";
import { fromEditor, toEditor } from "./editor-names.ts";
import {
  bandOfChoice,
  coverageOverlay,
  isRadioChoice,
  overlayWords,
  type RadioChoice,
} from "./coverage-overlay.ts";
import {
  REACH_COLOUR,
  REACH_FAR,
  REACH_LEGEND,
  reachOverlay,
  type ReachChoice,
} from "./reach-overlay.ts";

const ADDRESS_KEY = "domusvox.openplan3d.origin";
/** openPlan3D's own project, kept so furniture and materials are there again next time (#195). */
const PROJECT_KEY = "domusvox.openplan3d.project";
/** Where the container serves openPlan3D (bin/domusvox.js --openplan3d). */
const EMBED_PATH = "/plan/editor?embed=1";
/** How long the plan waits for the aerial photo before it opens without it. */
const PICTURE_WAIT_MS = 5000;
/**
 * The id openPlan3D keeps the open home under (#214). Always the same for a
 * home, so its version history (the clock) holds the earlier states even after
 * leaving and coming back. The example house, which belongs to no home, has its own.
 */
export function embedProjectId(homeId = currentHome()?.id): string {
  return homeId ? `domusvox-${homeId}`.slice(0, 64) : "domusvox-house";
}

/** The plan without the names of rooms and pieces: what openPlan3D draws (#195). */
export function planShape(plan: OpenPlan): object {
  // Left undefined, the names drop out of the JSON the fingerprint is taken of.
  return {
    ...plan,
    ...(plan.sections
      ? { sections: plan.sections.map((r) => ({ ...r, label: "", displayName: undefined })) }
      : {}),
    ...(plan.objects ? { objects: plan.objects.map((o) => ({ ...o, name: undefined })) } : {}),
  };
}

/**
 * What a save from openPlan3D took out of the house (#195): each room that is gone,
 * with its devices and the room they are in now, in words.
 */
export function goneRooms(before: House, after: House, t: Translate, language: string): string {
  const now = new Set(after.apartment.rooms.map((r) => r.id));
  // A room found again under another id, with the same name on the same floor, is not gone.
  const named = new Set(
    after.apartment.rooms.map((r) => `${r.floorId}|${localize(r.name, language)}`),
  );
  const roomName = (h: House, id: string) => {
    const room = h.apartment.rooms.find((r) => r.id === id);
    return room ? localize(room.name, language) : "";
  };
  return before.apartment.rooms
    .filter((r) => !now.has(r.id) && !named.has(`${r.floorId}|${localize(r.name, language)}`))
    .map((r) => {
      const devices = before.household.devices.filter((d) => d.roomId === r.id);
      const moved = after.household.devices.filter((d) => devices.some((o) => o.id === d.id));
      const to = [...new Set(moved.map((d) => roomName(after, d.roomId)))].join(", ");
      const room = localize(r.name, language);
      return devices.length > 0
        ? t("edit.openPlanRoomGone", {
            room,
            devices: devices.map((d) => localize(d.name, language)).join(", "),
            to,
          })
        : t("edit.openPlanRoomGoneEmpty", { room });
    })
    .join(" ");
}

/** A short fingerprint of the plan DomusVox would hand over: has the house changed since? */
function fingerprint(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = (hash * 33) ^ text.charCodeAt(i);
  return `${String(text.length)}:${(hash >>> 0).toString(36)}`;
}

interface KeptProject {
  /** Fingerprint of the plan DomusVox hands over (before it is laid straight). */
  readonly plan: string;
  /**
   * The same without the names of rooms and pieces (#195): while only names changed in
   * DomusVox, openPlan3D's project is opened again with the new names put in.
   */
  readonly shape?: string;
  /** openPlan3D's rooms and a point inside each, from its last save: they find the names. */
  readonly rooms?: readonly EditorRoom[];
  readonly project: unknown;
  /** How the plan was laid straight for openPlan3D; its project is in that frame. */
  readonly turn?: PlanTurn | undefined;
}

function loadKept(): KeptProject | undefined {
  const home = currentHome()?.id;
  try {
    const kept = home ? openPlanDoc(home).load() : null;
    if (kept !== null && typeof kept === "object") return kept as KeptProject;
    // Kept before there were several homes: then under one key for all.
    const text = localStorage.getItem(PROJECT_KEY);
    return text ? (JSON.parse(text) as KeptProject) : undefined;
  } catch {
    return undefined;
  }
}

/** Kept on the DomusVox server too (#685), so every device opens the same project. */
function keep(kept: KeptProject): void {
  const home = currentHome()?.id;
  try {
    if (home) openPlanDoc(home).saveQuietly(kept);
    else localStorage.setItem(PROJECT_KEY, JSON.stringify(kept));
  } catch {
    // Storage full or blocked: next time openPlan3D starts from the plan alone.
  }
}

/**
 * What openPlan3D sends (embed mode v1, motom001/openPlan3D#311): `ready`, `loaded` (with the
 * project it made of a `plan`), `changed` and `done` (the project, numbered by `revision`), `error`
 * (a `load` it refused, by `code`), and the fork's `control` and `open` (on the wire with the
 * fork's prefix, `x-domusvox-…`, read back by `fromEditor`).
 */
interface EditorMessage {
  type: "openplan3d";
  version: number;
  kind: "ready" | "loaded" | "changed" | "done" | "error" | "control" | "open";
  project?: unknown;
  /** Counts the saves since the last `load`, from 1: a lower one than before arrived late. */
  revision?: unknown;
  /** With `error`: why the `load` was refused, such as `invalid-project`. */
  code?: unknown;
  /** With `control` (#609): which bar choice, and what was chosen; with `open`, the link tapped. */
  id?: unknown;
  value?: unknown;
  /** Room outlines and furniture sizes openPlan3D tells beside its project. */
  rooms?: EditorExtras["rooms"];
  furniture?: EditorExtras["furniture"];
}

function editorMessage(data: unknown): EditorMessage | undefined {
  const m = fromEditor(data) as Partial<EditorMessage> | null;
  return m?.type === "openplan3d" && m.version === 1 ? (m as EditorMessage) : undefined;
}

/**
 * openPlan3D's project without the parcel lines an earlier visit drew into it
 * as dimension lines (ids "outline-…"): they are marks now, which cannot be
 * dragged away while a wall is drawn along them.
 */
export function withoutOldOutlines(project: unknown): unknown {
  if (!project || typeof project !== "object") return project;
  const p = project as { floors?: unknown };
  if (!Array.isArray(p.floors)) return project;
  const keep = (list: unknown) =>
    Array.isArray(list)
      ? list.filter(
          (a: unknown) =>
            !(
              typeof (a as { id?: unknown }).id === "string" &&
              (a as { id: string }).id.startsWith("outline-")
            ),
        )
      : list;
  return {
    ...p,
    floors: p.floors.map((f: unknown) =>
      f && typeof f === "object"
        ? {
            ...f,
            annotations: keep((f as { annotations?: unknown }).annotations),
            textAnnotations: keep((f as { textAnnotations?: unknown }).textAnnotations),
          }
        : f,
    ),
  };
}

/**
 * openPlan3D's project opened on the floor of this level (#298): the home's own
 * floor, not the ground floor where only a shed may stand. Unchanged when no
 * floor has that level.
 */
export function onFloor(project: unknown, level: number): unknown {
  if (!project || typeof project !== "object") return project;
  const p = project as { floors?: unknown };
  if (!Array.isArray(p.floors)) return project;
  const floor = (p.floors as { id?: unknown; level?: unknown }[]).find((f) => f.level === level);
  return typeof floor?.id === "string" ? { ...p, activeFloorId: floor.id } : project;
}

/** A line DomusVox draws over openPlan3D's plan (message `marks`), in metres, laid straight. */
interface PlanMark {
  readonly id: string;
  readonly level: number;
  readonly points: [number, number][];
  readonly closed: boolean;
  readonly tone: "frame" | "problem" | "escape" | "hint";
  readonly label?: string;
  /** For hints: red for a probable mistake, amber for something unusual. */
  readonly severity?: "error" | "unusual";
}

/** The mark of a room that sticks out of the house. */
const roomMark = (roomId: string) => `room-${roomId}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);

/**
 * What DomusVox shows over the plan: the outline of the house on every floor
 * (dashed, walls snap to it), the parcels on the ground floor, and every room
 * that sticks out of the house in red.
 */
export function planMarks(
  house: House,
  findings: readonly Finding[],
  turn: PlanTurn | undefined,
  t: Translate,
  language: Language,
): PlanMark[] {
  const marks: PlanMark[] = [];
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const outline = house.building.site?.outline;
  if (outline && outline.length >= 3) {
    const points = turnPoints(
      openRing(outline).map((p) => [p.x, p.y] as const),
      turn,
    );
    // Every floor of the building, not only the home's own: a floor moved by mistake finds its
    // place again, and the editor offers to align it with the outline (fork #274).
    for (const floor of house.building.floors) {
      marks.push({
        id: `house-${String(floor.level)}`,
        level: floor.level,
        points,
        closed: true,
        tone: "frame",
        label: t("edit.openPlanHouseOutline"),
      });
    }
  }
  const parcels = parcelRings(house);
  // A single parcel is the plot's boundary in openPlan3D itself (`site`, fork #203).
  if (parcels.length > 1)
    parcels.forEach((ring, i) => {
      marks.push({
        id: `parcel-${String(i + 1)}`,
        level: 0,
        points: turnPoints(ring, turn),
        closed: true,
        tone: "frame",
        label: t("edit.openPlanParcel"),
      });
    });
  const name = roomNames(house, language, t);
  for (const f of findings) {
    if (f.code !== "room-outside" || !f.roomId) continue;
    const room = house.apartment.rooms.find((r) => r.id === f.roomId);
    if (!room) continue;
    marks.push({
      id: roomMark(room.id),
      level: level.get(room.floorId) ?? 0,
      points: turnPoints(
        openRing(roomOutline(room)).map((p) => [p.x, p.y] as const),
        turn,
      ),
      closed: true,
      tone: "problem",
      label: t("edit.openPlanMarkOutside", {
        room: name(room.id),
        rooms: f.rooms.toLocaleString(language, { maximumFractionDigits: 1 }),
      }),
    });
  }
  return marks;
}

/** The middle of the box around some points. */
function middle(points: readonly Point[]): readonly [number, number] {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/** One short line why, for the plan's own rules; other findings say their level. */
const HINT_TEXT: Readonly<Record<string, MessageKey>> = {
  "opening-at-wall-joint": "hint.opening-at-wall-joint",
  "room-unreachable": "hint.room-unreachable",
  "hallway-narrow": "hint.hallway-narrow",
  "hallway-passage": "hint.hallway-passage",
  "room-unsupported": "hint.room-unsupported",
  "smoke-alarm-missing": "hint.smoke-alarm-missing",
  "rescue-window-missing": "hint.rescue-window-missing",
  "drain-fall-low": "hint.drain-fall-low",
  "drain-long": "hint.drain-long",
  "drain-drop-high": "hint.drain-drop-high",
  "plot-area-unreachable": "hint.plot-area-unreachable",
  "plot-piece-unreachable": "hint.plot-piece-unreachable",
  "route-off-wall": "hint.route-off-wall",
  "route-over-opening": "hint.route-over-opening",
  "route-no-ceiling": "hint.route-no-ceiling",
  "route-no-floor": "hint.route-no-floor",
  "piece-height-unusual": "hint.piece-height-unusual",
  "piece-floating": "hint.piece-floating",
  "piece-door-blocked": "hint.piece-door-blocked",
  "kitchen-front-narrow": "hint.kitchen-front-narrow",
  "piece-before-window": "hint.piece-before-window",
  "toilet-frame-before-window": "hint.toilet-frame-before-window",
  "door-wide-single": "hint.door-wide-single",
  "stair-landing-too-small": "hint.stair-landing-too-small",
};

/**
 * Calm hints while drawing (openPlan3D #201): every finding of the plan check
 * still open gets a small dot at its spot with one short line why. Rooms that
 * stick out have their red band already; checks of a profile only show in the
 * check itself.
 */
export function hintMarks(house: House, turn: PlanTurn | undefined, t: Translate): PlanMark[] {
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  return checkResult(house).open.flatMap((check): PlanMark[] => {
    if (check.code === "room-outside" || check.level === "profile") return [];
    const points = checkPlace(house, check);
    if (!points || points.length === 0) return [];
    return [
      {
        id: `hint-${check.at}-${check.code}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64),
        level: level.get(check.floorId) ?? 0,
        // One point, the middle of the spot: an editor without hints drops it instead of
        // drawing a line that walls snap to.
        points: turnPoints([middle(points)], turn),
        closed: false,
        tone: "hint",
        severity: check.level === "error" ? "error" : "unusual",
        label: t(HINT_TEXT[check.code] ?? (`check.level.${check.level}` as MessageKey)),
      },
    ];
  });
}

/**
 * The layer "Escape routes" (#759): from every room people sleep in (at a
 * workplace from every lounge room) over doors and hallways to the way out,
 * green and dashed with an arrow as on an escape plan, and in red where
 * furniture leaves less than 0.80 m.
 */
export function escapeMarks(
  house: House,
  turn: PlanTurn | undefined,
  workplace: boolean,
  t: Translate,
  language: Language,
): PlanMark[] {
  const level = new Map(house.building.floors.map((f) => [f.id, f.level]));
  const metres = (n: number) =>
    n.toLocaleString(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const marks: PlanMark[] = [];
  const narrowSeen = new Set<string>();
  const unguardedSeen = new Set<string>();
  const guarded = smokeAlarmRooms(house);
  for (const route of escapeRoutes(house, { workplace })) {
    const floor = level.get(route.floorId) ?? 0;
    // Stretches through rooms without a smoke alarm (#770), in red with one line why.
    for (const leg of unguardedLegs(house, route, guarded)) {
      const first = !unguardedSeen.has(leg.roomId);
      unguardedSeen.add(leg.roomId);
      marks.push({
        id: `escape-alarm-${route.id}-${String(marks.length)}`
          .replace(/[^A-Za-z0-9_-]/g, "_")
          .slice(0, 64),
        level: floor,
        points: turnPoints(
          [
            [leg.from.x, leg.from.y],
            [leg.to.x, leg.to.y],
          ],
          turn,
        ),
        closed: false,
        tone: "problem",
        ...(first ? { label: t("edit.openPlanEscapeNoAlarm") } : {}),
      });
    }
    marks.push({
      id: `escape-${route.id}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64),
      level: floor,
      points: turnPoints(
        route.points.map((p) => [p.x, p.y] as const),
        turn,
      ),
      closed: false,
      tone: "escape",
    });
    const narrow = route.narrow;
    if (narrow && narrow.width < (workplace ? WORKPLACE.hallway : PASSAGE_MIN) - 1e-6) {
      if (narrowSeen.has(narrow.roomId)) continue;
      narrowSeen.add(narrow.roomId);
      marks.push({
        id: `escape-narrow-${narrow.roomId}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64),
        level: floor,
        points: turnPoints(
          narrow.across.map((p) => [p.x, p.y] as const),
          turn,
        ),
        closed: false,
        tone: "problem",
        label: t("edit.openPlanEscapeNarrow", { value: metres(narrow.width) }),
      });
    }
  }
  return marks;
}

/** The house with these rooms marked as built out on purpose (an oriel, say). */
function withOverhangs(house: House, roomIds: ReadonlySet<string>): House {
  if (roomIds.size === 0 && !house.apartment.rooms.some((r) => r.overhang)) return house;
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: house.apartment.rooms.map((r) => {
        if (roomIds.has(r.id)) return r.overhang ? r : { ...r, overhang: true };
        if (!r.overhang) return r;
        const rest: { -readonly [K in keyof Room]?: Room[K] } = { ...r };
        delete rest.overhang;
        return rest as Room;
      }),
    },
  };
}

/** The house with the findings accepted as meant (#752), kept through every save from openPlan3D. */
function withAccepted(house: House, accepted: readonly AcceptedFinding[]): House {
  if (accepted.length > 0) return { ...house, acceptedFindings: accepted };
  if (!house.acceptedFindings) return house;
  const rest: { -readonly [K in keyof House]?: House[K] } = { ...house };
  delete rest.acceptedFindings;
  return rest as House;
}

/**
 * What the 3D view of the hallway tablet hands openPlan3D (#298): the same plan
 * the editor gets, so both look alike, with openPlan3D's own project (furniture,
 * materials) while the house is as it was then. Also how it was laid straight.
 */
export function viewLoad(
  house: House,
  language: Language,
  /** The floor to show (its level), as chosen in the views tree; else the one the plan opens on. */
  level?: number | null,
): { readonly load: Record<string, unknown>; readonly turn: PlanTurn | undefined } {
  const unturned = houseToOpenPlan(house, { language, plot: true });
  const story = level ?? unturned.story ?? 0;
  const handedOver = fingerprint(
    sortedJson({ plan: { ...unturned, story: 0 }, parcels: parcelRings(house) }),
  );
  const kept = loadKept();
  const resume = kept?.plan === handedOver ? kept : undefined;
  const turn = resume ? resume.turn : straighteningTurn(unturned);
  return {
    turn,
    load: asJson({
      type: "openplan3d",
      version: 1,
      kind: "load",
      ...(resume
        ? {
            // The plot as the editor shows it, with the parcels' outline as its boundary.
            project: onlyEmbeddedPictures(
              onFloor(
                withPlotLevel(
                  withPlot(withoutOldOutlines(resume.project), house, turnPlan(unturned, turn), {
                    boundary: plotBoundary(house, turn),
                    language,
                  }),
                  house,
                  turn,
                  { language },
                ),
                story,
              ),
            ),
          }
        : {
            plan: { ...turnPlan(unturned, turn), story },
            north: turn ? Math.round((turn.angle * 180) / Math.PI) : 0,
          }),
      // Its own id: looking must not fill the editor's version history.
      id: `${embedProjectId()}-view`.slice(0, 64),
      name: localize(house.building.name, language),
      settings: editorSettings(language),
      look: hostLook(),
      ...editorVoice(language),
      done: false,
    }),
  };
}

/**
 * One boundary for the plot, laid straight: the parcels' outline together (a house and
 * its garden are often two parcels). Undefined without parcels.
 */
function plotBoundary(house: House, turn: PlanTurn | undefined) {
  const outline = parcelOutline(parcelRings(house));
  return outline ? turnPoints(outline, turn) : undefined;
}

/** The lines in the ground of the plot round the house (#793), which the editor does not hand back. */
function plotRoutes(house: House) {
  const plots = new Set(house.building.floors.filter(isPlotFloor).map((f) => f.id));
  return (house.routes ?? []).filter((r) => plots.has(r.floorId));
}

/**
 * Language, theme and how walls are measured, as openPlan3D's embed mode v1 takes them
 * (`settings` in `load`): walls, doors and windows face to face, as with a tape measure inside.
 */
function editorSettings(language: string): {
  language: string;
  theme: "dark" | "light";
  wallMeasure: "edge";
} {
  return { language, theme: isDark() ? "dark" : "light", wallMeasure: "edge" };
}

/**
 * DomusVox's voice in the editor (openPlan3D #225): German says "du", and the editor's words
 * follow the glossary (Einrichtung, not Objekte). Without the Look/Edit switch (openPlan3D #224),
 * the 3D view only looks, so its hint points to the floor plan.
 */
function editorVoice(language: string): { address: "informal"; words?: Record<string, string> } {
  // Above the links from a drawn piece to its page (openPlan3D `links`).
  if (language !== "de") return { address: "informal", words: { "hostLinks.title": "Equipment" } };
  return {
    address: "informal",
    words: {
      "hostLinks.title": "Ausstattung",
      "buildTools.objects": "Einrichtung",
      "elements.groupObjects": "Einrichtung",
      "propertiesDock.select3d":
        "Wähl im Grundriss (2D) eine Wand, eine Tür, ein Fenster, einen Raum oder ein Möbelstück, um die Eigenschaften hier zu sehen und zu ändern.",
    },
  };
}

/** DomusVox's colours as openPlan3D takes them (`look`, openPlan3D #207): read from the page. */
function hostLook(): Record<string, string> | undefined {
  if (typeof document === "undefined") return undefined;
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    accent: read("--accent"),
    accentSoft: read("--accent-soft"),
    ink: read("--text"),
    muted: read("--muted"),
    line: read("--line"),
    surface: read("--surface"),
  };
}

/** Is openPlan3D shipped next to this page? Only then can it open inside DomusVox. */
export function useEmbedAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(new URL(EMBED_PATH, window.location.origin), { method: "HEAD" }).then(
      (answer) => {
        // openPlan3D's own pages say so; a page that only falls back to index.html does not.
        if (live) setAvailable(answer.ok && answer.headers.get("x-sveltekit-page") === "true");
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return available;
}

/**
 * Lays a layer over the work area only: below the header, right of the views,
 * following the divider. The page behind it does not scroll while it is there.
 */
function useOverWorkArea(root: { current: HTMLElement | null }): { top: number; left: number } {
  const [place, setPlace] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  useLayoutEffect(() => {
    const main = root.current?.closest(".workspace__main");
    if (!main) return;
    window.scrollTo(0, 0);
    document.documentElement.classList.add("openplan-open");
    const measure = () => {
      const area = main.getBoundingClientRect();
      const header = document.querySelector(".appbar")?.getBoundingClientRect();
      setPlace({ top: Math.max(0, header?.bottom ?? area.top), left: Math.max(0, area.left) });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(main);
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", measure);
      document.documentElement.classList.remove("openplan-open");
    };
  }, []);
  return place;
}

/**
 * Nothing drawn yet: no rooms, and no walls but the locked outer walls the setup draws
 * along the measured outline.
 */
/** A plan from a template: it brings sockets, which a plan drawn by hand starts without. */
export function fromTemplate(house: House): boolean {
  return (house.apartment.furniture ?? []).some((f) => f.element === "electrical:socket");
}

export function nothingDrawn(house: House): boolean {
  return (
    house.apartment.rooms.length === 0 &&
    (house.apartment.walls ?? []).every((wall) => wall.locked === true)
  );
}

/**
 * "How do you want to start?" (#356): an empty house first asks for the way in. Every
 * way ends in the same floor plan; drawing opens the editor right here.
 */
function StartChoice({
  house,
  language,
  t,
  onDraw,
  onTemplate,
}: {
  house: House;
  language: Language;
  t: Translate;
  onDraw: () => void;
  onTemplate: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  const place = useOverWorkArea(root);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const ground = house.building.floors.find((f) => f.level === 0) ?? floorsTopDown(house).at(-1);
  const laser = useLaserlogLink(house, ground?.id, language);
  const outlined = (house.apartment.walls ?? []).length > 0;
  return (
    <section
      ref={root}
      class="openplan openplan--start"
      aria-labelledby="openplan-start"
      style={{ top: `${String(place.top)}px`, left: `${String(place.left)}px` }}
    >
      <div class="start">
        <h2 id="openplan-start" ref={heading} tabIndex={-1}>
          {t("edit.start.title")}
        </h2>
        <p class="start__note">{t("edit.start.note")}</p>
        <ul class="start__ways">
          <li>
            <button type="button" class="start__way start__way--main" onClick={onDraw}>
              <span class="start__name">{t("edit.start.draw")}</span>
              <span class="start__hint">{t("edit.start.drawHint")}</span>
            </button>
          </li>
          {/* With an outline, openPlan3D offers what fits into it, or says that nothing does (#856). */}
          <li>
            <button type="button" class="start__way" onClick={onTemplate}>
              <span class="start__name">{t("edit.start.template")}</span>
              <span class="start__hint">
                {t(outlined ? "edit.start.templateOutlineHint" : "edit.start.templateHint")}
              </span>
            </button>
          </li>
          {laser.link && (
            <li>
              <a class="start__way" href={laser.link} target="_blank" rel="noopener noreferrer">
                <span class="start__name">{t("edit.start.laser")}</span>
                <span class="start__hint">{t("edit.start.laserHint")}</span>
              </a>
            </li>
          )}
          <li>
            <a class="start__way" href="./scan-check.html">
              <span class="start__name">{t("edit.start.scan")}</span>
              <span class="start__hint">{t("edit.start.scanHint")}</span>
            </a>
          </li>
          <li>
            <a class="start__way" href="./plan-import.html">
              <span class="start__name">{t("edit.start.import")}</span>
              <span class="start__hint">{t("edit.start.importHint")}</span>
            </a>
          </li>
        </ul>
      </div>
    </section>
  );
}

/**
 * openPlan3D inside DomusVox, in the work area: the header and the views stay,
 * so it is plainly still DomusVox. The plan goes over as a message, laid
 * straight along the axes (a house drawn after the map stands at the angle of
 * its street), and every save there comes back at once, turned again. Nothing
 * is downloaded or uploaded, and nothing leaves this server.
 */
function EmbeddedOpenPlan({
  house,
  language,
  t,
  newName,
  onLoad,
  onReload,
  templates = false,
}: {
  house: House;
  language: Language;
  t: Translate;
  newName: (n: number) => LocalizedName;
  onLoad: (house: House, said: string) => void;
  /** Hand the house over to openPlan3D again, after DomusVox changed its walls. */
  onReload: () => void;
  /** Offer openPlan3D's floor plan templates once the plan is in (#356). */
  templates?: boolean;
}) {
  const root = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // The house as it was handed over; every plan coming back replaces its floor plan.
  const start = useRef(house);
  // openPlan3D once it said it is ready, and how the plan was laid straight for it.
  const editor = useRef<Window | undefined>(undefined);
  const turnRef = useRef<PlanTurn | undefined>(undefined);
  // Rooms the person said really stick out (an oriel): kept through every save from openPlan3D.
  const overhangs = useRef(
    new Set(house.apartment.rooms.filter((r) => r.overhang).map((r) => r.id)),
  );
  const findings = checkPlausibility(house);
  // Findings accepted as meant (#752): kept through every save from openPlan3D like the overhangs.
  const accepted = useRef(house.acceptedFindings ?? []);
  const [checking, setChecking] = useState(false);
  const [steps, setSteps] = useState(firstStepsOpen);
  // The layer "Escape routes" (#759), off until switched on; and the workplace profile it follows.
  const [escapes, setEscapes] = useState(false);
  // The layer "Reach" (#769, #770, #771): how far to walk to the nearest extinguisher and others.
  const [reach, setReach] = useState<ReachChoice>("off");
  const [workplace, setWorkplace] = useState(false);
  // The house as it is now and openPlan3D's project as last seen: they name the drawn pieces.
  const latest = useRef(house);
  latest.current = house;
  const project = useRef<unknown>(undefined);
  // The piece to show once the plan is in (`?show=`, from the page of the fuse box and others).
  const toShow = useRef(shownPart());
  /** What DomusVox keeps about drawn pieces, as buttons in openPlan3D's properties. */
  const sendLinks = () => {
    if (!editor.current) return;
    const ids = editorFurnitureIds(latest.current, project.current);
    const links = planEquipment(latest.current, language, t).flatMap((e) => {
      const element = ids.get(e.partId);
      return element ? [{ element, id: e.key, label: e.label }] : [];
    });
    editor.current.postMessage(
      toEditor({ type: "openplan3d", version: 1, kind: "links", links }),
      window.location.origin,
    );
  };
  /** Switches openPlan3D to the piece asked for, selects it and centres on it; once. */
  const sendShow = (target: Window) => {
    const part = toShow.current;
    if (!part) return;
    toShow.current = undefined;
    const url = new URL(window.location.href);
    url.searchParams.delete("show");
    window.history.replaceState(null, "", url);
    const id = editorFurnitureIds(latest.current, project.current).get(part) ?? part;
    target.postMessage(
      toEditor({ type: "openplan3d", version: 1, kind: "show", id }),
      window.location.origin,
    );
  };
  useEffect(sendLinks, [house]);
  const sendMarks = (focus?: string, extra?: PlanMark) => {
    editor.current?.postMessage(
      toEditor({
        type: "openplan3d",
        version: 1,
        kind: "marks",
        marks: [
          ...planMarks(house, findings, turnRef.current, t, language),
          ...hintMarks(house, turnRef.current, t),
          ...(escapes ? escapeMarks(house, turnRef.current, workplace, t, language) : []),
          ...(extra ? [extra] : []),
        ],
        ...(focus ? { focus } : {}),
      }),
      window.location.origin,
    );
  };
  // The marks follow the house: every save from openPlan3D checks it again.
  useEffect(() => {
    sendMarks();
  }, [house, escapes, workplace]);
  // The radio choice of the Network topic (#609): the coverage follows the house as it is drawn.
  const [radio, setRadio] = useState<RadioChoice>("off");
  const coverageSent = useRef(false);
  // Each room's level when the choice was made, to show what a placed access point changes.
  const coverageBefore = useRef<
    { radio: RadioChoice; levels: ReadonlyMap<string, CoverageLevel> } | undefined
  >(undefined);
  useEffect(() => {
    const band = bandOfChoice(radio);
    if (!editor.current || (!band && reach === "off" && !coverageSent.current)) return;
    // One overlay at a time: the reach of help, once chosen, before the radio coverage.
    if (reach !== "off") {
      coverageSent.current = true;
      editor.current.postMessage(
        toEditor(
          reachOverlay(house, reach, turnRef.current, {
            room: (seconds) =>
              seconds === undefined
                ? t("edit.openPlanReachNone")
                : t("edit.openPlanReachSeconds", { seconds: String(Math.round(seconds)) }),
          }),
        ),
        window.location.origin,
      );
      return;
    }
    coverageSent.current = band !== undefined;
    if (!band) {
      coverageBefore.current = undefined;
      editor.current.postMessage(
        toEditor({ type: "openplan3d", version: 1, kind: "overlay" }),
        window.location.origin,
      );
      return;
    }
    const before =
      coverageBefore.current?.radio === radio ? coverageBefore.current.levels : undefined;
    const { overlay, levels } = coverageOverlay(
      house,
      band,
      turnRef.current,
      overlayWords(t, language, band),
      before,
    );
    // The first picture for a choice is the "before"; one without any sender is no before.
    if (!before && levels.size > 0) coverageBefore.current = { radio, levels };
    editor.current.postMessage(toEditor(overlay), window.location.origin);
  }, [house, radio, reach]);
  const place = useOverWorkArea(root);
  // Rooms the last saves took out, named with their devices (#195).
  const [gone, setGone] = useState("");
  // The house before the first of those saves: Undo in the plan brings the rooms back,
  // and the note goes once no room is missing against it any more.
  const goneSince = useRef<House | null>(null);

  useEffect(() => {
    const unturned = houseToOpenPlan(start.current, { language, plot: true });
    // What goes over: the plan with the plot's buildings, and the parcels around it.
    // The drawn lines too (#555): lines changed elsewhere make the kept project stale.
    const handover = (
      h: House,
      plan = houseToOpenPlan(h, { language, plot: true }),
      shape: (p: OpenPlan) => object = (p) => p,
    ) =>
      fingerprint(
        sortedJson({
          plan: { ...shape(plan), story: 0 },
          parcels: parcelRings(h),
          ...(h.routes?.length ? { routes: h.routes } : {}),
        }),
      );
    const handedOver = handover(start.current, unturned);
    const shapeNow = handover(start.current, unturned, planShape);
    const kept = loadKept();
    // openPlan3D's own project while the house is drawn as it was then: furniture and
    // materials stay (#195). Names changed in DomusVox since are put into it.
    const resume =
      kept && (kept.plan === handedOver || (kept.shape !== undefined && kept.shape === shapeNow))
        ? {
            ...kept,
            project:
              kept.plan === handedOver
                ? kept.project
                : withHouseNames(
                    kept.project,
                    start.current,
                    kept.rooms ?? [],
                    kept.turn,
                    language,
                  ),
          }
        : undefined;
    project.current = resume?.project;
    const turn = resume ? resume.turn : straighteningTurn(unturned);
    turnRef.current = turn;
    // The whole plot in openPlan3D's project (fork #203): the house, the further buildings
    // beside it and the parcel as its boundary.
    const handed = turnPlan(unturned, turn);
    const boundary = plotBoundary(start.current, turn);
    // The roof as the house knows it, on the top floor (fork #230).
    const roof = editorRoof(start.current);
    // The aerial photo of the plot under its own level (#552), embedded as a picture, so it
    // travels with the project. openPlan3D takes pictures inside the plan only (embed v1): the
    // plan waits a moment for it, and goes without it when the map service does not hand it over.
    const aerial = start.current.building.site?.aerial;
    let photoHref: string | undefined;
    const pictureReady: Promise<unknown> = aerial
      ? Promise.race([
          embeddedPicture(aerial.url).then((href) => {
            photoHref = href;
          }),
          new Promise((resolve) => setTimeout(resolve, PICTURE_WAIT_MS)),
        ])
      : Promise.resolve();
    const photo = (): PlotPhoto | undefined => {
      if (!aerial || !photoHref) return undefined;
      const { box } = aerial;
      const [centre] = turnPoints([[(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2]], turn);
      return centre
        ? {
            href: photoHref,
            centre,
            metresPerPixel: (box.maxX - box.minX) / aerial.width,
            rotation: turn ? (turn.angle * 180) / Math.PI : 0,
            siteName: t("edit.openPlanPlotLevel"),
          }
        : undefined;
    };
    // The plot and the lines the house keeps (#555), put into openPlan3D's project.
    const onPlot = (project: unknown) =>
      onlyEmbeddedPictures(
        withProjectRisers(
          withProjectRoutes(
            withPlotLevel(
              withPlot(project, start.current, handed, {
                boundary,
                language,
                roof,
                aerial: photo(),
              }),
              start.current,
              turn,
              { language },
            ),
            start.current,
            turn,
          ),
          start.current,
          turn,
        ),
      );
    const hasPlot =
      (start.current.building.site?.plot?.length ?? 0) > 0 ||
      boundary !== undefined ||
      roof !== undefined ||
      aerial !== undefined ||
      start.current.building.floors.some(isPlotFloor);
    const hasRoutes =
      (start.current.routes?.length ?? 0) > 0 || (start.current.risers?.length ?? 0) > 0;
    // A plan handed over as such comes back as openPlan3D's project once; then the plot joins it.
    // Measurements, dimension lines and notes drawn before the house changed elsewhere come along.
    const notes = !resume && kept ? movedNotes(keptNotes(kept.project), kept.turn, turn) : [];
    let plotPending = !resume && (hasPlot || hasRoutes || notes.length > 0);
    // The furniture of the installed packages, offered inside openPlan3D (#200). Its models
    // go over as blob: addresses of this page, which end when the layer closes.
    const modelUrls: string[] = [];
    let catalog: readonly EditorCatalogEntry[] = [];
    // The colour a piece shows in openPlan3D, as its package's colour key (#203).
    let colourKey:
      ((element: string, slot: string, colour: string) => string | undefined) | undefined;
    let closed = false;
    const catalogReady = listInstalled()
      .then((records) => {
        colourKey = packageColourKey(records);
        return editorCatalog(
          records,
          language,
          (bytes) => {
            const href = URL.createObjectURL(
              new Blob([bytes.slice()], { type: "model/gltf-binary" }),
            );
            if (closed) URL.revokeObjectURL(href);
            else modelUrls.push(href);
            return href;
          },
          sha256,
        );
      })
      .then(
        (entries) => {
          catalog = entries;
        },
        () => {
          // No packages here (IndexedDB blocked): openPlan3D offers its own catalogue only.
        },
      );
    let baseline: string | undefined;
    let lastRevision = 0;
    const loadMessage = () => ({
      type: "openplan3d",
      version: 1,
      kind: "load",
      id: embedProjectId(),
      name: localize(house.building.name, language),
      settings: editorSettings(language),
      // DomusVox's own colours, so the editor looks like part of it (#356).
      look: hostLook(),
      ...editorVoice(language),
      // The way back is DomusVox's own button above.
      done: false,
      // What a drawn line can carry: circuits and switches from the fuse box (#464).
      connections: editorConnections(start.current, language, t),
      // The topics shown here, for the editor's Topic menu (#502); none means no menu.
      topics: editorTopics(shownHere(), language),
      // The furniture of the installed packages (#200); none leaves the field out.
      ...(catalog.length ? { catalog, catalogTitle: t("edit.openPlanPackages") } : {}),
    });
    const take = (project: unknown, extras: EditorExtras = {}) => {
      const back = turnPlan(
        readOpenPlan(withEditorExtras(project, extras)),
        turn && reverseTurn(turn),
      );
      const applied = applyOpenPlan(start.current, back, {
        newName,
        language,
        keepPlace: true,
        ...(colourKey ? { colourKey } : {}),
      });
      const shaped = roofFromProject(
        withAccepted(withOverhangs(applied.house, overhangs.current), accepted.current),
        project,
        roof,
      );
      // The drawn lines, turned back into the house's coordinates (#555).
      const result = {
        ...applied,
        house: withRisers(
          withStairs(
            withRoutes(shaped, [
              ...routesFromProject(project, shaped, turn),
              // The lines in the plot's ground stay as DomusVox keeps them (#793).
              ...plotRoutes(shaped),
            ]),
            // The stairs, for walking from floor to floor (#772).
            stairsFromProject(project, shaped, turn),
          ),
          risersFromProject(project, shaped, turn),
        ),
      };
      keep({
        plan: handover(result.house),
        shape: handover(result.house, undefined, planShape),
        project,
        turn,
        ...(extras.rooms
          ? {
              rooms: extras.rooms.map((r) => ({
                id: r.id,
                floorId: r.floorId ?? "",
                inside: r.inside,
              })),
            }
          : {}),
      });
      // A plan taken from a template on an empty house gets its fuse box, circuits
      // and network (router, in a house an access point per floor). Each save starts
      // from the same empty house again, and equipHouse adds the same parts each time.
      const equipped =
        templates && nothingDrawn(start.current) && fromTemplate(result.house)
          ? equipHouse(result.house)
          : result.house;
      // A room that is gone is named, with its devices and where they are now (#195).
      const since = goneSince.current ?? latest.current;
      const gone = goneRooms(since, equipped, t, language);
      goneSince.current = gone ? since : null;
      setGone(gone);
      // Quietly, as it is drawn, unless a room is gone.
      onLoad(equipped, gone);
    };
    /** The plan into openPlan3D once it said it is ready. */
    const opened = (target: Window) => {
      target.postMessage(
        toEditor(
          asJson({
            ...loadMessage(),
            ...(resume
              ? {
                  project: onPlot(onFloor(withoutOldOutlines(resume.project), unturned.story ?? 0)),
                }
              : {
                  plan: handed,
                  // Where north is once the plan is laid straight (degrees clockwise from up).
                  north: turn ? Math.round((turn.angle * 180) / Math.PI) : 0,
                }),
            // Templates once the plot is in too, so they are not offered twice.
            ...(templates && !plotPending ? { start: "templates" } : {}),
          }),
        ),
        window.location.origin,
      );
      // The outline of the house, the parcels and what sticks out, drawn over the plan.
      editor.current = target;
      sendMarks();
      sendLinks();
      if (!plotPending) sendShow(target);
    };
    const onMessage = (event: MessageEvent) => {
      const target = frame.current?.contentWindow;
      if (!target || event.origin !== window.location.origin || event.source !== target) return;
      const message = editorMessage(event.data);
      if (!message) return;
      if (message.kind === "control") {
        if (message.id === "wifi" && isRadioChoice(message.value)) setRadio(message.value);
        return;
      }
      if (message.kind === "open") {
        // A drawn piece's link: its page, opened on it. Every change is saved already.
        const to = planEquipment(latest.current, language, t).find((e) => e.key === message.id);
        if (to) window.location.assign(to.href);
        return;
      }
      if (message.kind === "ready") {
        // The packages' furniture and the aerial photo go with the plan, so it waits (a moment).
        void Promise.all([catalogReady, pictureReady]).then(() => {
          if (!closed) opened(target);
        });
        return;
      }
      if (message.kind === "error") {
        // openPlan3D refused a message; what it showed stays as it was.
        console.warn(
          `openPlan3D refused a message: ${typeof message.code === "string" ? message.code : "unknown"}`,
        );
        return;
      }
      if (message.kind === "loaded") {
        // Every load starts the editor's revisions anew.
        lastRevision = 0;
        if (plotPending && message.project !== undefined) {
          // openPlan3D read the plan; now the same project again, with the plot around the house.
          plotPending = false;
          project.current = withNotes(message.project, notes);
          target.postMessage(
            toEditor(
              asJson({
                ...loadMessage(),
                project: onPlot(project.current),
                ...(templates ? { start: "templates" } : {}),
              }),
            ),
            window.location.origin,
          );
          sendShow(target);
        }
        return;
      }
      // "changed" or "done": a newer state of the plan than the one taken last.
      if (typeof message.revision === "number") {
        if (message.revision <= lastRevision) return;
        lastRevision = message.revision;
      }
      if (message.project !== undefined) project.current = message.project;
      const text = JSON.stringify(message.project);
      if (text === baseline) return;
      baseline = text;
      try {
        take(message.project, {
          ...(Array.isArray(message.rooms) ? { rooms: message.rooms } : {}),
          ...(Array.isArray(message.furniture) ? { furniture: message.furniture } : {}),
        });
      } catch {
        // A plan that cannot be read stays in openPlan3D; nothing in the house changes.
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      closed = true;
      for (const href of modelUrls) URL.revokeObjectURL(href);
      window.removeEventListener("message", onMessage);
    };
    // Runs once per opening: the house handed over is the one at that moment.
  }, []);

  return (
    <section
      ref={root}
      class="openplan"
      aria-labelledby="openplan-title"
      style={{ top: `${String(place.top)}px`, left: `${String(place.left)}px` }}
    >
      {/* One slim line: does it fit together, and the other ways to the same plan (#356). */}
      <div class="openplan__bar">
        <h2 id="openplan-title" class="visually-hidden">
          {t("edit.openPlanLayer")}
        </h2>
        <LiveFindings
          t={t}
          house={house}
          // "Everything fits" next to a room that is gone reads as a contradiction,
          // and nothing drawn yet has nothing to fit (#854).
          quiet={gone !== "" || nothingDrawn(house)}
          // While the first steps are open, nothing is missing yet (#855).
          drawing={steps && currentStep(house) !== "tablet"}
          checking={checking}
          onCheck={() => {
            setChecking(!checking);
          }}
        />
        <button
          type="button"
          class="openplan__layer"
          aria-pressed={escapes}
          onClick={() => {
            setEscapes(!escapes);
          }}
        >
          {t("edit.openPlanEscapes")}
        </button>
        <ReachChoiceView t={t} house={house} reach={reach} onReach={setReach} />
        {radio !== "off" && <p class="openplan__estimate">{t("edit.openPlanCoverage")}</p>}
        {gone && (
          <p class="openplan__gone" role="status">
            {gone}
            <span class="openplan__finding-actions">
              <button
                type="button"
                onClick={() => {
                  goneSince.current = null;
                  setGone("");
                }}
              >
                {t("edit.openPlanRoomGoneSeen")}
              </button>
            </span>
          </p>
        )}
        {/* Everything drawn is saved as it changes, so there is no "Done". */}
        <p class="openplan__ways">
          {t("edit.otherWays")} <a href="./scan-check.html">{t("edit.otherWaysScan")}</a>
        </p>
      </div>
      {steps && (
        <FirstSteps
          t={t}
          house={house}
          onEnd={() => {
            keepFirstSteps(false);
            setSteps(false);
            frame.current?.focus();
          }}
        />
      )}
      {checking && (
        <PlanCheckPanel
          house={house}
          language={language}
          t={t}
          onShow={(check) => {
            if (check.code === "room-outside" && check.ids[0]) {
              sendMarks(roomMark(check.ids[0]));
              return;
            }
            const points = checkPlace(house, check);
            const floor = house.building.floors.find((f) => f.id === check.floorId);
            if (!points || !floor) return;
            const id = `check-${check.at}`;
            sendMarks(id, {
              id,
              level: floor.level,
              points: turnPoints(
                openRing(points).map((p) => [p.x, p.y] as const),
                turnRef.current,
              ),
              closed: true,
              tone: "problem",
              label: levelLabel(t, check),
            });
          }}
          onAccept={(check: PlanCheck) => {
            const next = acceptFinding(house, check, new Date().toISOString().slice(0, 10));
            accepted.current = next.acceptedFindings ?? [];
            onLoad(next, "");
          }}
          onReopen={(key) => {
            const next = reopenFinding(house, key);
            accepted.current = next.acceptedFindings ?? [];
            onLoad(next, "");
          }}
          onOverhang={(roomId, on) => {
            if (on) overhangs.current.add(roomId);
            else overhangs.current.delete(roomId);
            onLoad(withOverhangs(house, overhangs.current), "");
          }}
          onRegion={(region) => {
            const site = house.building.site;
            if (!site) return;
            const rest = Object.fromEntries(
              Object.entries(site).filter(([key]) => key !== "region"),
            ) as unknown as typeof site;
            onLoad(
              {
                ...house,
                building: { ...house.building, site: region ? { ...rest, region } : rest },
              },
              "",
            );
          }}
          onFitOuterWalls={(next, said) => {
            onLoad(next, said);
            // openPlan3D gets the house again, with the walls in place.
            onReload();
          }}
          onFix={(check) => {
            const roomId = check.ids[0];
            if (check.code !== "smoke-alarm-missing" || !roomId) return;
            onLoad(addSmokeAlarm(house, roomId), t("check.saidSmokeAlarm"));
            // openPlan3D gets the house again, with the alarm in it.
            onReload();
          }}
          onShowRoom={(roomId) => {
            const room = house.apartment.rooms.find((r) => r.id === roomId);
            const floor = house.building.floors.find((f) => f.id === room?.floorId);
            if (!room || !floor) return;
            const id = `report-${roomId}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
            sendMarks(id, {
              id,
              level: floor.level,
              points: turnPoints(
                openRing(roomOutline(room)).map((p) => [p.x, p.y] as const),
                turnRef.current,
              ),
              closed: true,
              tone: "frame",
              label: localize(room.name, language),
            });
          }}
          onClose={() => {
            setChecking(false);
          }}
          workplace={workplace}
          onWorkplace={setWorkplace}
        />
      )}
      <iframe
        ref={frame}
        class="openplan__frame"
        src={EMBED_PATH}
        // openPlan3D can read lengths from a Bluetooth laser meter (#249).
        allow="bluetooth"
        title={t("edit.openPlanLayer")}
        onLoad={() => frame.current?.focus()}
      />
    </section>
  );
}

/**
 * The choice of the layer "Reach" and, while it is on, its legend: the rings
 * in seconds of walking, and a word when the plan has none of the kind yet.
 */
function ReachChoiceView({
  t,
  house,
  reach,
  onReach,
}: {
  t: Translate;
  house: House;
  reach: ReachChoice;
  onReach: (choice: ReachChoice) => void;
}) {
  const none = reach !== "off" && reachSources(house, reach).length === 0;
  return (
    <div class="openplan__reach">
      <label>
        {t("edit.openPlanReach")}{" "}
        <select
          value={reach}
          onChange={(event) => {
            const value = event.currentTarget.value;
            onReach(
              (REACH_KINDS as readonly string[]).includes(value) ? (value as ReachChoice) : "off",
            );
          }}
        >
          <option value="off">{t("edit.openPlanReachOff")}</option>
          {REACH_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`edit.openPlanReachKind.${kind}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      {reach !== "off" &&
        (none ? (
          <p class="openplan__reach-none">
            {t(`edit.openPlanReachMissing.${reach}` as MessageKey)}
          </p>
        ) : (
          <ul class="openplan__legend" aria-label={t("edit.openPlanReachLegend")}>
            {REACH_LEGEND.map((limit, i) => (
              <li key={limit}>
                <span class="openplan__swatch" style={{ background: REACH_COLOUR[i] }} />
                {t("edit.openPlanReachUpTo", { seconds: String(limit) })}
              </li>
            ))}
            <li>
              <span class="openplan__swatch" style={{ background: REACH_FAR }} />
              {t("edit.openPlanReachFarther")}
            </li>
          </ul>
        ))}
    </div>
  );
}

/**
 * While drawing in openPlan3D: does everything fit together? Counts the
 * findings of the plan check still to look at (#752), checked again with
 * every save that comes back, and opens the check with its list.
 */
function LiveFindings({
  t,
  house,
  quiet,
  drawing,
  checking,
  onCheck,
}: {
  t: Translate;
  house: House;
  quiet: boolean;
  /** Still at the first steps: the check stays at hand, but counts nothing yet. */
  drawing: boolean;
  checking: boolean;
  onCheck: () => void;
}) {
  const open = checkResult(house).open.length;
  return (
    <div class="openplan__findings" aria-live="polite">
      {drawing ? null : open === 0 ? (
        !quiet && <p class="openplan__fits">{t("edit.openPlanFits")}</p>
      ) : (
        <p class="openplan__attention">{t("check.count", { count: open })}</p>
      )}
      <button type="button" aria-expanded={checking} onClick={onCheck}>
        {t("check.open")}
      </button>
    </div>
  );
}

function loadAddress(): string {
  try {
    return localStorage.getItem(ADDRESS_KEY) ?? OPENPLAN3D_APP;
  } catch {
    return OPENPLAN3D_APP;
  }
}

/** An address openPlan3D can run at: http or https, nothing else. */
function validAddress(text: string): string | undefined {
  try {
    const url = new URL(text.trim());
    return url.protocol === "https:" || url.protocol === "http:"
      ? `${url.origin}${trimChar(url.pathname, "/", false)}`
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Hands the plan to openPlan3D (#187) and takes plans saved there back. The
 * plan travels in the link after the #, which the browser never sends to a
 * server; openPlan3D keeps it in the browser too. openPlan3D adds furniture,
 * 3D, materials, DXF and PDF.
 */
export function OpenPlan3D({
  house,
  language,
  t,
  newName,
  onLoad,
  onSay,
}: {
  house: House;
  language: Language;
  t: Translate;
  newName: (n: number) => LocalizedName;
  onLoad: (house: House, said: string) => void;
  onSay: (said: string) => void;
}) {
  const [problem, setProblem] = useState("");
  const embedAvailable = useEmbedAvailable();
  const [embedded, setEmbedded] = useState(false);
  const [starting, setStarting] = useState(false);
  const [templates, setTemplates] = useState(false);
  // Counts the handovers to openPlan3D: a new one opens the editor with the house as it is now.
  const [handover, setHandover] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  // The floor plan is drawn in one editor (#356): openPlan3D opens at once wherever it is
  // shipped. "?openplan3d" (from the setup's floor plan frame, #206) is the default now.
  useEffect(() => {
    if (!embedAvailable) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("openplan3d")) {
      url.searchParams.delete("openplan3d");
      window.history.replaceState(null, "", url);
    }
    if (nothingDrawn(house)) setStarting(true);
    else openEmbedded();
  }, [embedAvailable]);
  /** Rooms without walls show as nothing in openPlan3D: they get their walls first. */
  const openEmbedded = (fromTemplate = false) => {
    setTemplates(fromTemplate);
    let next = house;
    for (const floor of house.building.floors) {
      const rooms = next.apartment.rooms.some((r) => r.floorId === floor.id);
      const walls = (next.apartment.walls ?? []).some((w) => w.floorId === floor.id);
      if (rooms && !walls) next = wallsFromRooms(next, floor.id);
    }
    if (next !== house) onLoad(next, "");
    setStarting(false);
    setEmbedded(true);
  };
  const [address, setAddress] = useState(loadAddress);
  const [draft, setDraft] = useState(address);
  const draftOk = validAddress(draft) !== undefined;

  const open = () => {
    // Opened at once, so the browser does not take it for a pop-up; filled when the link is made.
    const tab = window.open("about:blank", "_blank");
    const plan = houseToOpenPlan(house, { language });
    openPlanLink(plan, address).then(
      (link) => {
        if (tab) {
          tab.opener = null;
          tab.location.href = link;
        } else window.location.href = link;
        onSay(t("edit.saidOpenPlan"));
      },
      (error: unknown) => {
        tab?.close();
        // Too big for a link, or no compression here: as a file to open there.
        const name = openPlanFileName(localize(house.building.name, language));
        const url = URL.createObjectURL(new Blob([sortedJson(plan)], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 1000);
        onSay(
          t(
            error instanceof OpenPlanLinkError && error.reason === "too-large"
              ? "edit.saidOpenPlanFileBig"
              : "edit.saidOpenPlanFile",
            { name },
          ),
        );
      },
    );
  };

  return (
    <section class="editor__file" aria-labelledby="editor-openplan">
      <h2 id="editor-openplan">{t("edit.openPlanTitle")}</h2>
      <p class="editor__keys">{t(embedAvailable ? "edit.openPlanHere" : "edit.openPlanNote")}</p>
      <div class="toolbar">
        {embedAvailable && (
          <button
            type="button"
            class="primary"
            ref={opener}
            onClick={() => {
              openEmbedded();
            }}
          >
            {t("edit.openPlanEdit")}
          </button>
        )}
        <button type="button" onClick={open}>
          {t(embedAvailable ? "edit.openPlanOpenTab" : "edit.openPlanOpen")}
        </button>
        <label class="editor__load">
          {t("edit.openPlanBack")}
          <input
            type="file"
            accept=".json,.zip,application/json,application/zip"
            onChange={(event) => {
              const input = event.currentTarget;
              const file = input.files?.[0];
              input.value = "";
              if (!file) return;
              void file
                .arrayBuffer()
                .then((buffer) => readOpenPlanFile(new Uint8Array(buffer)))
                .then((plan) => {
                  const result = applyOpenPlan(house, plan, { newName, language });
                  setProblem("");
                  onLoad(
                    result.house,
                    t("edit.saidOpenPlanBack", {
                      walls: result.walls,
                      openings: result.openings,
                      rooms: result.rooms,
                      furniture: result.furniture,
                    }),
                  );
                })
                .catch(() => {
                  setProblem(t("edit.openPlanProblem"));
                  onSay(t("edit.openPlanProblem"));
                });
            }}
          />
        </label>
      </div>
      <details class="editor__numbers">
        <summary>{t("edit.openPlanWhere")}</summary>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const valid = validAddress(draft);
            if (!valid) return;
            setAddress(valid);
            setDraft(valid);
            try {
              localStorage.setItem(ADDRESS_KEY, valid);
            } catch {
              // Storage blocked: the address lasts for this visit.
            }
            onSay(t("edit.saidOpenPlanWhere", { address: valid }));
          }}
        >
          <label>
            {t("edit.openPlanAddress")}
            <input
              type="url"
              value={draft}
              aria-invalid={!draftOk}
              onInput={(event) => {
                setDraft(event.currentTarget.value);
              }}
            />
          </label>
          <button type="submit" disabled={!draftOk}>
            {t("edit.apply")}
          </button>
        </form>
      </details>
      {starting && !embedded && (
        <StartChoice
          house={house}
          language={language}
          t={t}
          onDraw={() => {
            keepFirstSteps(true);
            openEmbedded();
          }}
          onTemplate={() => {
            keepFirstSteps(true);
            openEmbedded(true);
          }}
        />
      )}
      {embedded && (
        <EmbeddedOpenPlan
          key={handover}
          onReload={() => {
            setHandover((n) => n + 1);
          }}
          house={house}
          language={language}
          t={t}
          newName={newName}
          onLoad={onLoad}
          templates={templates}
        />
      )}
      {problem && (
        <p class="editor__problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
