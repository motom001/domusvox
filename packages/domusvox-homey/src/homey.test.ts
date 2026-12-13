import { createDemoHouse } from "@domusvox/demo-house";
import { parseHouse, takesCommand, type House } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import devicesJson from "./fixtures/devices.json" with { type: "json" };
import zonesJson from "./fixtures/zones.json" with { type: "json" };
import {
  batteryOf,
  bridge,
  domusvoxId,
  kindOf,
  normalizeName,
  picturePathOf,
  placeDevice,
  isSetpointSensor,
  placeInHouse,
  stateOf,
  suggestedRoom,
  useOfName,
  writeFor,
  zonePath,
  type HomeyDevice,
  type HomeyZone,
} from "./homey.ts";

const devices = Object.values(devicesJson) as HomeyDevice[];
const zones = new Map(Object.values(zonesJson as Record<string, HomeyZone>).map((z) => [z.id, z]));
const byName = (name: string) => {
  const d = devices.find((x) => x.name === name);
  if (!d) throw new Error(name);
  return d;
};

describe("camera pictures in Homey (#438)", () => {
  it("come from the device's first image, on the Homey itself", () => {
    const camera = byName("Driveway camera");
    expect(picturePathOf(camera)).toBe("/api/image/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00901");
    expect(bridge([camera], zones)[0]?.picture).toBe("still");
    expect(picturePathOf({ ...camera, images: [] })).toBeUndefined();
    expect(bridge([{ ...camera, images: null }], zones)[0]?.picture).toBeUndefined();
    // A full address elsewhere is never asked for; the image id is used instead.
    expect(
      picturePathOf({
        ...camera,
        images: [{ id: "x", imageObj: { id: "abc-1", url: "http://elsewhere.example/x" } }],
      }),
    ).toBe("/api/image/abc-1");
    expect(
      picturePathOf({ ...camera, images: [{ id: "../manager", imageObj: null }] }),
    ).toBeUndefined();
  });
});

