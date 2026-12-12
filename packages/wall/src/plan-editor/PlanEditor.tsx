import { setPageTitle } from "../homes/store.ts";
import {
  addOpeningToWall,
  shiftOntoPlan,
  cornerAngles,
  RIGHT_ANGLE_TOLERANCE,
  squareFloor,
  pointInPolygon,
  setOpeningProperties,
  addRoom,
  moveRoom,
  moveRoomSide,
  setRoomSize,
  typicalRoomRect,
  ROOM_EDGES,
  type RoomEdge,
  openingSwing,
  divideRoom,
  addWall,
  MIN_ROOM_SIDE,
  ROOM_USES,
  type RoomUse,
  deleteWall,
  floorsTopDown,
  isPlotFloor,
  localize,
  moveCorner,
  moveWall,
  closedAreas,
  roomsFromWalls,
  closeGaps,
  removeRoom,
  wallGaps,
  openingPlace,
  placeOpeningInWall,
  openingsOnFloor,
  record,
  redo,
  roomOutline,
  roomsOnFloor,
  setWallLength,
  snapPoint,
  splitWall,
  startHistory,
  undo,
  wallCorners,
  wallLength,
  wallsFromOutline,
  wallsFromRooms,
  wallsOnFloor,
  MIN_WALL,
  type History,
  type House,
  type Point,
  type Snap,
  type OpeningKind,
  type Wall,
} from "@domusvox/core";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { DIRECTION_KEY, direction, distance, endNames, USE_KEY } from "./words.ts";
import { OpeningsPanel, wallDirection } from "./OpeningsPanel.tsx";
import {
  createTranslator,
  formatList,
  LANGUAGES,
  type Language,
  type MessageKey,
  type Translate,
} from "../i18n/index.ts";
import { RoomNames, renameRoom } from "./RoomNames.tsx";
import { WallByNumbers } from "./WallByNumbers.tsx";
import { RoomByNumbers } from "./RoomByNumbers.tsx";
import { PlanFile } from "./PlanFile.tsx";
import { Laserlog, LaserlogBack } from "./Laserlog.tsx";
import { OpenPlan3D } from "./OpenPlan3D.tsx";
import { Properties, type PropertiesTarget } from "./Properties.tsx";

/** How far the plan can be zoomed in. */
const MAX_ZOOM = 12;
/** How far it can be zoomed out, to draw past what is there. */
const MIN_ZOOM = 0.4;

/** How far one arrow press moves a wall, in metres; with Shift a tenth of it. */
const STEP = 0.1;

type Tool = "room" | "divide" | "wall" | "select";

/** Rooms are moved and stretched in steps of this, in metres. */
const ROOM_STEP = 0.05;
const toStep = (n: number) => Math.round(n / ROOM_STEP) * ROOM_STEP;

/** Which way each side of a room faces, out of it. */
const EDGE_OUT: Record<RoomEdge, Point> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

/** A wall being drawn: its first corner, where it ends right now, and whether a finger is down. */
interface Draft {
  readonly start: Point;
  readonly current: Snap;
  readonly pressed: boolean;
}

/** A wall or corner being dragged: the house before, and where the drag began. */
type Drag =
  | { readonly kind: "wall"; readonly wallId: string; readonly from: Point; readonly origin: House }
  | {
      readonly kind: "room-edge";
      readonly roomId: string;
      readonly edge: RoomEdge;
      readonly from: Point;
      readonly origin: House;
    }
  | { readonly kind: "room"; readonly roomId: string; readonly from: Point; readonly origin: House }
  | { readonly kind: "corner"; readonly corner: Point; readonly origin: House }
  | {
      readonly kind: "opening";
      readonly openingId: string;
      readonly from: Point;
      readonly offset: number;
      readonly along: Point;
      readonly origin: House;
    };

export interface PlanEditorProps {
  readonly initialLanguage: Language;
  readonly house: House;
  /** "mine": the person's own house, saved with every step; "demo": the example, not saved. */
  readonly source: "mine" | "demo";
  /** Saves the house; `from` says where the change was made, for its version (#215). */
  readonly onSave: (house: House, from?: "editor" | "openplan3d" | "laserlog") => void;
}

const closedAreasCount = (house: House, floorId: string) => closedAreas(house, floorId).length;

const SNAP_KEY: Record<Snap["kind"], MessageKey | undefined> = {
  corner: "edit.snapCorner",
  wall: "edit.snapWall",
  "outline-corner": "edit.snapOutlineCorner",
  outline: "edit.snapOutline",
  straight: "edit.snapStraight",
  none: undefined,
};

/**
 * The floor plan editor in the Workbench (#139): draw walls that snap to
 * corners, walls and the house outline; drag walls and corners; split, delete,
 * give exact lengths; undo every step. Everything the pointer does can also be
 * done from the wall list and the panel next to it.
 */
