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
import type { RoomPlanImport, ScanRoom, Side } from "@domusvox/roomplan";
import { useState } from "preact/hooks";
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

const pts = (points: readonly Point[]) => points.map((p) => `${p.x},${p.y}`).join(" ");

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
  const [rescanId, setRescanId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey | undefined>();
  const [note, setNote] = useState<string | undefined>();
  const [history, setHistory] = useState<readonly House[]>([]);
  const [neighbourId, setNeighbourId] = useState<string | undefined>();
  const [side, setSide] = useState<Side>("right");
  const [quarterTurns, setQuarterTurns] = useState(0);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | undefined>();

  const rooms = roomsOnFloor(house, floorId);
  const roomName = (id: string) => {
    const room = house.apartment.rooms.find((r) => r.id === id);
    return room ? localize(room.name, language) : id;
  };
  const area = (points: readonly Point[]) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(
      Math.abs(
        points.reduce((sum, p, i) => {
          const q = points[(i + 1) % points.length] ?? p;
          return sum + p.x * q.y - q.x * p.y;
        }, 0),
      ) / 2,
    );

  function apply(next: House, message: string) {
    setHistory((h) => [...h, house]);
    onChange(next);
    setPending(undefined);
    setRescanId(undefined);
    setNote(message);
  }

  async function read(file: File) {
    setBusy(true);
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
        setProblem(
          code === "no-room"
            ? "scan.errorNoRoom"
            : code === "compressed"
              ? "scan.errorCompressed"
              : code === "not-usd"
                ? "scan.errorNotUsd"
                : "setup.rooms.errorOther",
        );
        return;
      }
      if (rescanId) {
        const first = scan.rooms[0];
        if (!first) return;
        const { house: next, changes } = roomplan.rescanRoom(house, rescanId, first);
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
      setBusy(false);
    }
  }

  async function addAll(scan: RoomPlanImport) {
    const { addScan } = await import("@domusvox/roomplan");
    const next = addScan(house, scan, { floorId });
    const added = next.apartment.rooms.slice(house.apartment.rooms.length);
    apply(
      next,
      t("setup.rooms.added", {
        names: formatList(
          language,
          added.map((r) => localize(r.name, language)),
        ),
      }),
    );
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
    apply(next, t("setup.rooms.added", { names: localize(roomName, language) }));
  }

  function addDrawn(typed: string, rect: Rect) {
    const roomName = typed || t("setup.rooms.newRoom");
    const room = { id: freeId(house, slug(roomName)), floorId, name: roomName, area: rect };
    apply(
      { ...house, apartment: { ...house.apartment, rooms: [...house.apartment.rooms, room] } },
      t("setup.rooms.added", { names: roomName }),
    );
  }

  const single = pending && !pending.rescan && pending.scan.rooms.length === 1;
  const scanRoom = pending?.scan.rooms[0];
  const neighbour =
    neighbourId && rooms.some((r) => r.id === neighbourId) ? neighbourId : undefined;

  const walls = wallsOnFloor(house, floorId);
  const openings = openingsOnFloor(house, floorId);
  const outlines = rooms.map((r) => ({ room: r, outline: roomOutline(r) }));
  const box = outlines.length > 0 ? boundingRect(outlines.flatMap((o) => o.outline)) : undefined;

  return (
    <section class="setup__rooms" aria-labelledby="setup-rooms">
      <h3 id="setup-rooms">{t("setup.rooms.heading")}</h3>
      <p class="setup__hint">
        {t("setup.rooms.intro")} <a href="./scan-check.html">{t("setup.toScanCheck")}</a>
      </p>

      {floorIds.length > 1 && (
        <label class="setup__field">
          <span>{t("setup.rooms.floor")}</span>
          <select
            value={floorId}
            onChange={(event) => {
              setFloorId(event.currentTarget.value);
              setPending(undefined);
              setRescanId(undefined);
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
        <span>
          {rescanId
            ? t("setup.rooms.fileRescan", { room: roomName(rescanId) })
            : t("setup.rooms.file")}
        </span>
        <input
          type="file"
          accept=".usdz,.usda,.usdc,.usd,.glb,.gltf,.zip,model/vnd.usdz+zip,model/gltf-binary,model/gltf+json,application/zip"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void read(file);
          }}
        />
      </label>
      {rescanId && !pending && (
        <button
          type="button"
          class="toggle"
          onClick={() => {
            setRescanId(undefined);
          }}
        >
          {t("setup.rooms.discard")}
        </button>
      )}

      <div role="status" class="setup__status">
        {busy && <p>{t("setup.rooms.reading")}</p>}
        {problem && <p class="setup__error">{t(problem)}</p>}
        {note && <p class="setup__success">{note}</p>}
      </div>

      {pending?.rescan && rescanId && (
        <div class="setup__choices">
          <p>{t("setup.rooms.rescanChanges", { room: roomName(rescanId) })}</p>
          <ul>
            {pending.rescan.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div class="setup__actions">
            <button
              type="button"
              class="setup__primary"
              onClick={() => {
                const rescan = pending.rescan;
                if (rescan) {
                  apply(rescan.house, t("setup.rooms.rescanned", { room: roomName(rescanId) }));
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
                setRescanId(undefined);
              }}
            >
              {t("setup.rooms.discard")}
            </button>
          </div>
        </div>
      )}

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

      {box && (
        <svg
          class="setup__plan"
          viewBox={`${box.x - 0.4} ${box.y - 0.4} ${box.width + 0.8} ${box.depth + 0.8}`}
          aria-hidden="true"
        >
          {outlines.map(({ room, outline }) => (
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
          {openings.map((o) => (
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

      <h4>{t("setup.rooms.list")}</h4>
      {rooms.length === 0 ? (
        <p class="setup__hint">{t("setup.rooms.none")}</p>
      ) : (
        <ul class="setup__room-list">
          {outlines.map(({ room, outline }) => {
            const own = openings.filter((o) => o.roomIds.includes(room.id));
            const count = (kind: string) => own.filter((o) => o.kind === kind).length;
            const label = localize(room.name, language);
            return (
              <li key={room.id}>
                <span>
                  {label}:{" "}
                  {t("setup.rooms.summary", {
                    area: area(outline),
                    doors: t("setup.rooms.doors", { count: count("door") }),
                    windows: t("setup.rooms.windows", { count: count("window") }),
                  })}
                </span>
                <span class="setup__actions">
                  <button
                    type="button"
                    class="toggle"
                    onClick={() => {
                      setRescanId(room.id);
                      setPending(undefined);
                      setNote(undefined);
                    }}
                  >
                    {t("setup.rooms.rescan", { room: label })}
                  </button>
                  <button
                    type="button"
                    class="toggle"
                    onClick={() => {
                      setRenaming({ id: room.id, name: label });
                    }}
                  >
                    {t("setup.rooms.rename", { room: label })}
                  </button>
                  <button
                    type="button"
                    class="toggle"
                    onClick={() => {
                      apply(withoutRoom(house, room.id), t("setup.rooms.removed", { room: label }));
                    }}
                  >
                    {t("setup.rooms.remove", { room: label })}
                  </button>
                </span>
                {renaming?.id === room.id && (
                  <span class="setup__actions">
                    <label class="setup__field setup__field--wide">
                      <span>{t("setup.rooms.newName", { room: label })}</span>
                      <input
                        type="text"
                        value={renaming.name}
                        onInput={(event) => {
                          setRenaming({ id: room.id, name: event.currentTarget.value });
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      class="setup__primary"
                      disabled={!renaming.name.trim()}
                      onClick={() => {
                        const newName = renaming.name.trim();
                        setRenaming(undefined);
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
                        );
                      }}
                    >
                      {t("setup.rooms.save")}
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {history.length > 0 && (
        <button
          type="button"
          class="toggle setup__undo"
          onClick={() => {
            const previous = history.at(-1);
            if (!previous) return;
            setHistory((h) => h.slice(0, -1));
            onChange(previous);
            setNote(t("setup.rooms.undone"));
          }}
        >
          {t("setup.rooms.undo")}
        </button>
      )}
    </section>
  );
}