describe("Homey devices in DomusVox terms", () => {
  it("knows lights, contacts, gates, shutters, temperatures and cameras", () => {
    expect(kindOf(byName("Kitchen light"))).toBe("light");
    expect(kindOf(byName("Kitchen window"))).toBe("window");
    expect(kindOf(byName("Front door"))).toBe("door");
    expect(kindOf(byName("Garage door"))).toBe("gate");
    expect(kindOf(byName("Living room shutter"))).toBe("shutter");
    expect(kindOf(byName("Living room climate"))).toBe("temperature");
    expect(kindOf(byName("Floor lamp"))).toBe("light");
    expect(kindOf(byName("Driveway camera"))).toBe("camera");
    // A plug that is no lamp is a smart plug (#230).
    expect(kindOf(byName("Washing machine plug"))).toBe("plug");
  });

  it("shows devices of a kind it does not know, neutrally (#194)", () => {
    const light = byName("Kitchen light");
    const vacuum = { ...light, class: "vacuumcleaner", capabilities: ["onoff", "measure_battery"] };
    expect(kindOf(vacuum)).toBe("other");
    expect(stateOf({ ...vacuum, capabilitiesObj: { onoff: { value: true } } }, "other")).toEqual({
      kind: "other",
      on: true,
    });
    expect(
      stateOf({ ...vacuum, capabilities: ["measure_battery"], capabilitiesObj: {} }, "other"),
    ).toEqual({
      kind: "other",
    });
    // A device that reports nothing stays out.
    expect(kindOf({ ...light, class: "other", capabilities: [] })).toBeUndefined();
  });

  it("leaves out the DomusVox app's own devices (#535)", () => {
    const light = byName("Kitchen light");
    expect(kindOf({ ...light, driverId: "homey:app:de.domusvox:room" })).toBeUndefined();
    expect(kindOf({ ...light, ownerUri: "homey:app:de.domusvox" })).toBeUndefined();
    expect(kindOf({ ...light, driverId: "homey:app:de.domusvox.other:x" })).toBe("light");
    expect(kindOf({ ...light, driverId: "homey:app:com.athom.hue:bulb" })).toBe("light");
  });

  it("reads door and gate from German names too", () => {
    const contact = (name: string): HomeyDevice => ({
      id: "x",
      name,
      zone: "z",
      class: "sensor",
      capabilities: ["alarm_contact"],
    });
    expect(kindOf(contact("Haustür"))).toBe("door");
    expect(kindOf(contact("Terrassentuer"))).toBe("door");
    expect(kindOf(contact("Hoftor"))).toBe("gate");
    expect(kindOf(contact("Fenster Bad"))).toBe("window");
  });

  it("turns capability values into states and never guesses", () => {
    expect(stateOf(byName("Kitchen light"), "light")).toEqual({ kind: "light", on: true });
    expect(stateOf(byName("Kitchen window"), "window")).toEqual({ kind: "contact", open: true });
    expect(stateOf(byName("Front door"), "door")).toEqual({ kind: "contact", open: false });
    expect(stateOf(byName("Garage door"), "gate")).toEqual({ kind: "contact", open: false });
    expect(stateOf(byName("Living room shutter"), "shutter")).toEqual({
      kind: "cover",
      position: 25,
    });
    expect(stateOf(byName("Living room climate"), "temperature")).toEqual({
      kind: "temperature",
      celsius: 21.4,
    });
    expect(stateOf(byName("Hallway light"), "light")).toEqual({ kind: "unavailable" });
  });

  it("turns commands into capability writes", () => {
    const light = byName("Kitchen light");
    const shutter = byName("Living room shutter");
    expect(writeFor({ deviceId: domusvoxId(light.id), action: "turn_off" }, light)).toEqual({
      homeyId: light.id,
      capability: "onoff",
      value: false,
    });
    expect(
      writeFor(
        { deviceId: domusvoxId(shutter.id), action: "set_position", position: 140 },
        shutter,
      ),
    ).toEqual({ homeyId: shutter.id, capability: "windowcoverings_set", value: 1 });
    expect(
      writeFor({ deviceId: domusvoxId(light.id), action: "turn_on" }, shutter),
    ).toBeUndefined();
    expect(
      writeFor({ deviceId: domusvoxId(shutter.id), action: "turn_on" }, shutter),
    ).toBeUndefined();
  });

  it("follows zones up to the top", () => {
    expect(zonePath(byName("Kitchen light").zone, zones)).toEqual([
      "Kitchen",
      "Ground floor",
      "Home",
    ]);
    const loop = new Map<string, HomeyZone>([
      ["a", { id: "a", name: "A", parent: "b" }],
      ["b", { id: "b", name: "B", parent: "a" }],
    ]);
    expect(zonePath("a", loop)).toEqual(["A", "B"]);
  });

  it("bridges only what DomusVox shows, with prefixed ids", () => {
    const bridged = bridge(devices, zones);
    expect(bridged).toHaveLength(11);
    expect(bridged.every((d) => d.id.startsWith("homey-"))).toBe(true);
  });

  it("shows the humidity of a climate sensor as a device of its own (#483)", () => {
    const humidity = bridge(devices, zones).find(
      (d) => d.id === "homey-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeee00106-humidity",
    );
    expect(humidity).toMatchObject({ kind: "humidity", state: { kind: "humidity", percent: 48 } });
  });

  it("reads speakers with what they play, and plays and pauses them (#240)", () => {
    const speaker = {
      id: "spk-1",
      name: "Kitchen speaker",
      zone: null,
      class: "speaker",
      capabilities: ["speaker_playing", "speaker_track", "speaker_artist", "volume_set"],
      capabilitiesObj: {
        speaker_playing: { value: true },
        speaker_track: { value: "Evening news" },
        speaker_artist: { value: "" },
        volume_set: { value: 0.35 },
      },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(speaker)).toBe("speaker");
    expect(stateOf(speaker, "speaker")).toEqual({
      kind: "speaker",
      playing: true,
      title: "Evening news",
      volume: 35,
    });
    expect(writeFor({ deviceId: domusvoxId("spk-1"), action: "turn_off" }, speaker)).toEqual({
      homeyId: "spk-1",
      capability: "speaker_playing",
      value: false,
    });
  });

  it("reads fans with their speed (#483)", () => {
    const fan = {
      id: "fan-1",
      name: "Bathroom fan",
      zone: null,
      class: "fan",
      capabilities: ["onoff", "dim"],
      capabilitiesObj: { onoff: { value: true }, dim: { value: 0.6 } },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(fan)).toBe("fan");
    expect(stateOf(fan, "fan")).toEqual({ kind: "fan", on: true, percent: 60 });
  });

  it("reads thermostat heads and valve actuators, and sets a temperature (#479)", () => {
    const head = {
      id: "trv-1",
      name: "Radiator bedroom",
      zone: null,
      class: "thermostat",
      capabilities: ["target_temperature", "measure_temperature", "valve_position"],
      capabilitiesObj: {
        target_temperature: { value: 19 },
        measure_temperature: { value: 18.4 },
        valve_position: { value: 0.35 },
      },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(head)).toBe("thermostat");
    expect(stateOf(head, "thermostat")).toEqual({
      kind: "thermostat",
      target: 19,
      celsius: 18.4,
      demand: 35,
    });
    expect(
      writeFor({ deviceId: "homey-trv-1", action: "set_temperature", celsius: 20.5 }, head),
    ).toEqual({ homeyId: "trv-1", capability: "target_temperature", value: 20.5 });
    const valve = {
      id: "valve-3",
      name: "Loop 3",
      zone: null,
      class: "valve",
      capabilities: ["onoff"],
      capabilitiesObj: { onoff: { value: false } },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(valve)).toBe("valve");
    expect(stateOf(valve, "valve")).toEqual({ kind: "valve", open: false });
    expect(writeFor({ deviceId: "homey-valve-3", action: "turn_on" }, valve)).toEqual({
      homeyId: "valve-3",
      capability: "onoff",
      value: true,
    });
  });

  it("reads smoke and CO alarms with a low battery (#244)", () => {
    const alarm = {
      id: "smoke-1",
      name: "Hall smoke alarm",
      zone: null,
      class: "sensor",
      capabilities: ["alarm_smoke", "alarm_co", "alarm_battery"],
      capabilitiesObj: {
        alarm_smoke: { value: false },
        alarm_co: { value: true },
        alarm_battery: { value: true },
      },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(alarm)).toBe("alarm");
    expect(stateOf(alarm, "alarm")).toEqual({
      kind: "alarm",
      alarm: true,
      what: "co",
      lowBattery: true,
    });
  });

  it("reads motion sensors; a multi-sensor is a thermometer and a motion sensor (#194)", () => {
    const motion = {
      id: "pir-1",
      name: "Hallway motion",
      zone: null,
      class: "sensor",
      capabilities: ["alarm_motion", "measure_luminance"],
      capabilitiesObj: { alarm_motion: { value: true } },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(motion)).toBe("motion");
    expect(stateOf(motion, "motion")).toEqual({ kind: "motion", detected: true });
    const multi = {
      ...motion,
      capabilities: ["alarm_motion", "measure_temperature"],
      capabilitiesObj: { alarm_motion: { value: false }, measure_temperature: { value: 20.5 } },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(multi)).toBe("temperature");
    const bridged = bridge([multi], new Map());
    expect(bridged.map((d) => [d.id, d.kind])).toEqual([
      ["homey-pir-1", "temperature"],
      ["homey-pir-1-motion", "motion"],
    ]);
    expect(bridged[1]?.state).toEqual({ kind: "motion", detected: false });
  });

  it("reads a smart plug and a heater that only switches, and switches them (#230)", () => {
    const plug = {
      id: "plug-1",
      name: "Fan heater",
      zone: null,
      class: "socket",
      capabilities: ["onoff", "measure_power"],
      capabilitiesObj: { onoff: { value: true } },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(plug)).toBe("plug");
    expect(stateOf(plug, "plug")).toEqual({ kind: "plug", on: true });
    const measuring = {
      ...plug,
      capabilitiesObj: { onoff: { value: true }, measure_power: { value: 1830 } },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(stateOf(measuring, "plug")).toEqual({ kind: "plug", on: true, watts: 1830 });
    expect(writeFor({ deviceId: "homey-plug-1", action: "turn_off" }, plug)).toEqual({
      homeyId: "plug-1",
      capability: "onoff",
      value: false,
    });
    expect(kindOf({ ...plug, class: "heater" })).toBe("plug");
    expect(kindOf({ ...plug, virtualClass: "light" })).toBe("light");
  });

  it("reads an electric door lock and locks it; one with a door contact stays the door (#236)", () => {
    const lock = {
      id: "lock-1",
      name: "Front door lock",
      zone: null,
      class: "lock",
      capabilities: ["locked"],
      capabilitiesObj: { locked: { value: false } },
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(lock)).toBe("lock");
    expect(stateOf(lock, "lock")).toEqual({ kind: "lock", locked: false });
    expect(writeFor({ deviceId: "homey-lock-1", action: "turn_on" }, lock)).toEqual({
      homeyId: "lock-1",
      capability: "locked",
      value: true,
    });
    const withContact = {
      ...lock,
      capabilities: ["locked", "alarm_contact"],
    } as unknown as Parameters<typeof kindOf>[0];
    expect(kindOf(withContact)).toBe("door");
  });
});

describe("placing Homey devices in the house", () => {
  const empty = (house: House): House => ({ ...house, household: { devices: [] } });

  it("matches zone names to room names in any language", () => {
    expect(normalizeName(" Küche ")).toBe("kuche");
    const { placed, unplaced } = placeInHouse(empty(createDemoHouse()), bridge(devices, zones));
    const room = (name: string) => placed.find((d) => d.name === name)?.roomId;
    expect(room("Kitchen window")).toBe("kitchen");
    expect(room("Floor lamp")).toBe("living-room");
    expect(room("Front door")).toBe("hallway");
    expect(unplaced.map((d) => d.name).sort()).toEqual([
      "Driveway camera",
      "Garage door",
      "Washing machine plug",
    ]);
  });

  it("uses a parent zone when the device's own zone has no room", () => {
    const house = empty(createDemoHouse());
    const [first] = bridge([byName("Kitchen light")], zones);
    if (!first) throw new Error("no device");
    const moved = { ...first, zones: ["Pantry", "Küche", "Home"] };
    expect(placeInHouse(house, [moved]).placed[0]?.roomId).toBe("kitchen");
  });

  it("keeps devices the house already has", () => {
    const house = createDemoHouse();
    const [first] = bridge([byName("Kitchen light")], zones);
    if (!first) throw new Error("no device");
    const same = { ...first, id: "kitchen-light" };
    expect(placeInHouse(house, [same]).placed).toEqual([]);
  });
});

describe("placing one device by hand", () => {
  const house = (): House => ({ ...createDemoHouse(), household: { devices: [] } });
  const window = () => {
    const [d] = bridge([byName("Kitchen window")], zones);
    if (!d) throw new Error("no device");
    return d;
  };

  it("suggests the room with the zone's name", () => {
    expect(suggestedRoom(house(), window())).toBe("kitchen");
  });

  it("suggests a room of the kind the zone names, in any language", () => {
    expect(useOfName("Büro")).toBe("office");
    expect(useOfName("Living Room")).toBe("living");
    expect(useOfName("OG Bad Dusche 3")).toBe("bathroom");
    expect(useOfName("Gäste-WC")).toBe("toilet");
    expect(useOfName("Garten")).toBeUndefined();

    // Rooms named in English (as openPlan3D names them), zones in German.
    const english: House = {
      ...house(),
      building: {
        ...house().building,
        floors: [
          { id: "eg", level: 0, name: "Erdgeschoss" },
          { id: "og", level: 1, name: "1. Obergeschoss" },
        ],
      },
      apartment: {
        rooms: [
          { id: "office", floorId: "og", name: "Office", area: { x: 0, y: 0, width: 3, depth: 3 } },
          {
            id: "bath-eg",
            floorId: "eg",
            name: "Bathroom",
            area: { x: 0, y: 0, width: 2, depth: 2 },
          },
          {
            id: "bath-og",
            floorId: "og",
            name: "Bathroom",
            area: { x: 3, y: 0, width: 2, depth: 2 },
          },
          { id: "shed", floorId: "eg", name: "Schuppen", area: { x: 5, y: 0, width: 2, depth: 2 } },
        ],
      },
    };
    const lamp = {
      ...window(),
      kind: "light" as const,
      name: "Stehlampe",
      zones: ["Büro", "Home"],
    };
    expect(suggestedRoom(english, lamp)).toBe("office");
    // Two bathrooms: the floor in the zones or the device name decides, else nothing is guessed.
    const shower = { ...lamp, name: "OG Bad Dusche 3", zones: ["Badezimmer", "Home"] };
    expect(suggestedRoom(english, shower)).toBe("bath-og");
    expect(suggestedRoom(english, { ...shower, name: "Dusche" })).toBeUndefined();
    const downstairs = { ...shower, name: "Dusche", zones: ["Badezimmer", "Erdgeschoss", "Home"] };
    expect(suggestedRoom(english, downstairs)).toBe("bath-eg");
  });

  it("suggests the hallway with the front door for the zone Eingang", () => {
    // The demo house has two hallways: "Flur" with the front door and "Flur oben".
    const bell = { ...window(), kind: "doorbell" as const, name: "Klingel", zones: ["Eingang"] };
    expect(suggestedRoom(createDemoHouse(), bell)).toBe("hallway");
    expect(suggestedRoom(createDemoHouse(), { ...bell, zones: ["Entrance", "Home"] })).toBe(
      "hallway",
    );
  });

  it("never suggests a set point as a room temperature (#734)", () => {
    // Made up after a KNX heating in Home Assistant: actual and target value both
    // arrive as sensors of device class temperature in the zone of the room.
    const base = {
      id: "ha-sensor-buero-ist",
      name: "Büro Temperatur",
      kind: "temperature" as const,
      zones: ["Büro"],
      state: { kind: "temperature" as const, celsius: 21.4 },
    };
    const house = createDemoHouse();
    expect(suggestedRoom(house, base)).toBe("study");
    const setpoints = [
      { ...base, id: "ha-sensor-buero-sollwert", name: "Büro Sollwert" },
      { ...base, id: "ha-sensor-buero-soll", name: "Büro" },
      { ...base, id: "ha-sensor-office-setpoint", name: "Office set point" },
      { ...base, id: "ha-sensor-office-target-temperature", name: "Büro Ziel" },
    ];
    for (const s of setpoints) {
      expect(isSetpointSensor(s)).toBe(true);
      expect(suggestedRoom(house, s)).toBeUndefined();
    }
    // Ordinary names are no set points, and a thermostat keeps its own target.
    expect(isSetpointSensor({ ...base, name: "Kontrollraum Temperatur" })).toBe(false);
    expect(isSetpointSensor({ ...base, kind: "thermostat", name: "Büro Sollwert" })).toBe(false);
  });

  it("suggests the outdoor area for the zones Garten, Terrasse and Balkon (#614)", () => {
    const base = createDemoHouse();
    const withAreas: House = {
      ...base,
      building: {
        ...base.building,
        site: {
          outline: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 8 },
          ],
          sources: [],
          outdoor: [
            { id: "garden", kind: "garden", use: "private" },
            { id: "terrace", kind: "terrace", use: "private" },
          ],
        },
      },
    };
    const lamp = { ...window(), kind: "light" as const, name: "Lampe", zones: ["Garten", "Home"] };
    expect(suggestedRoom(withAreas, lamp)).toBe("garden");
    expect(suggestedRoom(withAreas, { ...lamp, zones: ["Terrasse hinten", "Home"] })).toBe(
      "terrace",
    );
    // No balcony on the site, and never a room for a place outside.
    expect(suggestedRoom(withAreas, { ...lamp, zones: ["Balkon", "Home"] })).toBeUndefined();
    expect(suggestedRoom(base, lamp)).toBeUndefined();
    // "Draußen" says no kind: only one area fits.
    expect(suggestedRoom(withAreas, { ...lamp, zones: ["Draußen"] })).toBeUndefined();
    const onlyGarden: House = {
      ...withAreas,
      building: {
        ...withAreas.building,
        site: {
          outline: [],
          sources: [],
          outdoor: [{ id: "garden", kind: "garden", use: "shared" }],
        },
      },
    };
    expect(suggestedRoom(onlyGarden, { ...lamp, zones: ["Draußen"] })).toBe("garden");
    expect(() => parseHouse(placeDevice(withAreas, lamp, { roomId: "garden" }))).not.toThrow();
  });

  it("puts a device into a room, onto a part, and takes it out again", () => {
    const opening = createDemoHouse().apartment.openings?.find((o) =>
      o.roomIds.includes("kitchen"),
    );
    if (!opening) throw new Error("no opening");
    let h = placeDevice(house(), window(), { roomId: "kitchen" });
    expect(h.household.devices).toEqual([
      { id: window().id, kind: "window", name: "Kitchen window", roomId: "kitchen" },
    ]);
    h = placeDevice(h, window(), { roomId: "kitchen", attachedTo: opening.id });
    expect(h.household.devices[0]?.attachedTo).toBe(opening.id);
    // Same room again keeps the part; another room drops it.
    expect(placeDevice(h, window(), { roomId: "kitchen" }).household.devices[0]?.attachedTo).toBe(
      opening.id,
    );
    expect(
      placeDevice(h, window(), { roomId: "hallway" }).household.devices[0]?.attachedTo,
    ).toBeUndefined();
    expect(() => parseHouse(h)).not.toThrow();
    expect(placeDevice(h, window(), undefined).household.devices).toEqual([]);
  });

  it("puts one lamp into a fitting: a second one takes its place (#47)", () => {
    const [light] = bridge([byName("Kitchen light")], zones);
    if (!light) throw new Error("no device");
    const other = { ...light, id: "homey-other", name: "Other lamp" };
    let h = placeDevice(house(), light, { roomId: "kitchen", attachedTo: "pendant" });
    h = placeDevice(h, other, { roomId: "kitchen", attachedTo: "pendant" });
    const byId = new Map(h.household.devices.map((d) => [d.id, d]));
    expect(byId.get("homey-other")?.attachedTo).toBe("pendant");
    expect(byId.get(light.id)?.attachedTo).toBeUndefined();
    expect(byId.get(light.id)?.roomId).toBe("kitchen");
    // A shutter and a contact may share their window: different kinds.
    const contact = { ...light, id: "homey-c", kind: "window" as const };
    const shutter = { ...light, id: "homey-s", kind: "shutter" as const };
    let w = placeDevice(house(), contact, { roomId: "kitchen", attachedTo: "win" });
    w = placeDevice(w, shutter, { roomId: "kitchen", attachedTo: "win" });
    expect(w.household.devices.map((d) => d.attachedTo)).toEqual(["win", "win"]);
  });

  it("puts a lamp into its light fitting, but never a thermometer onto anything", () => {
    const [light] = bridge([byName("Kitchen light")], zones);
    if (!light) throw new Error("no device");
    const h = placeDevice(house(), light, { roomId: "kitchen", attachedTo: "pendant" });
    expect(h.household.devices[0]?.attachedTo).toBe("pendant");
    const thermometer = { ...light, id: "homey-t", kind: "temperature" as const };
    const t = placeDevice(house(), thermometer, { roomId: "kitchen", attachedTo: "x" });
    expect(t.household.devices[0]?.attachedTo).toBeUndefined();
  });

  // #289: the house with a lamp in its fitting was refused as a whole, and Home
  // showed the demo house in its place. Whatever placing allows must stay readable.
  it("keeps the house readable with a lamp in its fitting and a shutter on its window", () => {
    const base: House = {
      ...house(),
      apartment: {
        ...house().apartment,
        furniture: [
          ...(house().apartment.furniture ?? []),
          {
            id: "kitchen-pendant",
            roomId: "kitchen",
            category: "pendantLamp",
            footprint: [
              { x: 1, y: 1 },
              { x: 1.4, y: 1 },
              { x: 1.4, y: 1.4 },
            ],
            height: 0.3,
          },
        ],
      },
    };
    const [light] = bridge([byName("Kitchen light")], zones);
    const opening = base.apartment.openings?.find(
      (o) => o.kind === "window" && o.roomIds.includes("kitchen"),
    );
    if (!light || !opening) throw new Error("no light or window");
    let h = placeDevice(base, light, { roomId: "kitchen", attachedTo: "kitchen-pendant" });
    const shutter = { ...light, id: "homey-shutter", kind: "shutter" as const };
    h = placeDevice(h, shutter, { roomId: "kitchen", attachedTo: opening.id });
    expect(h.household.devices.map((d) => d.attachedTo)).toEqual(["kitchen-pendant", opening.id]);
    expect(() => parseHouse(h)).not.toThrow();
  });
});

