import {
  boundingRect,
  localize,
  roomOutline,
  roomsOnFloor,
  openingsOnFloor,
  wallsOnFloor,
  type House,
  type LocalizedName,
  type Point,
  type Rect,
} from "@domusvox/core";
import type { Fit, NewOpening, RoomPlanImport, ScanRoom, Side } from "@domusvox/roomplan";
import { Fragment } from "preact";
import { useState } from "preact/hooks";
import { Icon } from "../components/Icon.tsx";
import { AddOpening } from "./AddOpening.tsx";
import { DrawRooms } from "./DrawRooms.tsx";
import { formatList, type Language, type MessageKey, type Translate } from "../i18n/index.ts";

const SIDES: readonly Side[] = ["left", "right", "above", "below"];
const SIDE_KEY: Record<Side, MessageKey> = {
  left: "setup.rooms.sideLeft",
  right: "setup.rooms.sideRight",
  above: "setup.rooms.sideAbove",
  below: "setup.rooms.sideBelow",
};

interface Pending {
  readonly fileName: string;
  readonly scan: RoomPlanImport;
  /** For a rescan: the result and what changed, waiting for the person's yes. */
  readonly rescan?: { readonly house: House; readonly lines: readonly string[] };
}

/** Where a note or problem is shown: by the file picker, the drawing, under the list, or in a room's row. */
type Place = "scan" | "draw" | "list" | "fit" | "report" | { readonly roomId: string };

const at = (place: Place | undefined, where: Place) =>
  place !== undefined &&
  (typeof place === "string" || typeof where === "string"
    ? place === where
    : place.roomId === where.roomId);

const SCAN_FILES =
  ".usdz,.usda,.usdc,.usd,.glb,.gltf,.zip,model/vnd.usdz+zip,model/gltf-binary,model/gltf+json,application/zip";

const REPORT_FILES = ".csv,.zip,text/csv,application/zip";

const pts = (points: readonly Point[]) => points.map((p) => `${p.x},${p.y}`).join(" ");

/** Steps for moving the rooms by hand, in metres, as seen on the plan (north up). */
const MOVE_STEP = 0.25;
const MOVES: readonly { key: MessageKey; offset: Point }[] = [
  { key: "setup.rooms.moveNorth", offset: { x: 0, y: -MOVE_STEP } },
  { key: "setup.rooms.moveSouth", offset: { x: 0, y: MOVE_STEP } },
  { key: "setup.rooms.moveWest", offset: { x: -MOVE_STEP, y: 0 } },
  { key: "setup.rooms.moveEast", offset: { x: MOVE_STEP, y: 0 } },
];

