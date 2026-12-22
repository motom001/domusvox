import { createDemoHouse } from "@domusvox/demo-house";
import { roomOutline, type DeviceStates, type House } from "@domusvox/core";
import { uuidFor } from "@domusvox/openplan3d";
import { describe, expect, it } from "vitest";
import {
  DAYLIGHT,
  insidePoint,
  OVERLAY_COLORS,
  openPlanIds,
  roomAtTap,
  viewOverlay,
  viewStates,
} from "./openplan-view.ts";

const house: House = createDemoHouse();
const attached = house.household.devices.find(
  (d) => d.attachedTo && partKind(d.attachedTo) === "opening",
);
function partKind(id: string) {
  if (house.apartment.openings?.some((o) => o.id === id)) return "opening";
  if (house.apartment.furniture?.some((f) => f.id === id)) return "furniture";
  return undefined;
}

describe("openPlan3D view of the hallway tablet (#298)", () => {
  it("names an opening by its own id and by the id the handover gave it", () => {
    const opening = house.apartment.openings?.[0];
    expect(opening).toBeDefined();
    if (!opening) return;
    expect(openPlanIds(house, opening.id)).toEqual([
      opening.id,
      uuidFor(`${opening.kind}:${opening.id}`),
    ]);
    expect(openPlanIds(house, "unknown")).toEqual(["unknown"]);
  });

  it("sends open windows and doors under both ids", () => {
    expect(attached?.attachedTo).toBeDefined();
    if (!attached?.attachedTo) return;
    const states: DeviceStates = new Map([
      [attached.id, { kind: "contact", open: true, tilted: true }],
    ]);
    const message = viewStates(house, states, undefined);
    for (const id of openPlanIds(house, attached.attachedTo)) {
      expect(message.openings[id]).toEqual({ open: true, tilted: true });
    }
  });

  it("sends a light without a lamp by its place in cm, with its floor", () => {
    const light = house.household.devices.find((d) => d.kind === "light" && !d.attachedTo);
    expect(light).toBeDefined();
    if (!light) return;
    const message = viewStates(
      house,
      new Map([[light.id, { kind: "light", on: true }]]),
      undefined,
    );
    const sent = message.lights[light.id];
    expect(sent?.on).toBe(true);
    const room = house.apartment.rooms.find((r) => r.id === light.roomId);
    const level = house.building.floors.find((f) => f.id === room?.floorId)?.level;
    expect(sent?.floor).toBe(level);
    // Back from cm, the point lies in the light's room.
    expect(sent?.at && roomAtTap(house, { level: level ?? 0, at: sent.at }, undefined)).toBe(
      light.roomId,
    );
  });

  it("sends a shutter on its window, as far open as it is now (#436)", () => {
    // The demo house keeps its shutters apart from the windows; here one sits on its window.
    const found = house.household.devices.find((d) => d.id === "bedroom-shutter");
    expect(found).toBeDefined();
    if (!found) return;
    const shutter = { ...found, attachedTo: "bedroom-window-opening" };
    const withShutter: House = {
      ...house,
      household: {
        devices: house.household.devices.map((d) => (d.id === shutter.id ? shutter : d)),
      },
    };
    const message = viewStates(
      withShutter,
      new Map([[shutter.id, { kind: "cover", position: 30.4, moving: "closing" }]]),
      undefined,
    );
    for (const id of openPlanIds(withShutter, shutter.attachedTo))
      expect(message.shutters[id]).toBe(30);
    expect(viewStates(house, new Map(), undefined).shutters).toEqual({});
  });

  it("sends a ringing doorbell above its door, or at its place (#264)", () => {
    const door = house.apartment.openings?.find((o) => o.kind === "door");
    const room = house.apartment.rooms[0];
    expect(door && room).toBeTruthy();
    if (!door || !room) return;
    const bell = {
      id: "front-bell",
      roomId: room.id,
      kind: "doorbell" as const,
      name: "Front door",
      attachedTo: door.id,
    };
    const loose = { id: "side-bell", roomId: room.id, kind: "doorbell" as const, name: "Side" };
    const withBells: House = {
      ...house,
      household: { devices: [...house.household.devices, bell, loose] },
    };
    const message = viewStates(
      withBells,
      new Map([
        [bell.id, { kind: "doorbell", ringing: true }],
        [loose.id, { kind: "doorbell", ringing: true }],
      ]),
      undefined,
    );
    for (const id of openPlanIds(withBells, door.id))
      expect(message.alerts[id]).toEqual({ kind: "doorbell" });
    expect(message.alerts[loose.id]?.at).toBeDefined();
    // A bell that stopped ringing is no longer sent.
    expect(
      viewStates(withBells, new Map([[bell.id, { kind: "doorbell", ringing: false }]]), undefined)
        .alerts,
    ).toEqual({});
  });

  it("sends a talking intercom with its own signal, and names each bell in words (#585)", () => {
    const room = house.apartment.rooms[0];
    if (!room) throw new Error("no room");
    const gate = {
      id: "gate-bell",
      roomId: room.id,
      kind: "doorbell" as const,
      name: "Garden gate",
    };
    const door = {
      id: "door-bell",
      roomId: room.id,
      kind: "doorbell" as const,
      name: "Front door",
    };
    const withBells: House = {
      ...house,
      household: { devices: [...house.household.devices, gate, door] },
    };
    const message = viewStates(
      withBells,
      new Map([
        [gate.id, { kind: "doorbell", ringing: true, talking: true }],
        [door.id, { kind: "doorbell", ringing: true }],
      ]),
      undefined,
      undefined,
      (device, signal) => `${device.id === "gate-bell" ? "Garden gate" : "Front door"}: ${signal}`,
    );
    expect(message.alerts[gate.id]).toMatchObject({
      kind: "doorbell",
      signal: "talking",
      label: "Garden gate: talking",
    });
    expect(message.alerts[door.id]).toMatchObject({
      kind: "doorbell",
      label: "Front door: ringing",
    });
    expect(message.alerts[door.id]?.signal).toBeUndefined();
    // A talk that goes on after the ring has ended is still shown.
    expect(
      viewStates(
        withBells,
        new Map([[gate.id, { kind: "doorbell", ringing: false, talking: true }]]),
        undefined,
      ).alerts[gate.id]?.signal,
    ).toBe("talking");
  });

  it("sends the sun as compass angles", () => {
    const message = viewStates(house, new Map(), undefined, { azimuth: 181.234, altitude: 30.06 });
    expect(message.sun).toEqual({ azimuth: 181.2, elevation: 30.1 });
    expect(viewStates(house, new Map(), undefined).sun).toBeUndefined();
  });

  it("keeps the sun up by day while the sun layer is off", () => {
    expect(viewStates(house, new Map(), undefined, DAYLIGHT).sun).toEqual({
      azimuth: 245,
      elevation: 49,
    });
  });

  it("finds the room of a tap on a plan that was laid straight", () => {
    const room = house.apartment.rooms[0];
    expect(room).toBeDefined();
    if (!room) return;
    const outline = roomOutline(room);
    const middle = {
      x: outline.reduce((s, p) => s + p.x, 0) / outline.length,
      y: outline.reduce((s, p) => s + p.y, 0) / outline.length,
    };
    const turn = { angle: 0.3, pivot: { x: 2, y: 3 } };
    const c = Math.cos(turn.angle);
    const s = Math.sin(turn.angle);
    const straight = {
      x: ((middle.x - 2) * c - (middle.y - 3) * s + 2) * 100,
      y: ((middle.x - 2) * s + (middle.y - 3) * c + 3) * 100,
    };
    const level = house.building.floors.find((f) => f.id === room.floorId)?.level ?? 0;
    expect(roomAtTap(house, { level, at: straight }, turn)).toBe(room.id);
    expect(roomAtTap(house, { level: level + 7, at: straight }, turn)).toBeUndefined();
  });

  it("draws nothing over the house while no layer is on", () => {
    const overlay = viewOverlay(house, new Map(), undefined, {
      air: false,
      sunny: [],
      language: "de",
    });
    expect(overlay).toMatchObject({ kind: "overlay", rooms: [], arrows: [], labels: [] });
  });

  it("colours the sunny rooms, each found again by its point", () => {
    const room = house.apartment.rooms[0];
    expect(room).toBeDefined();
    if (!room) return;
    const overlay = viewOverlay(house, new Map(), undefined, {
      air: false,
      sunny: [room.id, "gone"],
      language: "de",
    });
    expect(overlay.rooms).toHaveLength(1);
    const [sent] = overlay.rooms;
    expect(sent?.color).toBe(OVERLAY_COLORS.sunny);
    const level = house.building.floors.find((f) => f.id === room.floorId)?.level ?? 0;
    expect(sent && roomAtTap(house, { level, at: sent.at }, undefined)).toBe(room.id);
  });

  it("with the air layer, colours aired rooms, points where air comes in and shows the climate", () => {
    const window = house.apartment.openings?.find(
      (o) => o.kind === "window" && o.roomIds.length === 1,
    );
    const contact = house.household.devices.find((d) => d.attachedTo === window?.id);
    const thermometer = house.household.devices.find((d) => d.kind === "temperature");
    expect(window && contact).toBeTruthy();
    if (!window || !contact) return;
    expect(thermometer).toBeDefined();
    const states: DeviceStates = new Map([
      [contact.id, { kind: "contact", open: true }],
      ...(thermometer ? [[thermometer.id, { kind: "temperature", celsius: 21.46 }] as const] : []),
    ]);
    const overlay = viewOverlay(house, states, undefined, {
      air: true,
      sunny: house.apartment.rooms.map((r) => r.id),
      language: "de",
    });
    const roomId = window.roomIds[0] ?? "";
    const room = house.apartment.rooms.find((r) => r.id === roomId);
    const level = house.building.floors.find((f) => f.id === room?.floorId)?.level ?? 0;
    const coloured = overlay.rooms.find(
      (r) => roomAtTap(house, { level, at: r.at }, undefined) === roomId,
    );
    expect([OVERLAY_COLORS.aired, OVERLAY_COLORS.cross]).toContain(coloured?.color);
    expect(overlay.arrows.length).toBeGreaterThan(0);
    // The arrow ends inside the room: air comes in.
    const arrow = overlay.arrows[0];
    expect(arrow && roomAtTap(house, { level, at: arrow.to }, undefined)).toBe(roomId);
    expect(overlay.labels.map((l) => l.text)).toContain("21,5 °C");
  });

  it("finds a point inside an L-shaped room", () => {
    const room = {
      ...house.apartment.rooms[0],
      outline: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 1 },
        { x: 1, y: 1 },
        { x: 1, y: 4 },
        { x: 0, y: 4 },
      ],
    } as House["apartment"]["rooms"][number];
    const p = insidePoint(room);
    expect(p.x).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(1);
  });
});