describe("the capability vocabulary (#435)", () => {
  it("is all Homey is asked to do", () => {
    const devices = Object.values(devicesJson as Record<string, HomeyDevice>);
    // A socket with onoff that is no lamp must not be switched as one.
    devices.push({ id: "x1", name: "Socket", zone: "z", class: "socket", capabilities: ["onoff"] });
    const actions = [
      { action: "turn_on" },
      { action: "turn_off" },
      { action: "set_position", position: 50 },
    ] as const;
    for (const device of devices) {
      const kind = kindOf(device);
      for (const command of actions) {
        const write = writeFor({ ...command, deviceId: domusvoxId(device.id) }, device);
        if (write) expect(kind && takesCommand(kind, command.action), device.name).toBe(true);
      }
    }
  });
});

describe("doorbells in Homey (#264)", () => {
  const doorbell: HomeyDevice = {
    id: "bell-1",
    name: "Front door bell",
    zone: "z",
    class: "doorbell",
    capabilities: ["alarm_generic"],
    capabilitiesObj: { alarm_generic: { value: true } },
  };

  it("ring while Homey raises their alarm, and keep their picture", () => {
    expect(kindOf(doorbell)).toBe("doorbell");
    expect(stateOf(doorbell, "doorbell")).toEqual({ kind: "doorbell", ringing: true });
    expect(
      stateOf({ ...doorbell, capabilitiesObj: { alarm_generic: { value: false } } }, "doorbell"),
    ).toEqual({ kind: "doorbell", ringing: false });
    // A doorbell with a door contact stays a door.
    expect(kindOf({ ...doorbell, capabilities: ["alarm_contact"] })).toBe("door");
    const withImage = { ...doorbell, images: [{ id: "snap", imageObj: { id: "img-1" } }] };
    expect(bridge([withImage], zones)[0]?.picture).toBe("still");
  });
});