/** A room id that is not used yet in the house, e.g. "kitchen" or "kitchen-2". */
function freeId(house: House, base: string): string {
  const taken = new Set([
    ...house.apartment.rooms.map((r) => r.id),
    ...(house.apartment.walls ?? []).map((w) => w.id),
    ...(house.apartment.openings ?? []).map((o) => o.id),
    ...house.household.devices.map((d) => d.id),
  ]);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** An id from a room name, e.g. "Living room" becomes "living-room". */
function slug(name: string): string {
  const id = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return id || "room";
}

/** Removes a room; walls and openings it shared stay for the other room. */
function withoutRoom(house: House, roomId: string): House {
  const others = <T extends { roomIds: readonly string[] }>(parts: readonly T[] = []) =>
    parts
      .map((p) => ({ ...p, roomIds: p.roomIds.filter((id) => id !== roomId) }))
      .filter((p) => p.roomIds.length > 0);
  return {
    ...house,
    apartment: {
      ...house.apartment,
      rooms: house.apartment.rooms.filter((r) => r.id !== roomId),
      walls: others(house.apartment.walls),
      openings: others(house.apartment.openings),
      ...(house.apartment.furniture && {
        furniture: house.apartment.furniture.filter((f) => f.roomId !== roomId),
      }),
    },
    household: {
      ...house.household,
      devices: house.household.devices.filter((d) => d.roomId !== roomId),
    },
  };
}

/**
 * The rooms step: room scans from an iPhone app (RoomPlan, USDZ) become rooms
 * of the house. A whole flat comes in at once; a single room is placed by
 * naming its neighbour and side, so no drawing is needed (Z6). Each room can
 * be scanned again (U3). The scan is read on this device and never sent.
 */
export function RoomsStep({
  t,
  language,
  house,
  onChange,
}: {
  t: Translate;
  language: Language;
  house: House;
  onChange: (house: House) => void;
}) {
  const floorIds = house.apartment.floorIds ?? house.building.floors.map((f) => f.id);
  const [floorId, setFloorId] = useState(floorIds[0] ?? "");
  const [pending, setPending] = useState<Pending | undefined>();
  const [busy, setBusy] = useState<Place | undefined>();
  const [problem, setProblem] = useState<{ key: MessageKey; at: Place } | undefined>();
  // Feedback is shown where the person acted (a room's row, the drawing, the list).
  const [note, setNote] = useState<{ text: string; at: Place } | undefined>();
  const [history, setHistory] = useState<readonly House[]>([]);
  const [neighbourId, setNeighbourId] = useState<string | undefined>();
  const [side, setSide] = useState<Side>("right");
  const [quarterTurns, setQuarterTurns] = useState(0);
  const [name, setName] = useState("");
  /** The room whose row is open for changes, with the name being typed. */
  /** The ways to fit the floor into the house outline, and the one shown. */
  const [fitting, setFitting] = useState<
    { readonly base: House; readonly fits: readonly Fit[]; readonly index: number } | undefined
  >();
  /** Outside walls aligned with the house outline, waiting for the person's yes. */
  const [proposal, setProposal] = useState<
    | { readonly house: House; readonly lines: readonly string[]; readonly changed: boolean }
    | undefined
  >();
  const [editing, setEditing] = useState<{ id: string; name: string } | undefined>();
  /** The scan app's report compared with the plan: sentences, and how far the compass says the plan is turned. */
  const [report, setReport] = useState<
    { readonly lines: readonly string[]; readonly off?: number } | undefined
  >();

  const rooms = roomsOnFloor(house, floorId);
  const area = (points: readonly Point[]) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(
      Math.abs(
        points.reduce((sum, p, i) => {
          const q = points[(i + 1) % points.length] ?? p;
          return sum + p.x * q.y - q.x * p.y;
        }, 0),
      ) / 2,
    );

  function apply(next: House, text: string, where: Place) {
    setProposal(undefined);
    setReport(undefined);
    setHistory((h) => [...h, house]);
    onChange(next);
    setPending(undefined);
    setEditing(undefined);
    setNote({ text, at: where });
  }

  /** Reads a scan file: to add rooms, or (with a room id) as the new scan of that room. */
  async function read(file: File, rescanOf?: string) {
    const where: Place = rescanOf ? { roomId: rescanOf } : "scan";
    setBusy(where);
    setProblem(undefined);
    setNote(undefined);
    setPending(undefined);
    try {
      // Loaded on demand: the USD parser is only needed when a scan is chosen.
      const roomplan = await import("@domusvox/roomplan");
      let scan: RoomPlanImport;
      try {
        scan = roomplan.importRoomPlan(new Uint8Array(await file.arrayBuffer()));
      } catch (error) {
        const code = error instanceof roomplan.RoomPlanImportError ? error.code : undefined;
        setProblem({
          key:
            code === "no-room"
              ? "scan.errorNoRoom"
              : code === "compressed"
                ? "scan.errorCompressed"
                : code === "not-usd"
                  ? "scan.errorNotUsd"
                  : "setup.rooms.errorOther",
          at: where,
        });
        return;
      }
      if (rescanOf) {
        const first = scan.rooms[0];
        if (!first) return;
        const { house: next, changes } = roomplan.rescanRoom(house, rescanOf, first);
        setPending({
          fileName: file.name,
          scan,
          rescan: { house: next, lines: roomplan.describeRescan(changes, language) },
        });
        return;
      }
      const only = scan.rooms[0];
      const label = only?.label ? roomplan.ROOM_LABEL_NAMES[only.label] : undefined;
      setName(label ? localize(label, language) : "");
      setNeighbourId(rooms.at(-1)?.id);
      setQuarterTurns(0);
      setPending({ fileName: file.name, scan });
    } finally {
      setBusy(undefined);
    }
  }

  async function addAll(scan: RoomPlanImport) {
    const roomplan = await import("@domusvox/roomplan");
    const next = roomplan.addScan(house, scan, { floorId });
    const added = next.apartment.rooms.slice(house.apartment.rooms.length);
    const text = t("setup.rooms.added", {
      names: formatList(
        language,
        added.map((r) => localize(r.name, language)),
      ),
    });
    // The first rooms on a floor go straight into the house outline, if there is one.
    const fitted = rooms.length === 0 ? fitFloor(roomplan, next, 0) : undefined;
    apply(fitted ?? next, fitted ? `${text} ${t("setup.rooms.fitted")}` : text, "scan");
  }

  /** Fits the floor of `base` into the house outline, the `index`-th best way. */
  function fitFloor(
    roomplan: typeof import("@domusvox/roomplan"),
    base: House,
    index: number,
  ): House | undefined {
    const target = roomplan.houseTarget(base, floorId);
    if (!target) return undefined;
    const fits = roomplan.fitToOutline(roomplan.floorInput(base, floorId), target);
    const fit = fits[index % Math.max(fits.length, 1)];
    if (!fit) return undefined;
    setFitting({ base, fits, index: index % fits.length });
    return roomplan.transformFloor(base, floorId, fit.transform);
  }

  async function fitAgain(next: boolean) {
    const roomplan = await import("@domusvox/roomplan");
    const base = next && fitting ? fitting.base : house;
    const fitted = fitFloor(roomplan, base, next && fitting ? fitting.index + 1 : 0);
    if (fitted) apply(fitted, t("setup.rooms.fitted"), "fit");
  }

  /** Proposes outside walls that follow the house outline; shown before it is applied. */
  async function proposeOuterWalls() {
    const { alignOuterWalls, describeOuterWalls } = await import("@domusvox/roomplan");
    const { house: next, changes } = alignOuterWalls(house, floorId);
    setProposal({
      house: next,
      lines: describeOuterWalls(changes, language),
      changed: next !== house,
    });
  }

  /** Reads the scan app's report (CSV or the floor plan zip) and compares it with the plan. */
  async function readReport(file: File) {
    setBusy("report");
    setProblem(undefined);
    setNote(undefined);
    setReport(undefined);
    try {
      const roomplan = await import("@domusvox/roomplan");
      try {
        // Only the compass and the areas are taken; the file itself is not kept.
        const parsed = roomplan.readScanReport(new Uint8Array(await file.arrayBuffer()));
        const comparison = roomplan.compareWithReport(house, floorId, parsed, language);
        const compass = comparison.compass;
        setReport({
          lines: roomplan.describeReport(comparison, language),
          ...(compass?.state === "turned" ? { off: compass.off } : {}),
        });
      } catch {
        setProblem({ key: "setup.rooms.reportError", at: "report" });
      }
    } finally {
      setBusy(undefined);
    }
  }

  /** Turns the floor the way the compass says and fits it into the outline again. */
  async function turnByCompass(off: number) {
    const roomplan = await import("@domusvox/roomplan");
    const target = roomplan.houseTarget(house, floorId);
    if (!target) return;
    const fits = roomplan.fitToOutline(roomplan.floorInput(house, floorId), target);
    const left = (fit: Fit) => {
      const d = ((((off + (fit.transform.angle * 180) / Math.PI) % 360) + 540) % 360) - 180;
      return Math.abs(d);
    };
    const best = fits.reduce((b, f, i) => (left(f) < left(fits[b] ?? f) ? i : b), 0);
    const fitted = fitFloor(roomplan, house, best);
    if (fitted) {
      setReport(undefined);
      apply(fitted, t("setup.rooms.reportTurned"), "report");
    }
  }

  /** Adds a window, door or opening to a room, by side and width. */
  async function addOpeningTo(roomId: string, label: string, input: NewOpening) {
    const { addOpening } = await import("@domusvox/roomplan");
    const result = addOpening(house, roomId, input);
    if ("problem" in result) {
      setNote(undefined);
      setProblem({
        key:
          result.problem === "too-wide"
            ? "setup.rooms.openingTooWide"
            : "setup.rooms.openingNoSide",
        at: { roomId },
      });
      return;
    }
    setProblem(undefined);
    const added: Record<NewOpening["kind"], MessageKey> = {
      window: "setup.rooms.windowAdded",
      door: "setup.rooms.doorAdded",
      opening: "setup.rooms.openingAdded",
    };
    apply(result.house, t(added[input.kind], { room: label }), { roomId });
    // The row stays open for the next window or door.
    setEditing({ id: roomId, name: label });
  }

  async function moveFloor(offset: Point) {
    const { transformFloor } = await import("@domusvox/roomplan");
    apply(transformFloor(house, floorId, { angle: 0, offset }), t("setup.rooms.moved"), "fit");
  }

  async function addNextTo(scan: ScanRoom, neighbour: string) {
    const { addRoomNextTo, ROOM_LABEL_NAMES } = await import("@domusvox/roomplan");
    const label = scan.label ? ROOM_LABEL_NAMES[scan.label] : undefined;
    const typed = name.trim();
    const roomName: LocalizedName =
      label && typed === localize(label, language) ? label : typed || t("setup.rooms.newRoom");
    const roomId = freeId(house, scan.label ?? "room");
    const next = addRoomNextTo(house, scan, {
      floorId,
      roomId,
      name: roomName,
      neighbourId: neighbour,
      side,
      quarterTurns,
    });
    apply(next, t("setup.rooms.added", { names: localize(roomName, language) }), "scan");
  }

  function addDrawn(typed: string, rect: Rect) {
    const roomName = typed || t("setup.rooms.newRoom");
    const room = { id: freeId(house, slug(roomName)), floorId, name: roomName, area: rect };
    apply(
      { ...house, apartment: { ...house.apartment, rooms: [...house.apartment.rooms, room] } },
      t("setup.rooms.added", { names: roomName }),
      "draw",
    );
  }

  const single = pending && !pending.rescan && pending.scan.rooms.length === 1;
  const scanRoom = pending?.scan.rooms[0];
  const neighbour =
    neighbourId && rooms.some((r) => r.id === neighbourId) ? neighbourId : undefined;

  // The plan shows a proposal while it waits for the person's yes.
  const shown = proposal?.house ?? house;
  const walls = wallsOnFloor(shown, floorId);
  const openings = openingsOnFloor(house, floorId);
  const outlines = rooms.map((r) => ({ room: r, outline: roomOutline(r) }));
  const planOutlines = roomsOnFloor(shown, floorId).map((r) => ({
    room: r,
    outline: roomOutline(r),
  }));
  const planOpenings = openingsOnFloor(shown, floorId);
  const shell = house.building.site?.outline;
  const box =
    outlines.length > 0
      ? boundingRect([...outlines.flatMap((o) => o.outline), ...(shell ?? [])])
      : undefined;

  /** Reading, problem and note for one place; a live region, so it is announced. */
  const status = (where: Place) => (
    <div role="status" class="setup__status">
      {at(busy, where) && <p>{t("setup.rooms.reading")}</p>}
      {at(problem?.at, where) && problem && <p class="setup__error">{t(problem.key)}</p>}
      {at(note?.at, where) && note && <p class="setup__success">{note.text}</p>}
    </div>
  );

  return (
    <section class="setup__rooms" aria-labelledby="setup-rooms">
      <h3 id="setup-rooms">{t("setup.rooms.heading")}</h3>
      <p class="setup__hint">{t("setup.rooms.intro")}</p>

      {floorIds.length > 1 && (
        <label class="setup__field">
          <span>{t("setup.rooms.floor")}</span>
          <select
            value={floorId}
            onChange={(event) => {
              setFloorId(event.currentTarget.value);
              setFitting(undefined);
              setProposal(undefined);
              setPending(undefined);
              setEditing(undefined);
            }}
          >
            {house.building.floors
              .filter((f) => floorIds.includes(f.id))
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {localize(f.name, language)}
                </option>
              ))}
          </select>
        </label>
      )}

      <label class="setup__file">
        <span>{t("setup.rooms.file")}</span>
        <input
          type="file"
          accept={SCAN_FILES}
          disabled={busy !== undefined}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void read(file);
          }}
        />
      </label>
      {status("scan")}

      {pending && !pending.rescan && (
        <div class="setup__choices">
          <p>
            {t("setup.rooms.found", { count: pending.scan.rooms.length, file: pending.fileName })}
          </p>
          {single && scanRoom && rooms.length > 0 ? (
            <>
              <label class="setup__field setup__field--wide">
                <span>{t("setup.rooms.name")}</span>
                <input
                  type="text"
                  value={name}
                  onInput={(event) => {
                    setName(event.currentTarget.value);
                  }}
                />
              </label>
              <label class="setup__field">
                <span>{t("setup.rooms.neighbour")}</span>
                <select
                  value={neighbour}
                  onChange={(event) => {
                    setNeighbourId(event.currentTarget.value);
                  }}
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {localize(r.name, language)}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset class="setup__choices">
                <legend>{t("setup.rooms.side")}</legend>
                {SIDES.map((s) => (
                  <label key={s} class="setup__choice">
                    <input
                      type="radio"
                      name="setup-rooms-side"
                      checked={side === s}
                      onChange={() => {
                        setSide(s);
                      }}
                    />
                    <span>{t(SIDE_KEY[s])}</span>
                  </label>
                ))}
              </fieldset>
              <p class="setup__actions">
                <button
                  type="button"
                  class="toggle"
                  onClick={() => {
                    setQuarterTurns((q) => (q + 1) % 4);
                  }}
                >
                  {t("setup.rooms.turn")}
                </button>
                <span>{t("setup.rooms.turned", { degrees: quarterTurns * 90 })}</span>
              </p>
              <button
                type="button"
                class="setup__primary"
                disabled={!neighbour}
                onClick={() => {
                  if (neighbour) void addNextTo(scanRoom, neighbour);
                }}
              >
                {t("setup.rooms.addRoom")}
              </button>
            </>
          ) : (
            <button
              type="button"
              class="setup__primary"
              onClick={() => {
                void addAll(pending.scan);
              }}
            >
              {t("setup.rooms.addAll")}
            </button>
          )}
        </div>
      )}

      <DrawRooms t={t} language={language} rooms={rooms} onAdd={addDrawn} />
      {status("draw")}

      {box && (
        <svg
          class="setup__plan"
          viewBox={`${box.x - 0.4} ${box.y - 0.4} ${box.width + 0.8} ${box.depth + 0.8}`}
          aria-hidden="true"
        >
          {shell && <polygon points={pts(shell)} class="setup__plan-house" />}
          {planOutlines.map(({ room, outline }) => (
            <polygon key={room.id} points={pts(outline)} class="setup__plan-room" />
          ))}
          {walls.map((w) => (
            <line
              key={w.id}
              x1={w.start.x}
              y1={w.start.y}
              x2={w.end.x}
              y2={w.end.y}
              class="setup__plan-wall"
            />
          ))}
          {planOpenings.map((o) => (
            <line
              key={o.id}
              x1={o.start.x}
              y1={o.start.y}
              x2={o.end.x}
              y2={o.end.y}
              class={`setup__plan-opening setup__plan-opening--${o.kind}`}
            />
          ))}
        </svg>
      )}

      {shell && rooms.length > 0 && (
        <fieldset class="setup__choices">
          <legend>{t("setup.rooms.fitHeading")}</legend>
          <p class="setup__hint">{t("setup.rooms.fitHint")}</p>
          <p class="setup__actions">
            <button
              type="button"
              class="toggle"
              onClick={() => {
                void fitAgain(false);
              }}
            >
              {t("setup.rooms.fit")}
            </button>
            {fitting && fitting.fits.length > 1 && (
              <button
                type="button"
                class="toggle"
                onClick={() => {
                  void fitAgain(true);
                }}
              >
                {t("setup.rooms.fitNext")}
              </button>
            )}
          </p>
          {proposal ? (
            <div class="setup__choices" aria-live="polite">
              <p>{t("setup.rooms.outerProposal")}</p>
              <ul>
                {proposal.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p class="setup__actions">
                {proposal.changed && (
                  <button
                    type="button"
                    class="setup__primary"
                    onClick={() => {
                      apply(proposal.house, t("setup.rooms.outerApplied"), "fit");
                    }}
                  >
                    {t("setup.rooms.confirm")}
                  </button>
                )}
                <button
                  type="button"
                  class="toggle"
                  onClick={() => {
                    setProposal(undefined);
                  }}
                >
                  {proposal.changed ? t("setup.rooms.discard") : t("setup.rooms.close")}
                </button>
              </p>
            </div>
          ) : (
            <p class="setup__actions">
              <button
                type="button"
                class="toggle"
                onClick={() => {
                  void proposeOuterWalls();
                }}
              >
                {t("setup.rooms.outer")}
              </button>
            </p>
          )}
          <p class="setup__actions">
            {MOVES.map((m) => (
              <button
                key={m.key}
                type="button"
                class="toggle"
                onClick={() => {
                  void moveFloor(m.offset);
                }}
              >
                {t(m.key)}
              </button>
            ))}
          </p>
          {status("fit")}
        </fieldset>
      )}

      {rooms.length > 0 && (
        <fieldset class="setup__choices">
          <legend>{t("setup.rooms.reportHeading")}</legend>
          <p class="setup__hint">{t("setup.rooms.reportHint")}</p>
          <label class="setup__field">
            <span>{t("setup.rooms.reportFile")}</span>
            <input
              type="file"
              accept={REPORT_FILES}
              onChange={(event) => {
                const input = event.currentTarget;
                const file = input.files?.[0];
                input.value = "";
                if (file) void readReport(file);
              }}
            />
          </label>
          {report && (
            <div aria-live="polite">
              <ul>
                {report.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {report.off !== undefined && shell && (
                <p class="setup__actions">
                  <button
                    type="button"
                    class="toggle"
                    onClick={() => {
                      if (report.off !== undefined) void turnByCompass(report.off);
                    }}
                  >
                    {t("setup.rooms.reportTurn")}
                  </button>
                </p>
              )}
            </div>
          )}
          {status("report")}
        </fieldset>
      )}

      {rooms.length === 0 ? (
        <>
          <h4>{t("setup.rooms.list")}</h4>
          <p class="setup__hint">{t("setup.rooms.none")}</p>
        </>
      ) : (
        <div class="setup__table-wrap">
          <table class="setup__table">
            <caption>{t("setup.rooms.list")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("setup.rooms.colRoom")}</th>
                <th scope="col" class="setup__num">
                  {t("setup.rooms.colArea")}
                </th>
                <th scope="col" class="setup__num">
                  {t("setup.rooms.colDoors")}
                </th>
                <th scope="col" class="setup__num">
                  {t("setup.rooms.colWindows")}
                </th>
                <th scope="col">
                  <span class="visually-hidden">{t("setup.rooms.colActions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {outlines.map(({ room, outline }) => {
                const own = openings.filter((o) => o.roomIds.includes(room.id));
                const count = (kind: string) => own.filter((o) => o.kind === kind).length;
                const label = localize(room.name, language);
                const open = editing?.id === room.id;
                const panelId = `setup-room-${room.id}`;
                return (
                  <Fragment key={room.id}>
                    <tr>
                      <th scope="row">
                        {label}
                        {/* Always present, so the note is announced when it appears. */}
                        <span role="status" class="setup__row-note">
                          {!open && at(note?.at, { roomId: room.id }) && note ? note.text : ""}
                        </span>
                      </th>
                      <td class="setup__num">
                        {t("setup.rooms.areaValue", { area: area(outline) })}
                      </td>
                      <td class="setup__num" data-label={t("setup.rooms.colDoors")}>
                        {count("door")}
                      </td>
                      <td class="setup__num" data-label={t("setup.rooms.colWindows")}>
                        {count("window")}
                      </td>
                      <td class="setup__row-actions">
                        {/* One button per row; what it can do opens right below the room. */}
                        <button
                          type="button"
                          class="toggle setup__row-action"
                          aria-expanded={open}
                          aria-controls={open ? panelId : undefined}
                          aria-label={t("setup.rooms.editRoom", { room: label })}
                          onClick={() => {
                            setEditing(open ? undefined : { id: room.id, name: label });
                            setPending(undefined);
                            setProblem(undefined);
                            setNote(undefined);
                          }}
                        >
                          <Icon name="edit" />
                          <span>{t("setup.rooms.edit")}</span>
                        </button>
                      </td>
                    </tr>
                    {editing?.id === room.id && (
                      <tr class="setup__row-panel" id={panelId}>
                        <td colSpan={5}>
                          <div class="setup__actions">
                            <label class="setup__field setup__field--wide">
                              <span>{t("setup.rooms.newName", { room: label })}</span>
                              <input
                                type="text"
                                value={editing.name}
                                onInput={(event) => {
                                  setEditing({ id: room.id, name: event.currentTarget.value });
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              class="toggle"
                              disabled={!editing.name.trim() || editing.name.trim() === label}
                              onClick={() => {
                                const newName = editing.name.trim();
                                apply(
                                  {
                                    ...house,
                                    apartment: {
                                      ...house.apartment,
                                      rooms: house.apartment.rooms.map((r) =>
                                        r.id === room.id ? { ...r, name: newName } : r,
                                      ),
                                    },
                                  },
                                  t("setup.rooms.renamed", { room: newName }),
                                  { roomId: room.id },
                                );
                              }}
                            >
                              {t("setup.rooms.save")}
                            </button>
                          </div>
                          {pending?.rescan ? (
                            <div class="setup__choices">
                              <p>{t("setup.rooms.rescanChanges", { room: label })}</p>
                              <ul>
                                {pending.rescan.lines.map((line) => (
                                  <li key={line}>{line}</li>
                                ))}
                              </ul>
                              <p class="setup__actions">
                                <button
                                  type="button"
                                  class="setup__primary"
                                  onClick={() => {
                                    const rescan = pending.rescan;
                                    if (rescan) {
                                      apply(
                                        rescan.house,
                                        t("setup.rooms.rescanned", { room: label }),
                                        { roomId: room.id },
                                      );
                                    }
                                  }}
                                >
                                  {t("setup.rooms.confirm")}
                                </button>
                                <button
                                  type="button"
                                  class="toggle"
                                  onClick={() => {
                                    setPending(undefined);
                                  }}
                                >
                                  {t("setup.rooms.discard")}
                                </button>
                              </p>
                            </div>
                          ) : (
                            <label class="setup__file">
                              <span>{t("setup.rooms.fileRescan", { room: label })}</span>
                              <input
                                type="file"
                                accept={SCAN_FILES}
                                disabled={busy !== undefined}
                                onChange={(event) => {
                                  const file = event.currentTarget.files?.[0];
                                  event.currentTarget.value = "";
                                  if (file) void read(file, room.id);
                                }}
                              />
                            </label>
                          )}
                          <AddOpening
                            t={t}
                            room={label}
                            onAdd={(input) => {
                              void addOpeningTo(room.id, label, input);
                            }}
                          />
                          {status({ roomId: room.id })}
                          <p class="setup__actions">
                            <button
                              type="button"
                              class="toggle"
                              onClick={() => {
                                apply(
                                  withoutRoom(house, room.id),
                                  t("setup.rooms.removed", { room: label }),
                                  "list",
                                );
                              }}
                            >
                              {t("setup.rooms.removeRoom", { room: label })}
                            </button>
                            <button
                              type="button"
                              class="toggle"
                              onClick={() => {
                                setEditing(undefined);
                                setPending(undefined);
                                setProblem(undefined);
                              }}
                            >
                              {t("setup.rooms.close")}
                            </button>
                          </p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {status("list")}
      {history.length > 0 && (
        <button
          type="button"
          class="toggle setup__undo"
          onClick={() => {
            const previous = history.at(-1);
            if (!previous) return;
            setHistory((h) => h.slice(0, -1));
            onChange(previous);
            setNote({ text: t("setup.rooms.undone"), at: "list" });
          }}
        >
          {t("setup.rooms.undo")}
        </button>
      )}
    </section>
  );
}