export function PlanEditor({
  initialLanguage,
  house: initialHouse,
  source: initialSource,
  onSave,
}: PlanEditorProps) {
  /** The example becomes the person's own house once they choose to keep their changes. */
  const [source, setSource] = useState(initialSource);
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const [history, setHistory] = useState<History<House>>(() => startHistory(initialHouse));
  const house = history.present;
  const floors = useMemo(() => floorsTopDown(house), [house]);
  const [floorId, setFloorId] = useState(() => floorsTopDown(initialHouse).at(-1)?.id ?? "");
  const [tool, setTool] = useState<Tool>("room");
  /** What a room drawn next is for; it also gives the room its name. */
  const [roomUse, setRoomUse] = useState<RoomUse>("living");
  const [snapOn, setSnapOn] = useState(true);
  const [selected, setSelectedWall] = useState<string | undefined>();
  const [selectedOpening, setSelectedOpening] = useState<string | undefined>();
  /** A room chosen to change as a whole (#179): its sides get handles. */
  const [selectedRoom, setSelectedRoom] = useState<string | undefined>();
  const setSelected = (wallId: string | undefined) => {
    setSelectedWall(wallId);
    setSelectedOpening(undefined);
    if (wallId) setSelectedRoom(undefined);
  };
  const [draft, setDraft] = useState<Draft | undefined>();
  const [drag, setDrag] = useState<Drag | undefined>();
  const [preview, setPreview] = useState<House | undefined>();
  const [said, setSaid] = useState("");
  /** Where the next wall typed in by numbers starts, by corner index (#144). */
  const [startCorner, setStartCorner] = useState(0);
  /** Rooms the walls did not close in, after the last "Find rooms". */
  const [notClosed, setNotClosed] = useState<readonly string[]>([]);
  /** Zoom (1 = the whole floor) and the plan point in the middle of the view. */
  const [view, setView] = useState<{ zoom: number; centre?: Point }>({ zoom: 1 });
  /** Lengths written at the walls. */
  const [showLengths, setShowLengths] = useState(true);
  /** All tools, or only the few most people need (rooms, doors, undo). */
  const [more, setMoreState] = useState(() => {
    try {
      return localStorage.getItem("domusvox.editor.more") === "1";
    } catch {
      return false;
    }
  });
  const setMore = (on: boolean) => {
    setMoreState(on);
    try {
      localStorage.setItem("domusvox.editor.more", on ? "1" : "0");
    } catch {
      // Storage blocked: the choice lasts for this visit.
    }
  };
  /** Angles drawn at the corners, right ones marked (#139). */
  const [showAngles, setShowAngles] = useState(true);
  /** Moving the view with a finger or the mouse on an empty spot, or two fingers pinching. */
  const pan = useRef<{ x: number; y: number; centre: Point } | undefined>(undefined);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | undefined>(undefined);
  /** An element chosen in the palette, waiting for a tap on a wall (#165). */
  const [armed, setArmed] = useState<OpeningKind | undefined>();
  /** An element being dragged out of the palette. */
  const carry = useRef<{ kind: OpeningKind; x: number; y: number; moved: boolean } | undefined>(
    undefined,
  );
  const justCarried = useRef(false);
  /** The properties box, opened by right click, long press or the menu key. */
  const [properties, setProperties] = useState<PropertiesTarget | undefined>();
  const canvas = useRef<HTMLDivElement>(null);
  /** A finger held on a wall or opening, to open its properties. */
  const press = useRef<{ x: number; y: number; timer: number } | undefined>(undefined);
  const stopPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = undefined;
  };

  useEffect(() => {
    setPageTitle(t("edit.title"));
  }, [t]);

  // The own house is kept with every step; the example only lives on this page.
  const first = useRef(true);
  /** Where the latest change was made: here, or in openPlan3D. */
  const changedIn = useRef<"editor" | "openplan3d" | "laserlog">("editor");
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (source === "mine") onSave(house, changedIn.current);
    changedIn.current = "editor";
  }, [house, source, onSave]);

  /** Changes to the example that would be lost when the page closes. */
  const demoChanged = source === "demo" && house !== initialHouse;
  useEffect(() => {
    if (!demoChanged) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [demoChanged]);
  /** Keeps the changed example as the person's own house, saved from now on with every step. */
  const keepDemo = () => {
    setSource("mine");
    onSave(house, changedIn.current);
  };

  // Ctrl+Z / Ctrl+Y anywhere on the page, Escape stops drawing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, select, textarea")) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === "z" && !event.shiftKey) {
        event.preventDefault();
        setHistory(undo);
        setSaid(t("edit.saidUndone"));
      } else if (
        mod &&
        (event.key.toLowerCase() === "y" || (event.key.toLowerCase() === "z" && event.shiftKey))
      ) {
        event.preventDefault();
        setHistory(redo);
        setSaid(t("edit.saidRedone"));
      } else if (event.key === "Escape") {
        setDraft(undefined);
        setProperties(undefined);
        setArmed(undefined);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [t]);

  const svg = useRef<SVGSVGElement>(null);
  const shown = preview ?? house;
  const floor = floors.find((f) => f.id === floorId) ?? floors[0];
  // The plot round the house: areas without walls, so no offer to draw walls round them.
  const plot = floor ? isPlotFloor(floor) : false;
  const walls = floor ? wallsOnFloor(shown, floor.id) : [];
  const rooms = floor ? roomsOnFloor(shown, floor.id) : [];
  const outline = house.building.site?.outline ?? [];
  const number = (n: number) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(n);
  const metres = (n: number) => t("edit.metres", { value: number(n) });
  const wallName = (wall: Wall) => {
    const index = walls.findIndex((w) => w.id === wall.id) + 1;
    return t("edit.wallName", {
      n: index,
      length: metres(wallLength(wall)),
      way: t(DIRECTION_KEY[direction(wall)]),
    });
  };

  function commit(next: House, message?: string) {
    // The house model keeps the plan in positive metres; a room drawn past 0 moves all.
    const { house: placed } = shiftOntoPlan(next);
    setHistory((h) => record(h, placed));
    if (message) setSaid(message);
  }

  if (!floor) return null;
  const floorName = localize(floor.name, language);

  // The plan's frame: walls, rooms and the outline, with a margin, fixed while dragging.
  const frame = (() => {
    const pts = [
      ...wallsOnFloor(house, floor.id).flatMap((w) => [w.start, w.end]),
      ...roomsOnFloor(house, floor.id).flatMap((r) => roomOutline(r)),
      ...outline,
    ];
    if (pts.length === 0) return { x: -1, y: -1, width: 12, depth: 10 };
    // Drawing rooms needs room around what is there, to tap or draw the next one.
    const margin = tool === "room" ? 3 : 1;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x = Math.min(...xs) - margin;
    const y = Math.min(...ys) - margin;
    return { x, y, width: Math.max(...xs) + margin - x, depth: Math.max(...ys) + margin - y };
  })();

  const selectedWall = walls.find((w) => w.id === selected);

  // What part of the plan is shown (#zoom): the frame, zoomed in around a centre.
  const zoom = view.zoom;
  const visible = {
    width: frame.width / zoom,
    depth: frame.depth / zoom,
  };
  const centre = view.centre ?? { x: frame.x + frame.width / 2, y: frame.y + frame.depth / 2 };
  const viewBox = {
    x: centre.x - visible.width / 2,
    y: centre.y - visible.depth / 2,
    ...visible,
  };
  /** Zooms by `factor`, keeping the plan point `at` where it is on the screen. */
  const zoomBy = (factor: number, at: Point = centre) => {
    let next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
    // Snap back to the whole plan when passing it.
    if (Math.abs(next - 1) < 0.05) next = 1;
    if (next === 1) {
      setView({ zoom: 1 });
      return;
    }
    const k = zoom / next;
    setView({
      zoom: next,
      centre: { x: at.x - (at.x - centre.x) * k, y: at.y - (at.y - centre.y) * k },
    });
  };
  /** Plan metres per screen pixel, to turn a finger's movement into metres. */
  const metresPerPixel = () => visible.width / Math.max(svg.current?.clientWidth ?? 0, 1);

  const snap = (p: Point, options: { from?: Point; ignore?: readonly string[] } = {}): Snap =>
    snapOn ? snapPoint(house, floor.id, p, { outline, ...options }) : { point: p, kind: "none" };

  const finishDraft = (d: Draft) => {
    const { house: next, wallId } = addWall(house, {
      floorId: floor.id,
      start: d.start,
      end: d.current.point,
    });
    setDraft(undefined);
    if (!wallId) return;
    const wall = next.apartment.walls?.find((w) => w.id === wallId);
    commit(next, wall ? t("edit.saidAdded", { length: metres(wallLength(wall)) }) : undefined);
    setSelected(wallId);
  };

  /** Names a new room after its use, numbered if the floor has one like it. */
  const roomName = (use: RoomUse) => {
    const same = house.apartment.rooms.filter((r) => r.floorId === floor.id && r.use === use);
    return Object.fromEntries(
      LANGUAGES.map((l) => {
        const word = createTranslator(l)(USE_KEY[use]);
        return [l, same.length > 0 ? `${word} ${same.length + 1}` : word];
      }),
    );
  };

  /** Names for rooms the walls close in that nobody named yet. */
  const newName = (n: number) =>
    Object.fromEntries(LANGUAGES.map((l) => [l, createTranslator(l)("edit.newRoom", { n })]));
  const roomById = (h: House, id: string) => h.apartment.rooms.find((r) => r.id === id);
  /** Says a room's new size, after a change to it. */
  const saidSize = (h: House, id: string) => {
    const room = roomById(h, id);
    return room
      ? t("edit.saidRoomSize", {
          name: localize(room.name, language),
          width: number(room.area.width),
          depth: number(room.area.depth),
        })
      : t("edit.saidChanged");
  };
  /** Moves a room as a whole, from the keyboard or the properties box. */
  const moveRoomBy = (roomId: string, by: Point) => {
    const next = moveRoom(house, roomId, by, newName);
    if (next === house) setSaid(t("edit.saidCannotMoveRoom"));
    else {
      const room = roomById(next, roomId);
      commit(
        next,
        t("edit.saidRoomMoved", {
          name: room ? localize(room.name, language) : "",
          distance: metres(Math.hypot(by.x, by.y)),
          way: t(
            by.x > 0
              ? "edit.east"
              : by.x < 0
                ? "edit.west"
                : by.y < 0
                  ? "edit.north"
                  : "edit.south",
          ),
        }),
      );
    }
  };
  const resizeRoom = (roomId: string, width: number, depth: number) => {
    const next = setRoomSize(house, roomId, { width, depth }, newName);
    if (next === house) setSaid(t("edit.saidCannotResize"));
    else commit(next, saidSize(next, roomId));
  };

  /** Adds a room of a typical size for the chosen use where someone tapped (#180). */
  const finishTypical = (at: Point) => {
    setDraft(undefined);
    const rect = typicalRoomRect(house, floor.id, at, roomUse);
    const name = roomName(roomUse);
    const result = addRoom(house, floor.id, rect, { name, use: roomUse }, newName);
    if (!result.roomId) {
      setSaid(t("edit.saidRoomTooSmall"));
      return;
    }
    if (roomById(house, result.roomId)) {
      // The tap filled a room that was there: nothing new, choose that room instead.
      setSelectedRoom(result.roomId);
      setSaid(saidSize(house, result.roomId));
      return;
    }
    setNotClosed([]);
    commit(
      result.house,
      t("edit.saidRoomTypical", {
        name: localize(roomById(result.house, result.roomId)?.name ?? name, language),
        width: number(rect.width),
        depth: number(rect.depth),
      }),
    );
    setSelectedRoom(result.roomId);
  };

  /** Adds a room from one corner to the opposite one (room first). */
  const finishRoom = (a: Point, b: Point) => {
    setDraft(undefined);
    const name = roomName(roomUse);
    const result = addRoom(
      house,
      floor.id,
      { x: a.x, y: a.y, width: b.x - a.x, depth: b.y - a.y },
      { name, use: roomUse },
      newName,
    );
    if (!result.roomId) {
      setSaid(t("edit.saidRoomTooSmall"));
      return;
    }
    setNotClosed([]);
    commit(
      result.house,
      t("edit.saidRoomAdded", {
        name: localize(
          result.house.apartment.rooms.find((r) => r.id === result.roomId)?.name ?? name,
          language,
        ),
        width: number(Math.abs(b.x - a.x)),
        depth: number(Math.abs(b.y - a.y)),
      }) + (result.added.length > 0 ? t("edit.saidRoomRest", { count: result.added.length }) : ""),
    );
  };

  /** Divides a room with a wall drawn across it; the new part gets the chosen use. */
  const finishDivide = (a: Point, b: Point) => {
    setDraft(undefined);
    const name = roomName(roomUse);
    const result = divideRoom(house, floor.id, a, b, { name, use: roomUse }, newName);
    if (result.added.length === 0) {
      if (result.house !== house) commit(result.house, t("edit.saidDividedNothing"));
      else setSaid(t("edit.saidDividedNothing"));
      return;
    }
    setNotClosed([]);
    commit(result.house, t("edit.saidDivided", { name: localize(name, language) }));
  };

  /** Gives a room a use; a name that was only a placeholder follows it. */
  const setRoomUseOf = (roomId: string, use: RoomUse) => {
    const room = house.apartment.rooms.find((r) => r.id === roomId);
    if (!room) return;
    const current = localize(room.name, language);
    // "Room 3", or the word of the old use ("Kitchen", "Kitchen 2"), is only a placeholder.
    const numbered = (word: string) =>
      current === word ||
      (current.startsWith(`${word} `) && /^\d+$/.test(current.slice(word.length + 1)));
    const placeholder =
      numbered(t("edit.newRoom", { n: 0 }).replace(/ ?0$/, "")) ||
      (room.use !== undefined && numbered(t(USE_KEY[room.use])));
    const name = placeholder ? roomName(use) : room.name;
    commit(
      {
        ...house,
        apartment: {
          ...house.apartment,
          rooms: house.apartment.rooms.map((r) => (r.id === roomId ? { ...r, use, name } : r)),
        },
      },
      t("edit.saidRoomUse", { name: localize(name, language), use: t(USE_KEY[use]) }),
    );
  };

  function moveSelected(by: Point, words: string) {
    if (!selectedWall) return;
    const next = moveWall(house, selectedWall.id, by);
    if (next === house) {
      setSaid(t("edit.saidCannotMove"));
      return;
    }
    commit(next, t("edit.saidMoved", { distance: metres(Math.hypot(by.x, by.y)), way: words }));
  }

  const onWallKey = (event: KeyboardEvent) => {
    const step = event.shiftKey ? STEP / 10 : STEP;
    const moves: Record<string, [Point, MessageKey]> = {
      ArrowUp: [{ x: 0, y: -step }, "edit.north"],
      ArrowDown: [{ x: 0, y: step }, "edit.south"],
      ArrowLeft: [{ x: -step, y: 0 }, "edit.west"],
      ArrowRight: [{ x: step, y: 0 }, "edit.east"],
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      moveSelected(move[0], t(move[1]));
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      remove();
    }
  };

  const findRooms = () => {
    const result = roomsFromWalls(house, floor.id, newName);
    const found = closedAreasCount(result.house, floor.id);
    setNotClosed(result.notClosed);
    if (found === 0) {
      setSaid(t("edit.saidNoRooms"));
      return;
    }
    commit(
      result.house,
      t("edit.saidRooms", {
        count: found,
        added: result.added.length,
        notClosed: result.notClosed.length,
      }),
    );
  };

  const closeAllGaps = () => {
    const result = closeGaps(house, floor.id);
    const left = wallGaps(result.house, floor.id).length;
    if (result.house === house || (result.closed === 0 && result.passages === 0)) {
      setSaid(t("edit.saidGapsNone", { left }));
      return;
    }
    commit(
      result.house,
      t("edit.saidGaps", { closed: result.closed, passages: result.passages, left }),
    );
  };

  function remove() {
    if (!selectedWall) return;
    const name = wallName(selectedWall);
    commit(deleteWall(house, selectedWall.id), t("edit.saidDeleted", { wall: name }));
    setSelected(undefined);
  }

  function split() {
    if (!selectedWall) return;
    const middle = {
      x: (selectedWall.start.x + selectedWall.end.x) / 2,
      y: (selectedWall.start.y + selectedWall.end.y) / 2,
    };
    const { house: next, wallIds } = splitWall(house, selectedWall.id, middle);
    if (!wallIds) {
      setSaid(t("edit.saidTooShort"));
      return;
    }
    commit(next, t("edit.saidSplit"));
  }

  const toPlan = (event: MouseEvent): Point => {
    const matrix = svg.current?.getScreenCTM()?.inverse();
    if (!matrix) return { x: 0, y: 0 };
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
    return { x: p.x, y: p.y };
  };

  /** Opens the properties of a wall or opening at a point on the screen. */
  const openProperties = (
    kind: "wall" | "opening" | "room",
    id: string,
    at: { x: number; y: number },
  ) => {
    const rect = canvas.current?.getBoundingClientRect();
    if (!rect) return;
    if (kind === "wall") setSelected(id);
    else if (kind === "room") {
      setSelected(undefined);
      setSelectedRoom(id);
    } else {
      const place = openingPlace(house, id);
      if (!place) return;
      setSelectedWall(place.wall.id);
      setSelectedOpening(id);
    }
    setDraft(undefined);
    setDrag(undefined);
    setPreview(undefined);
    setProperties({ kind, id, x: at.x - rect.left, y: at.y - rect.top });
  };
  /** What wall or opening a pointer is on, if any. */
  const targetOf = (event: Event) => {
    const target = event.target as Element;
    const openingId = target.getAttribute("data-opening");
    if (openingId && openingPlace(house, openingId))
      return { kind: "opening" as const, id: openingId };
    const wallId = target.getAttribute("data-wall");
    if (wallId) return { kind: "wall" as const, id: wallId };
    const roomId = target.getAttribute("data-room");
    return roomId ? { kind: "room" as const, id: roomId } : undefined;
  };
  /** What a pointer means: a door, window or wall near it before the room it is in. */
  const pointedAt = (event: MouseEvent) => {
    const direct = targetOf(event);
    return direct && direct.kind !== "room" ? direct : (nearestAt(toPlan(event)) ?? direct);
  };
  /** The room at a plan point, if any. */
  const roomAt = (p: Point) =>
    roomsOnFloor(house, floor.id).find((r) => pointInPolygon(p, roomOutline(r)));
  /** The wall or opening nearest to a plan point, within a finger's reach. */
  const nearestAt = (p: Point) => {
    const reach = 12 * metresPerPixel();
    const off = (a: Point, b: Point) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const k = Math.max(
        0,
        Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
      );
      return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy);
    };
    const opening = openingsOnFloor(house, floor.id).find(
      (o) => off(o.start, o.end) <= reach && openingPlace(house, o.id),
    );
    if (opening) return { kind: "opening" as const, id: opening.id };
    const wall = wallsOnFloor(house, floor.id)
      .map((w) => ({ w, d: off(w.start, w.end) - (w.thickness ?? 0) / 2 }))
      .filter((x) => x.d <= reach)
      .sort((x, y) => x.d - y.d)[0]?.w;
    if (wall) return { kind: "wall" as const, id: wall.id };
    const room = roomAt(p);
    return room ? { kind: "room" as const, id: room.id } : undefined;
  };
  /** Puts a door, window or passage into the wall nearest to a plan point, centred there. */
  const placeAt = (kind: OpeningKind, p: Point) => {
    const reach = Math.max(0.6, 24 * metresPerPixel());
    let best: { wall: Wall; d: number; at: number } | undefined;
    for (const wall of wallsOnFloor(house, floor.id)) {
      const length = wallLength(wall);
      if (length === 0) continue;
      const dir = {
        x: (wall.end.x - wall.start.x) / length,
        y: (wall.end.y - wall.start.y) / length,
      };
      const along = (p.x - wall.start.x) * dir.x + (p.y - wall.start.y) * dir.y;
      const at = Math.max(0, Math.min(length, along));
      const d = Math.hypot(wall.start.x + dir.x * at - p.x, wall.start.y + dir.y * at - p.y);
      if (d <= reach && (!best || d < best.d)) best = { wall, d, at };
    }
    if (!best) return undefined;
    const result = addOpeningToWall(house, best.wall.id, kind, { at: best.at });
    if (!result.openingId) return undefined;
    // A door opens towards where it was put; a window into the room.
    const { wall } = best;
    const length = wallLength(wall);
    const left = {
      x: (wall.end.y - wall.start.y) / length,
      y: -(wall.end.x - wall.start.x) / length,
    };
    const centre = {
      x: wall.start.x + ((wall.end.x - wall.start.x) / length) * best.at,
      y: wall.start.y + ((wall.end.y - wall.start.y) / length) * best.at,
    };
    const inRoom = (k: number) =>
      roomsOnFloor(house, floor.id).some((r) =>
        pointInPolygon({ x: centre.x + left.x * k, y: centre.y + left.y * k }, roomOutline(r)),
      );
    const tapped = (p.x - centre.x) * left.x + (p.y - centre.y) * left.y >= 0 ? "left" : "right";
    const swing =
      kind === "window" && inRoom(0.5) !== inRoom(-0.5) ? (inRoom(0.5) ? "left" : "right") : tapped;
    return {
      house: setOpeningProperties(result.house, result.openingId, { swing }),
      openingId: result.openingId,
      wall,
    };
  };
  const KIND_WORD: Record<OpeningKind, MessageKey> = {
    door: "edit.door",
    window: "edit.window",
    opening: "edit.opening",
  };
  /** Takes a placed element into the plan and chooses it. */
  const placed = (result: ReturnType<typeof placeAt>, kind: OpeningKind) => {
    setPreview(undefined);
    setArmed(undefined);
    if (!result?.openingId) {
      setSaid(t("edit.saidNoWallHere"));
      return;
    }
    commit(
      result.house,
      t("edit.saidPlaced", { kind: t(KIND_WORD[kind]), wall: wallName(result.wall) }),
    );
    setSelectedWall(result.wall.id);
    setSelectedOpening(result.openingId);
  };
  /** Where a plan point is on the screen. */
  const toScreen = (p: Point) => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const q = new DOMPoint(p.x, p.y).matrixTransform(matrix);
    return { x: q.x, y: q.y };
  };

  const onPointerDown = (event: PointerEvent) => {
    stopPress();
    if (armed && event.button === 0) {
      placed(placeAt(armed, toPlan(event)), armed);
      return;
    }
    if (event.button === 0) setProperties(undefined);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size === 2) {
      // Two fingers: zoom and move the view, never draw.
      const [a, b] = [...fingers.current.values()];
      if (a && b) pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      pan.current = {
        x: ((a?.x ?? 0) + (b?.x ?? 0)) / 2,
        y: ((a?.y ?? 0) + (b?.y ?? 0)) / 2,
        centre,
      };
      setDraft(undefined);
      setDrag(undefined);
      setPreview(undefined);
      return;
    }
    if (event.button === 1) {
      pan.current = { x: event.clientX, y: event.clientY, centre };
      return;
    }
    if (event.button !== 0) return;
    // Holding a finger on a wall or opening opens its properties.
    const held = event.pointerType === "mouse" ? undefined : pointedAt(event);
    if (held) {
      const at = { x: event.clientX, y: event.clientY };
      press.current = {
        ...at,
        timer: window.setTimeout(() => {
          press.current = undefined;
          openProperties(held.kind, held.id, at);
        }, 550),
      };
    }
    svg.current?.setPointerCapture(event.pointerId);
    const p = toPlan(event);
    const target = event.target as Element;
    // A handle of the chosen room: drag that side, whatever the tool (#179).
    const edge = target.getAttribute("data-edge") as RoomEdge | null;
    if (edge && selectedRoom) {
      setDrag({ kind: "room-edge", roomId: selectedRoom, edge, from: p, origin: house });
      return;
    }
    if (tool === "wall" || tool === "room" || tool === "divide") {
      const from = tool !== "room" && draft ? { from: draft.start } : {};
      if (draft) setDraft({ ...draft, current: snap(p, from), pressed: true });
      else {
        const start = snap(p);
        setDraft({ start: start.point, current: start, pressed: true });
      }
      return;
    }
    const openingId = target.getAttribute("data-opening");
    const place = openingId ? openingPlace(house, openingId) : undefined;
    if (openingId && place) {
      setSelectedWall(place.wall.id);
      setSelectedOpening(openingId);
      setDrag({
        kind: "opening",
        openingId,
        from: p,
        offset: place.offset,
        along: wallDirection(place.wall),
        origin: house,
      });
      return;
    }
    const cornerAt = target.getAttribute("data-corner");
    const wallId = target.getAttribute("data-wall");
    if (cornerAt) {
      const [x = 0, y = 0] = cornerAt.split(",").map(Number);
      setDrag({ kind: "corner", corner: { x, y }, origin: house });
    } else if (wallId) {
      setSelected(wallId);
      setDrag({ kind: "wall", wallId, from: p, origin: house });
    } else if (target.getAttribute("data-room")) {
      // A room: choose it, and dragging moves it as a whole (#179).
      const roomId = target.getAttribute("data-room") ?? "";
      setSelected(undefined);
      setSelectedRoom(roomId);
      setDrag({ kind: "room", roomId, from: p, origin: house });
    } else {
      setSelected(undefined);
      setSelectedRoom(undefined);
      // Dragging an empty spot moves the view when zoomed in.
      if (zoom !== 1) pan.current = { x: event.clientX, y: event.clientY, centre };
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (
      press.current &&
      Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 10
    ) {
      stopPress();
    }
    if (fingers.current.has(event.pointerId)) {
      fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (pinch.current && fingers.current.size === 2) {
      const [a, b] = [...fingers.current.values()];
      if (!a || !b) return;
      const ratio = Math.hypot(a.x - b.x, a.y - b.y) / (pinch.current.distance || 1);
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinch.current.zoom * ratio));
      setView({ zoom: next, centre: view.centre ?? centre });
      return;
    }
    if (pan.current) {
      const k = metresPerPixel();
      setView({
        zoom,
        centre: {
          x: pan.current.centre.x - (event.clientX - pan.current.x) * k,
          y: pan.current.centre.y - (event.clientY - pan.current.y) * k,
        },
      });
      return;
    }
    const p = toPlan(event);
    if (draft) {
      setDraft({ ...draft, current: snap(p, tool === "room" ? {} : { from: draft.start }) });
    } else if (drag?.kind === "wall") {
      setPreview(
        moveWall(drag.origin, drag.wallId, { x: p.x - drag.from.x, y: p.y - drag.from.y }),
      );
    } else if (drag?.kind === "room-edge") {
      const out = EDGE_OUT[drag.edge];
      const by = toStep((p.x - drag.from.x) * out.x + (p.y - drag.from.y) * out.y);
      const next =
        by === 0 ? drag.origin : moveRoomSide(drag.origin, drag.roomId, drag.edge, by, newName);
      if (next !== drag.origin || by === 0) setPreview(next);
    } else if (drag?.kind === "room") {
      const by = { x: toStep(p.x - drag.from.x), y: toStep(p.y - drag.from.y) };
      const next =
        by.x === 0 && by.y === 0 ? drag.origin : moveRoom(drag.origin, drag.roomId, by, newName);
      if (next !== drag.origin || (by.x === 0 && by.y === 0)) setPreview(next);
    } else if (drag?.kind === "opening") {
      const by = (p.x - drag.from.x) * drag.along.x + (p.y - drag.from.y) * drag.along.y;
      setPreview(placeOpeningInWall(drag.origin, drag.openingId, { offset: drag.offset + by }));
    } else if (drag?.kind === "corner") {
      const touching = wallCorners(drag.origin, floor.id).find(
        (c) => distance(c.point, drag.corner) < 0.01,
      )?.wallIds;
      const to = snap(p, { ignore: touching ?? [] });
      setPreview(moveCorner(drag.origin, floor.id, drag.corner, to.point));
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    stopPress();
    fingers.current.delete(event.pointerId);
    if (fingers.current.size < 2) pinch.current = undefined;
    if (pan.current) {
      pan.current = undefined;
      return;
    }
    if (draft && tool === "room") {
      const end = draft.current.point;
      if (
        Math.abs(end.x - draft.start.x) >= MIN_ROOM_SIDE &&
        Math.abs(end.y - draft.start.y) >= MIN_ROOM_SIDE
      ) {
        finishRoom(draft.start, end);
      } else if (distance(draft.start, end) < 0.3) {
        // A tap: on a room it chooses that room; on an empty spot it adds one (#180).
        const tapped = toPlan(event);
        const room = roomAt(tapped);
        setDraft(undefined);
        if (room && room.id !== selectedRoom) {
          setSelectedRoom(room.id);
          setSelected(undefined);
          setSaid(saidSize(house, room.id));
        } else finishTypical(tapped);
      } else {
        setDraft(undefined);
        setSaid(t("edit.saidRoomTooSmall"));
      }
      return;
    }
    if (draft && tool === "divide") {
      if (distance(draft.start, draft.current.point) >= MIN_WALL) {
        finishDivide(draft.start, draft.current.point);
      } else setDraft({ ...draft, pressed: false });
      return;
    }
    if (draft) {
      if (distance(draft.start, draft.current.point) >= MIN_WALL) finishDraft(draft);
      // A short tap: the first corner is set, the next tap ends the wall.
      else setDraft({ ...draft, pressed: false });
      return;
    }
    if (drag && preview && preview !== drag.origin) {
      commit(
        preview,
        drag.kind === "room-edge" || drag.kind === "room"
          ? saidSize(preview, drag.roomId)
          : t("edit.saidChanged"),
      );
    }
    setDrag(undefined);
    setPreview(undefined);
  };

  const hint = armed
    ? t("edit.hintPlace", { kind: t(KIND_WORD[armed]) })
    : draft
      ? t(
          tool === "room"
            ? "edit.hintDrawingRoom"
            : tool === "divide"
              ? "edit.hintDrawingDivide"
              : "edit.hintDrawing",
        )
      : selectedRoom && roomById(house, selectedRoom)
        ? t("edit.hintRoomChosen")
        : tool === "room"
          ? t("edit.hintRoom")
          : tool === "divide"
            ? t("edit.hintDivide")
            : tool === "wall"
              ? t("edit.hintWall")
              : t("edit.hintSelect");
  const snapWords = draft?.current.kind ? SNAP_KEY[draft.current.kind] : undefined;
  const corners = wallCorners(shown, floor.id);
  const gaps = wallGaps(shown, floor.id);
  const angles = cornerAngles(shown, floor.id);
  /** Corners that look meant as right angles but are not quite. */
  const nearlyRight = angles.filter(
    (a) => Math.abs(a.degrees - 90) > RIGHT_ANGLE_TOLERANCE && Math.abs(a.degrees - 90) <= 15,
  );
  const squareAll = () => {
    // All at once onto one grid (#315); corner by corner the plan grew with every press.
    const next = squareFloor(house, floor.id);
    const left = cornerAngles(next, floor.id).filter(
      (a) => Math.abs(a.degrees - 90) > RIGHT_ANGLE_TOLERANCE && Math.abs(a.degrees - 90) <= 15,
    ).length;
    if (next === house) setSaid(t("edit.saidSquaredNone"));
    else commit(next, t("edit.saidSquared", { count: nearlyRight.length - left, left }));
  };
  const wallNameById = (id: string) => {
    const wall = walls.find((w) => w.id === id);
    return wall ? wallName(wall) : id;
  };
  const cornerPoints = corners.map((c) => c.point);
  /** A size in plan metres that stays the same on screen when zooming. */
  const label = (n: number) => Math.max(visible.width, visible.depth) / n;

  return (
    <>
      <AppHeader area="workbench" t={t} language={language} onLanguage={setLanguage} />
      <Workspace area="workbench" current="plan-edit" t={t}>
        <div class="editor">
          <UpdateNotice t={t} />
          <h1>{t("edit.title")}</h1>
          {demoChanged ? (
            <div class="editor__note editor__note--warn">
              <span>{t("edit.demoChanged")}</span>
              <button type="button" class="primary" onClick={keepDemo}>
                {t("edit.demoKeep")}
              </button>
            </div>
          ) : (
            <p class="editor__note">
              {source === "demo" ? t("edit.demoNote") : t("edit.savedNote")}
            </p>
          )}
          {/* The scan check makes the same floor plan; it is a way in, not a view (#356). */}
          <p class="editor__ways">
            {t("edit.otherWays")} <a href="./scan-check.html">{t("edit.otherWaysScan")}</a>
          </p>
          <LaserlogBack
            house={house}
            mine={source === "mine"}
            language={language}
            t={t}
            newName={newName}
            onTake={(next, message, takenFloor) => {
              changedIn.current = "laserlog";
              commit(next, message);
              if (takenFloor) setFloorId(takenFloor);
              setSelected(undefined);
              setSelectedRoom(undefined);
            }}
          />

          {floors.length > 1 && (
            <div class="segmented" role="group" aria-label={t("edit.floor")}>
              {floors.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={f.id === floor.id}
                  onClick={() => {
                    setFloorId(f.id);
                    setView({ zoom: 1 });
                    setSelected(undefined);
                    setSelectedRoom(undefined);
                    setDraft(undefined);
                  }}
                >
                  {localize(f.name, language)}
                </button>
              ))}
            </div>
          )}

          <div class="toolbar editor__tools">
            <div class="segmented" role="group" aria-label={t("edit.tool")}>
              <button
                type="button"
                aria-pressed={tool === "room"}
                onClick={() => {
                  setTool("room");
                  setDraft(undefined);
                }}
              >
                {t("edit.toolRoom")}
              </button>
              <button
                type="button"
                aria-pressed={tool === "divide"}
                onClick={() => {
                  setTool("divide");
                  setDraft(undefined);
                }}
              >
                {t("edit.toolDivide")}
              </button>
              {more && (
                <button
                  type="button"
                  aria-pressed={tool === "wall"}
                  onClick={() => {
                    setTool("wall");
                    setDraft(undefined);
                  }}
                >
                  {t("edit.toolWall")}
                </button>
              )}
              <button
                type="button"
                aria-pressed={tool === "select"}
                onClick={() => {
                  setTool("select");
                  setDraft(undefined);
                }}
              >
                {t("edit.toolSelect")}
              </button>
            </div>
            <div class="segmented editor__palette" role="group" aria-label={t("edit.palette")}>
              {(["door", "window", "opening"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={armed === kind}
                  title={t("edit.paletteHint")}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    carry.current = { kind, x: event.clientX, y: event.clientY, moved: false };
                  }}
                  onPointerMove={(event) => {
                    const c = carry.current;
                    if (!c) return;
                    if (!c.moved && Math.hypot(event.clientX - c.x, event.clientY - c.y) < 6)
                      return;
                    c.moved = true;
                    setPreview(placeAt(kind, toPlan(event))?.house);
                  }}
                  onPointerUp={(event) => {
                    const c = carry.current;
                    carry.current = undefined;
                    if (!c?.moved) return;
                    justCarried.current = true;
                    placed(placeAt(kind, toPlan(event)), kind);
                  }}
                  onPointerCancel={() => {
                    carry.current = undefined;
                    setPreview(undefined);
                  }}
                  onClick={() => {
                    if (justCarried.current) {
                      justCarried.current = false;
                      return;
                    }
                    setArmed(armed === kind ? undefined : kind);
                    setDraft(undefined);
                  }}
                >
                  {t(KIND_WORD[kind])}
                </button>
              ))}
            </div>
            {(tool === "room" || tool === "divide") && (
              <label class="editor__use">
                {t(tool === "room" ? "edit.roomUse" : "edit.newPartUse")}
                <select
                  value={roomUse}
                  onChange={(event) => {
                    setRoomUse(event.currentTarget.value as RoomUse);
                  }}
                >
                  {ROOM_USES.map((use) => (
                    <option key={use} value={use}>
                      {t(USE_KEY[use])}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              disabled={history.past.length === 0}
              onClick={() => {
                setHistory(undo);
                setSaid(t("edit.saidUndone"));
              }}
            >
              {t("edit.undo")}
            </button>
            <button
              type="button"
              disabled={history.future.length === 0}
              onClick={() => {
                setHistory(redo);
                setSaid(t("edit.saidRedone"));
              }}
            >
              {t("edit.redo")}
            </button>
            {more && (
              <>
                <button
                  type="button"
                  class="toggle"
                  aria-pressed={snapOn}
                  onClick={() => {
                    setSnapOn(!snapOn);
                  }}
                >
                  {t("edit.snap")}
                </button>
                <button
                  type="button"
                  class="toggle"
                  aria-pressed={showAngles}
                  onClick={() => {
                    setShowAngles(!showAngles);
                  }}
                >
                  {t("edit.angles")}
                </button>
                <button
                  type="button"
                  class="toggle"
                  aria-pressed={showLengths}
                  onClick={() => {
                    setShowLengths(!showLengths);
                  }}
                >
                  {t("edit.lengths")}
                </button>
              </>
            )}
            <div class="segmented" role="group" aria-label={t("edit.zoom")}>
              <button
                type="button"
                aria-label={t("edit.zoomOut")}
                disabled={zoom <= MIN_ZOOM}
                onClick={() => {
                  zoomBy(1 / 1.5);
                }}
              >
                −
              </button>
              <button
                type="button"
                disabled={zoom === 1 && !view.centre}
                onClick={() => {
                  setView({ zoom: 1 });
                }}
              >
                {t("edit.zoomAll")}
              </button>
              <button
                type="button"
                aria-label={t("edit.zoomIn")}
                disabled={zoom >= MAX_ZOOM}
                onClick={() => {
                  zoomBy(1.5);
                }}
              >
                +
              </button>
            </div>
            {more && walls.length > 2 && (
              <button
                type="button"
                onClick={() => {
                  findRooms();
                }}
              >
                {t("edit.findRooms")}
              </button>
            )}
            <button
              type="button"
              class="toggle"
              aria-pressed={more}
              onClick={() => {
                setMore(!more);
                if (more && tool === "wall") {
                  setTool("room");
                  setDraft(undefined);
                }
              }}
            >
              {t("edit.moreTools")}
            </button>
          </div>
          {notClosed.length > 0 && (
            <p class="editor__note">
              {t("edit.notClosed", {
                rooms: formatList(
                  language,
                  notClosed.map((id) =>
                    localize(house.apartment.rooms.find((r) => r.id === id)?.name ?? id, language),
                  ),
                ),
              })}
            </p>
          )}

          {nearlyRight.length > 0 && (
            <div class="editor__gaps">
              <p>{t("edit.nearlyRight", { count: nearlyRight.length })}</p>
              <button type="button" onClick={squareAll}>
                {t("edit.squareAll")}
              </button>
            </div>
          )}

          {gaps.length > 0 && (
            <div class="editor__gaps">
              <p>{t("edit.gaps", { count: gaps.length })}</p>
              <button type="button" onClick={closeAllGaps}>
                {t("edit.closeGaps")}
              </button>
              <details>
                <summary>{t("edit.gapList")}</summary>
                <ol>
                  {gaps.map((g, i) => (
                    <li key={`${g.wallId}-${g.point.x},${g.point.y}`}>
                      {Number.isFinite(g.distance)
                        ? t("edit.gapItem", {
                            n: i + 1,
                            wall: wallNameById(g.wallId),
                            distance: metres(g.distance),
                          })
                        : t("edit.gapItemAlone", { n: i + 1, wall: wallNameById(g.wallId) })}
                    </li>
                  ))}
                </ol>
              </details>
            </div>
          )}

          {walls.length === 0 && !plot && (rooms.length > 0 || outline.length > 2) && (
            <div class="editor__start">
              <p>{t("edit.empty")}</p>
              {rooms.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    commit(wallsFromRooms(house, floor.id), t("edit.saidFromRooms"));
                  }}
                >
                  {t("edit.fromRooms")}
                </button>
              )}
              {outline.length > 2 && (
                <button
                  type="button"
                  onClick={() => {
                    commit(wallsFromOutline(house, floor.id, outline), t("edit.saidFromOutline"));
                  }}
                >
                  {t("edit.fromOutline")}
                </button>
              )}
            </div>
          )}

          <div class="editor__work">
            <div class="editor__canvas" ref={canvas}>
              <svg
                ref={svg}
                class={`editor__plan editor__plan--${tool}`}
                viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.depth}`}
                role="img"
                aria-label={t("edit.planLabel", { floor: floorName, count: walls.length })}
                aria-describedby="editor-hint"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={(event) => {
                  stopPress();
                  fingers.current.delete(event.pointerId);
                  pinch.current = undefined;
                  pan.current = undefined;
                  setDrag(undefined);
                  setPreview(undefined);
                }}
                onContextMenu={(event) => {
                  const target = pointedAt(event);
                  if (!target) return;
                  event.preventDefault();
                  stopPress();
                  openProperties(target.kind, target.id, { x: event.clientX, y: event.clientY });
                }}
                onWheel={(event) => {
                  event.preventDefault();
                  zoomBy(event.deltaY < 0 ? 1.2 : 1 / 1.2, toPlan(event));
                }}
              >
                {outline.length > 2 && (
                  <polygon
                    class="editor__outline"
                    points={outline.map((p) => `${p.x},${p.y}`).join(" ")}
                  />
                )}
                {rooms.map((room) => (
                  <g key={room.id}>
                    <polygon
                      class={`editor__room editor__room--${room.use ?? "other"}${
                        room.id === selectedRoom ? " editor__room--selected" : ""
                      }`}
                      data-room={room.id}
                      points={roomOutline(room)
                        .map((p) => `${p.x},${p.y}`)
                        .join(" ")}
                    />
                    <text
                      class="editor__room-name"
                      x={room.area.x + room.area.width / 2}
                      y={room.area.y + room.area.depth / 2}
                      font-size={label(40)}
                    >
                      {localize(room.name, language)}
                    </text>
                    {room.id === selectedRoom && (
                      <text
                        class="editor__room-size"
                        x={room.area.x + room.area.width / 2}
                        y={room.area.y + room.area.depth / 2 + label(28)}
                        font-size={label(45)}
                      >
                        {t("edit.roomSize", {
                          width: number(room.area.width),
                          depth: number(room.area.depth),
                        })}
                      </text>
                    )}
                  </g>
                ))}
                {walls.map((wall) => (
                  <g key={wall.id}>
                    <line
                      class={`editor__wall${wall.id === selected ? " editor__wall--selected" : ""}`}
                      x1={wall.start.x}
                      y1={wall.start.y}
                      x2={wall.end.x}
                      y2={wall.end.y}
                      stroke-width={Math.max(wall.thickness ?? 0, 0.08)}
                    />
                    {/* A wide, invisible line so a finger finds the wall. */}
                    <line
                      class="editor__hit"
                      data-wall={wall.id}
                      x1={wall.start.x}
                      y1={wall.start.y}
                      x2={wall.end.x}
                      y2={wall.end.y}
                    />
                  </g>
                ))}
                {openingsOnFloor(shown, floor.id).map((o) => (
                  <g key={o.id}>
                    <Swing opening={o} />
                    <line
                      class={`editor__opening editor__opening--${o.kind}${
                        o.id === selectedOpening ? " editor__opening--selected" : ""
                      }`}
                      x1={o.start.x}
                      y1={o.start.y}
                      x2={o.end.x}
                      y2={o.end.y}
                    />
                    {(tool === "select" || !draft) && (
                      <line
                        class="editor__hit editor__hit--opening"
                        data-opening={o.id}
                        x1={o.start.x}
                        y1={o.start.y}
                        x2={o.end.x}
                        y2={o.end.y}
                      />
                    )}
                  </g>
                ))}
                {showAngles &&
                  angles.map((a) => (
                    <Angle
                      key={`angle-${a.point.x},${a.point.y}`}
                      angle={a}
                      size={
                        label(45) +
                        Math.max(
                          ...a.wallIds.map(
                            (id) => (walls.find((w) => w.id === id)?.thickness ?? 0) / 2,
                          ),
                        )
                      }
                      font={label(55)}
                      number={number}
                    />
                  ))}
                {showLengths &&
                  walls.map((wall) => {
                    const length = wallLength(wall);
                    // The chosen room says its size in the middle; its handles sit on its walls.
                    if (length < 0.3 || (selectedRoom && wall.roomIds.includes(selectedRoom)))
                      return null;
                    const dx = (wall.end.x - wall.start.x) / length;
                    const dy = (wall.end.y - wall.start.y) / length;
                    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
                    if (angle >= 90) angle -= 180;
                    if (angle < -90) angle += 180;
                    // Beside the wall, on the side its normal points to.
                    const off = (wall.thickness ?? 0) / 2 + label(50);
                    const x = (wall.start.x + wall.end.x) / 2 - dy * off;
                    const y = (wall.start.y + wall.end.y) / 2 + dx * off;
                    return (
                      <text
                        key={`len-${wall.id}`}
                        class="editor__length"
                        x={x}
                        y={y}
                        font-size={label(45)}
                        stroke-width={label(300)}
                        transform={`rotate(${angle} ${x} ${y})`}
                      >
                        {number(length)}
                      </text>
                    );
                  })}
                {tool === "select" &&
                  corners.map((c) => (
                    <line
                      key={`${c.point.x},${c.point.y}`}
                      class={`editor__corner${
                        selectedWall && c.wallIds.includes(selectedWall.id)
                          ? " editor__corner--selected"
                          : ""
                      }`}
                      data-corner={`${c.point.x},${c.point.y}`}
                      x1={c.point.x}
                      y1={c.point.y}
                      x2={c.point.x}
                      y2={c.point.y}
                    />
                  ))}
                {draft && tool === "room" && (
                  <>
                    <rect
                      class="editor__draft editor__draft--room"
                      x={Math.min(draft.start.x, draft.current.point.x)}
                      y={Math.min(draft.start.y, draft.current.point.y)}
                      width={Math.abs(draft.current.point.x - draft.start.x)}
                      height={Math.abs(draft.current.point.y - draft.start.y)}
                    />
                    <text
                      class="editor__measure"
                      x={(draft.start.x + draft.current.point.x) / 2}
                      y={(draft.start.y + draft.current.point.y) / 2}
                      font-size={label(30)}
                    >
                      {t("edit.roomSize", {
                        width: number(Math.abs(draft.current.point.x - draft.start.x)),
                        depth: number(Math.abs(draft.current.point.y - draft.start.y)),
                      })}
                    </text>
                    {draft.current.kind !== "none" && (
                      <circle
                        class="editor__snap"
                        cx={draft.current.point.x}
                        cy={draft.current.point.y}
                        r={label(60)}
                      />
                    )}
                  </>
                )}
                {draft && tool !== "room" && (
                  <>
                    <line
                      class="editor__draft"
                      x1={draft.start.x}
                      y1={draft.start.y}
                      x2={draft.current.point.x}
                      y2={draft.current.point.y}
                    />
                    <text
                      class="editor__measure"
                      x={(draft.start.x + draft.current.point.x) / 2}
                      y={(draft.start.y + draft.current.point.y) / 2}
                      font-size={label(30)}
                    >
                      {metres(distance(draft.start, draft.current.point))}
                    </text>
                    {draft.current.kind !== "none" && (
                      <circle
                        class="editor__snap"
                        cx={draft.current.point.x}
                        cy={draft.current.point.y}
                        r={label(60)}
                      />
                    )}
                  </>
                )}
                {gaps.map((g, i) => (
                  <g key={`gap-${g.wallId}-${g.point.x},${g.point.y}`} class="editor__gap">
                    <circle cx={g.point.x} cy={g.point.y} r={label(40)} />
                    <text x={g.point.x + label(30)} y={g.point.y - label(30)} font-size={label(40)}>
                      {i + 1}
                    </text>
                  </g>
                ))}
                {(() => {
                  const room = rooms.find((r) => r.id === selectedRoom);
                  if (!room) return null;
                  const { x, y, width, depth } = room.area;
                  const size = label(28);
                  const at: Record<RoomEdge, Point> = {
                    north: { x: x + width / 2, y },
                    east: { x: x + width, y: y + depth / 2 },
                    south: { x: x + width / 2, y: y + depth },
                    west: { x, y: y + depth / 2 },
                  };
                  return ROOM_EDGES.map((edge) => {
                    const p = at[edge];
                    const long = edge === "north" || edge === "south";
                    return (
                      <rect
                        key={`edge-${edge}`}
                        class={`editor__edge editor__edge--${long ? "ns" : "ew"}`}
                        data-edge={edge}
                        x={p.x - (long ? size : size / 2)}
                        y={p.y - (long ? size / 2 : size)}
                        width={long ? size * 2 : size}
                        height={long ? size : size * 2}
                        rx={size / 2}
                      />
                    );
                  });
                })()}
              </svg>
              {properties && (
                <Properties
                  house={house}
                  target={properties}
                  language={language}
                  wallName={wallName}
                  t={t}
                  number={number}
                  onChange={commit}
                  onSay={setSaid}
                  onSplit={() => {
                    split();
                    setProperties(undefined);
                  }}
                  onDeleteWall={() => {
                    remove();
                    setProperties(undefined);
                  }}
                  onRoomSize={resizeRoom}
                  onRoomMove={moveRoomBy}
                  onOpenOpening={(openingId) => {
                    setSelectedOpening(openingId);
                    setProperties({ ...properties, kind: "opening", id: openingId });
                  }}
                  onClose={() => {
                    setProperties(undefined);
                  }}
                />
              )}
              <p class="editor__hint" id="editor-hint">
                {hint}
                {snapWords && ` ${t(snapWords)}`}
              </p>
            </div>

            <aside class="editor__side" aria-label={t("edit.side")}>
              <h2>{t("edit.walls", { count: walls.length })}</h2>
              <RoomByNumbers
                corners={cornerPoints}
                use={roomUse}
                useKey={USE_KEY}
                t={t}
                number={number}
                onUse={setRoomUse}
                onAdd={finishRoom}
              />
              {more && (
                <WallByNumbers
                  corners={cornerPoints}
                  start={startCorner}
                  t={t}
                  number={number}
                  onStart={setStartCorner}
                  onAdd={(from, to) => {
                    const { house: next, wallId } = addWall(house, {
                      floorId: floor.id,
                      start: from,
                      end: to,
                    });
                    if (!wallId) {
                      setSaid(t("edit.saidTooShort"));
                      return;
                    }
                    commit(next, t("edit.saidAdded", { length: metres(distance(from, to)) }));
                    setSelected(wallId);
                    const after = wallCorners(next, floor.id).findIndex(
                      (c) => distance(c.point, to) < 0.01,
                    );
                    setStartCorner(Math.max(0, after));
                  }}
                />
              )}
              {walls.length > 0 && <p class="editor__keys">{t("edit.keys")}</p>}
              <ul class="editor__list">
                {walls.map((wall) => (
                  <li key={wall.id}>
                    <button
                      type="button"
                      aria-pressed={wall.id === selected}
                      onClick={() => {
                        if (armed) {
                          const { house: next, openingId } = addOpeningToWall(
                            house,
                            wall.id,
                            armed,
                          );
                          placed(openingId ? { house: next, openingId, wall } : undefined, armed);
                          return;
                        }
                        setSelected(wall.id === selected ? undefined : wall.id);
                      }}
                      onKeyDown={(event) => {
                        if (wall.id === selected) onWallKey(event);
                      }}
                      onContextMenu={(event) => {
                        // The menu key or Shift+F10: properties at the wall on the plan.
                        event.preventDefault();
                        openProperties(
                          "wall",
                          wall.id,
                          toScreen({
                            x: (wall.start.x + wall.end.x) / 2,
                            y: (wall.start.y + wall.end.y) / 2,
                          }),
                        );
                      }}
                    >
                      {wallName(wall)}
                    </button>
                  </li>
                ))}
              </ul>
              {selectedWall && (
                <WallPanel
                  key={`${selectedWall.id}-${wallLength(selectedWall)}`}
                  wall={selectedWall}
                  name={wallName(selectedWall)}
                  t={t}
                  number={number}
                  onLength={(length, keep) => {
                    const next = setWallLength(house, selectedWall.id, length, keep);
                    if (next === house) setSaid(t("edit.saidCannotLength"));
                    else commit(next, t("edit.saidLength", { length: metres(length) }));
                  }}
                  onMove={(by, words) => {
                    moveSelected(by, words);
                  }}
                  onSplit={split}
                  onDelete={remove}
                />
              )}
              {selectedWall && (
                <OpeningsPanel
                  house={house}
                  wall={selectedWall}
                  selected={selectedOpening}
                  t={t}
                  number={number}
                  onSelect={setSelectedOpening}
                  onChange={commit}
                  onSay={setSaid}
                />
              )}
              {rooms.length > 0 && (
                <RoomNames
                  rooms={rooms}
                  selected={selectedRoom}
                  onChoose={(roomId) => {
                    const room = rooms.find((r) => r.id === roomId);
                    if (!room) return;
                    openProperties(
                      "room",
                      roomId,
                      toScreen({
                        x: room.area.x + room.area.width / 2,
                        y: room.area.y + room.area.depth / 2,
                      }),
                    );
                  }}
                  useKey={USE_KEY}
                  onUse={setRoomUseOf}
                  language={language}
                  t={t}
                  onRemove={(roomId) => {
                    const room = rooms.find((r) => r.id === roomId);
                    const name = room ? localize(room.name, language) : roomId;
                    const result = removeRoom(house, roomId);
                    if (result.devices.length > 0) {
                      setSaid(t("edit.saidRoomHasDevices", { name, count: result.devices.length }));
                      return;
                    }
                    setNotClosed(notClosed.filter((id) => id !== roomId));
                    commit(result.house, t("edit.saidRoomRemoved", { name }));
                  }}
                  onRename={(roomId, name) => {
                    commit(renameRoom(house, roomId, name), t("edit.saidRenamed", { name }));
                  }}
                />
              )}
              <PlanFile
                house={house}
                floorId={floor.id}
                t={t}
                onSay={setSaid}
                onLoad={(next) => {
                  commit(next, t("edit.saidLoaded"));
                  setFloorId(floorsTopDown(next).at(-1)?.id ?? "");
                  setSelected(undefined);
                  setNotClosed([]);
                  setView({ zoom: 1 });
                }}
              />
              <OpenPlan3D
                house={house}
                language={language}
                t={t}
                newName={newName}
                onSay={setSaid}
                onLoad={(next, said) => {
                  changedIn.current = "openplan3d";
                  commit(next, said);
                  setSelected(undefined);
                  setSelectedRoom(undefined);
                  setNotClosed([]);
                }}
              />
              <Laserlog house={house} floorId={floor.id} language={language} t={t} />
            </aside>
          </div>
          <p role="status" class="visually-hidden">
            {said}
          </p>
        </div>
      </Workspace>
    </>
  );
}

function WallPanel({
  wall,
  name,
  t,
  number,
  onLength,
  onMove,
  onSplit,
  onDelete,
}: {
  wall: Wall;
  name: string;
  t: Translate;
  number: (n: number) => string;
  onLength: (length: number, keep: "start" | "end") => void;
  onMove: (by: Point, words: string) => void;
  onSplit: () => void;
  onDelete: () => void;
}) {
  const [length, setLength] = useState(number(wallLength(wall)));
  const [keep, setKeep] = useState<"start" | "end">("start");
  const [startName, endName] = endNames(wall);
  const parsed = Number(length.replace(",", ".").trim());
  const valid = Number.isFinite(parsed) && parsed >= MIN_WALL;

  return (
    <section class="editor__panel" aria-label={name}>
      <h3>{name}</h3>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) onLength(parsed, keep);
        }}
      >
        <label>
          {t("edit.length")}
          <input
            inputMode="decimal"
            value={length}
            aria-invalid={!valid}
            onInput={(event) => {
              setLength(event.currentTarget.value);
            }}
          />
        </label>
        <fieldset>
          <legend>{t("edit.keep")}</legend>
          {(startName === "edit.east" || startName === "edit.south"
            ? (["end", "start"] as const)
            : (["start", "end"] as const)
          ).map((end) => (
            <label key={end}>
              <input
                type="radio"
                name="keep"
                checked={keep === end}
                onChange={() => {
                  setKeep(end);
                }}
              />
              {t("edit.keepEnd", { end: t(end === "start" ? startName : endName) })}
            </label>
          ))}
        </fieldset>
        <button type="submit" disabled={!valid}>
          {t("edit.setLength")}
        </button>
      </form>
      <div class="editor__move" role="group" aria-label={t("edit.move")}>
        {(
          [
            [{ x: 0, y: -STEP }, "edit.north"],
            [{ x: -STEP, y: 0 }, "edit.west"],
            [{ x: STEP, y: 0 }, "edit.east"],
            [{ x: 0, y: STEP }, "edit.south"],
          ] as const
        ).map(([by, key]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              onMove(by, t(key));
            }}
          >
            {t("edit.moveTo", { way: t(key) })}
          </button>
        ))}
      </div>
      <div class="toolbar">
        <button type="button" onClick={onSplit}>
          {t("edit.split")}
        </button>
        <button type="button" class="editor__delete" onClick={onDelete}>
          {t("edit.delete")}
        </button>
      </div>
    </section>
  );
}

/** The leaf of a door or window standing open, and the arc it sweeps (#165). */
function Swing({ opening }: { opening: Parameters<typeof openingSwing>[0] }) {
  const swing = openingSwing(opening);
  if (!swing) return null;
  const { hinge, closed, open } = swing;
  const r = Math.hypot(open.x - hinge.x, open.y - hinge.y);
  const v1 = { x: open.x - hinge.x, y: open.y - hinge.y };
  const v2 = { x: closed.x - hinge.x, y: closed.y - hinge.y };
  const sweep = v1.x * v2.y - v1.y * v2.x > 0 ? 1 : 0;
  return (
    <g class={`editor__swing editor__swing--${opening.kind}`}>
      <line x1={hinge.x} y1={hinge.y} x2={open.x} y2={open.y} />
      <path d={`M ${open.x} ${open.y} A ${r} ${r} 0 0 ${sweep} ${closed.x} ${closed.y}`} />
    </g>
  );
}

/**
 * The angle at a corner: a small square for a right angle, else an arc with
 * its degrees, marked when it is nearly but not quite right.
 */
function Angle({
  angle,
  size,
  font,
  number,
}: {
  angle: ReturnType<typeof cornerAngles>[number];
  size: number;
  font: number;
  number: (n: number) => string;
}) {
  const { point: c, along, degrees } = angle;
  const [a, b] = along;
  const off = Math.abs(degrees - 90);
  if (off <= RIGHT_ANGLE_TOLERANCE) {
    const p = (k: number, m: number) =>
      `${c.x + (a.x * k + b.x * m) * size},${c.y + (a.y * k + b.y * m) * size}`;
    return (
      <polyline
        class="editor__angle editor__angle--right"
        points={`${p(1, 0)} ${p(1, 1)} ${p(0, 1)}`}
      />
    );
  }
  const r = size * 1.3;
  const sweep = a.x * b.y - a.y * b.x > 0 ? 1 : 0;
  const mid = { x: a.x + b.x, y: a.y + b.y };
  const m = Math.hypot(mid.x, mid.y) || 1;
  const nearly = off <= 15;
  return (
    <g class={`editor__angle${nearly ? " editor__angle--off" : ""}`}>
      <path
        d={`M ${c.x + a.x * r} ${c.y + a.y * r} A ${r} ${r} 0 0 ${sweep} ${c.x + b.x * r} ${c.y + b.y * r}`}
      />
      <text x={c.x + (mid.x / m) * r * 2} y={c.y + (mid.y / m) * r * 2} font-size={font}>
        {`${number(degrees)}°`}
      </text>
    </g>
  );
}