describe("the garden in Homey (#491)", () => {
  const soil: HomeyDevice = {
    id: "soil-1",
    name: "Bed south",
    zone: "z",
    class: "sensor",
    capabilities: ["measure_moisture", "measure_temperature"],
    capabilitiesObj: { measure_moisture: { value: 34 }, measure_temperature: { value: 12.5 } },
  };
  const valve: HomeyDevice = {
    id: "valve-1",
    name: "Zone 1",
    zone: "z",
    class: "sprinkler",
    capabilities: ["onoff"],
    capabilitiesObj: { onoff: { value: true } },
  };

  it("reads soil moisture and watering valves", () => {
    expect(kindOf(soil)).toBe("soil");
    expect(stateOf(soil, "soil")).toEqual({ kind: "soil", percent: 34 });
    expect(kindOf(valve)).toBe("valve");
    expect(stateOf(valve, "valve")).toEqual({ kind: "valve", open: true });
    expect(kindOf({ ...valve, class: "watervalve" })).toBe("valve");
    // A watering controller counts the water in cubic metres; DomusVox says litres (#242).
    const counting = {
      ...valve,
      capabilities: ["onoff", "meter_water"],
      capabilitiesObj: { onoff: { value: false }, meter_water: { value: 1.2504 } },
    };
    expect(stateOf(counting, "valve")).toEqual({ kind: "valve", open: false, litres: 1250 });
    expect(writeFor({ deviceId: domusvoxId(valve.id), action: "turn_off" }, valve)).toEqual({
      homeyId: "valve-1",
      capability: "onoff",
      value: false,
    });
  });
});

describe("power meters in Homey (#658)", () => {
  const device = (cls: string, caps: Record<string, unknown>) =>
    ({
      id: "x",
      name: "Meter",
      zone: null,
      class: cls,
      capabilities: Object.keys(caps),
      capabilitiesObj: Object.fromEntries(Object.entries(caps).map(([k, value]) => [k, { value }])),
    }) as unknown as Parameters<typeof kindOf>[0];

  it("takes solar inverters, batteries and meter readers", () => {
    expect(kindOf(device("solarpanel", { measure_power: 4200 }))).toBe("power");
    expect(kindOf(device("battery", { measure_power: -900, measure_battery: 64 }))).toBe("power");
    expect(kindOf(device("sensor", { measure_power: -1500 }))).toBe("power");
    // A plug that measures stays a plug.
    expect(kindOf(device("socket", { onoff: true, measure_power: 30 }))).toBe("plug");
  });

  it("reads watts and how full a battery is", () => {
    expect(
      stateOf(device("battery", { measure_power: -900, measure_battery: 64.4 }), "power"),
    ).toEqual({ kind: "power", watts: -900, percent: 64 });
    expect(stateOf(device("solarpanel", { measure_power: null }), "power")).toEqual({
      kind: "unavailable",
    });
  });
});

describe("batteries of Homey devices (#735)", () => {
  it("reads measure_battery and alarm_battery of any device but a home battery", () => {
    const contact = {
      id: "made-up-contact",
      name: "Made-up window",
      zone: null,
      class: "sensor",
      capabilities: ["alarm_contact", "measure_battery", "alarm_battery"],
      capabilitiesObj: {
        alarm_contact: { value: false },
        measure_battery: { value: 14 },
        alarm_battery: { value: false },
      },
    } as unknown as Parameters<typeof kindOf>[0];
    const [bridged] = bridge([contact], zones);
    expect(bridged?.state).toMatchObject({ battery: { percent: 14, low: false } });
    expect(batteryOf(contact, "power")).toBeUndefined();
  });
});
