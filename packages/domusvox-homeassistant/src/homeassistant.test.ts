import { takesCommand } from "@domusvox/core";
import { describe, expect, it } from "vitest";
import registryJson from "./fixtures/registry.json" with { type: "json" };
import statesJson from "./fixtures/states.json" with { type: "json" };
import {
  bridge,
  domusvoxId,
  hardwareOf,
  indexRegistry,
  kindOf,
  nextRingEnd,
  placesOf,
  serviceFor,
  stateOf,
  type HaRegistry,
  type HaState,
} from "./homeassistant.ts";

const registry = registryJson as HaRegistry;
const states = statesJson as HaState[];
const index = indexRegistry(registry);
const state = (id: string) => {
  const found = states.find((s) => s.entity_id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("entities", () => {
  it("become DomusVox devices with live states, in their areas and floors", () => {
    const devices = bridge(states, index);
    expect(devices.map((d) => d.id)).toEqual([
      "homeassistant-binary-sensor-front-door",
      "homeassistant-binary-sensor-kitchen-window",
      "homeassistant-camera-driveway",
      "homeassistant-cover-bedroom-blind",
      "homeassistant-cover-garage-door",
      "homeassistant-cover-living-room-shutter",
      "homeassistant-light-hallway",
      "homeassistant-light-kitchen-ceiling",
      "homeassistant-light-living-room-floor-lamp",
      "homeassistant-sensor-bedroom-temperature",
    ]);
    const byId = new Map(devices.map((d) => [d.id, d]));
    expect(byId.get("homeassistant-light-living-room-floor-lamp")).toEqual({
      id: "homeassistant-light-living-room-floor-lamp",
      name: "Floor lamp",
      kind: "light",
      zones: ["Living room", "Ground floor"],
      state: { kind: "light", on: true },
    });
    // The area comes from the device when the entity has none of its own.
    expect(byId.get("homeassistant-light-kitchen-ceiling")?.zones).toEqual([
      "Kitchen",
      "Ground floor",
    ]);
    expect(byId.get("homeassistant-sensor-bedroom-temperature")?.zones).toEqual([
      "Bedroom",
      "Upper floor",
    ]);
    // An area without a floor.
    expect(byId.get("homeassistant-camera-driveway")?.zones).toEqual(["Garden"]);
    // No area at all.
    expect(byId.get("homeassistant-cover-garage-door")?.zones).toEqual([]);
  });

  it("leaves out hidden and disabled entities, settings and things DomusVox does not show", () => {
    const ids = bridge(states, index).map((d) => d.id);
    expect(ids).not.toContain("homeassistant-light-old-lamp");
    expect(ids).not.toContain("homeassistant-binary-sensor-bedroom-window-battery");
    expect(ids).not.toContain("homeassistant-sensor-bedroom-temperature-signal");
    expect(ids).not.toContain("homeassistant-switch-coffee-machine");
  });

  it("leaves out DomusVox's own results, from its integration or over MQTT (#535)", () => {
    const own: HaState[] = [
      { entity_id: "binary_sensor.house_something_open", state: "on" },
      { entity_id: "binary_sensor.kitchen_window_mqtt", state: "on" },
      { entity_id: "binary_sensor.kitchen_window", state: "on" },
    ];
    const ownIndex = indexRegistry({
      ...registry,
      entities: [
        { entity_id: "binary_sensor.house_something_open", platform: "domusvox" },
        {
          entity_id: "binary_sensor.kitchen_window_mqtt",
          platform: "mqtt",
          unique_id: "domusvox-room.kitchen.open",
        },
        { entity_id: "binary_sensor.kitchen_window", platform: "mqtt", unique_id: "0x00158d" },
      ],
    });
    const withClass = own.map((s) => ({ ...s, attributes: { device_class: "window" } }));
    expect(bridge(withClass, ownIndex).map((d) => d.id)).toEqual([
      "homeassistant-binary-sensor-kitchen-window",
    ]);
  });

  it("know what they are", () => {
    expect(kindOf(state("cover.garage_door"))).toBe("gate");
    expect(kindOf(state("cover.bedroom_blind"))).toBe("shutter");
    expect(kindOf(state("binary_sensor.front_door"))).toBe("door");
    expect(kindOf(state("binary_sensor.kitchen_window"))).toBe("window");
    expect(
      kindOf({
        entity_id: "binary_sensor.x",
        state: "on",
        attributes: { device_class: "opening" },
      }),
    ).toBe("window");
    expect(
      kindOf({
        entity_id: "binary_sensor.x",
        state: "on",
        attributes: { device_class: "garage_door" },
      }),
    ).toBe("gate");
    expect(
      kindOf({ entity_id: "cover.x", state: "open", attributes: { device_class: "damper" } }),
    ).toBe("other");
    // Whole devices DomusVox has no word for yet show neutrally (#194); sensors stay out.
    expect(kindOf({ entity_id: "vacuum.robot", state: "docked", attributes: {} })).toBe("other");
    expect(
      stateOf({ entity_id: "vacuum.robot", state: "docked", attributes: {} }, "other"),
    ).toEqual({
      kind: "other",
    });
    expect(stateOf({ entity_id: "siren.hall", state: "on", attributes: {} }, "other")).toEqual({
      kind: "other",
      on: true,
    });
    expect(kindOf({ entity_id: "sensor.battery", state: "80", attributes: {} })).toBeUndefined();
  });

  it("never guess a state", () => {
    expect(stateOf(state("light.hallway"), "light")).toEqual({ kind: "unavailable" });
    expect(stateOf({ entity_id: "sensor.t", state: "unknown" }, "temperature")).toEqual({
      kind: "unavailable",
    });
    expect(stateOf({ entity_id: "binary_sensor.w", state: "unavailable" }, "window")).toEqual({
      kind: "unavailable",
    });
    expect(stateOf(state("camera.driveway"), "camera")).toEqual({ kind: "unavailable" });
  });

  it("read contacts, covers and temperatures", () => {
    expect(stateOf(state("binary_sensor.kitchen_window"), "window")).toEqual({
      kind: "contact",
      open: true,
    });
    expect(stateOf(state("cover.garage_door"), "gate")).toEqual({ kind: "contact", open: false });
    expect(
      stateOf(
        { entity_id: "cover.g", state: "opening", attributes: { current_position: 40 } },
        "gate",
      ),
    ).toEqual({ kind: "contact", open: true, position: 40 });
    expect(stateOf(state("cover.living_room_shutter"), "shutter")).toEqual({
      kind: "cover",
      position: 70,
    });
    expect(stateOf(state("cover.bedroom_blind"), "shutter")).toEqual({
      kind: "cover",
      position: 0,
    });
    expect(
      stateOf(
        { entity_id: "cover.s", state: "closing", attributes: { current_position: 30 } },
        "shutter",
      ),
    ).toEqual({ kind: "cover", position: 30, moving: "closing" });
    expect(stateOf(state("sensor.bedroom_temperature"), "temperature")).toEqual({
      kind: "temperature",
      celsius: 19.5,
    });
    expect(
      stateOf(
        { entity_id: "sensor.t", state: "68", attributes: { unit_of_measurement: "°F" } },
        "temperature",
      ),
    ).toEqual({ kind: "temperature", celsius: 20 });
  });

  it("read speakers with what they play, and play and pause them (#240)", () => {
    const speaker = {
      entity_id: "media_player.kitchen",
      state: "playing",
      attributes: {
        device_class: "speaker",
        media_title: "Evening news",
        media_artist: "Radio",
        volume_level: 0.4,
      },
    };
    expect(kindOf(speaker)).toBe("speaker");
    expect(kindOf({ ...speaker, attributes: { device_class: "tv" } })).toBe("other");
    expect(stateOf(speaker, "speaker")).toEqual({
      kind: "speaker",
      playing: true,
      title: "Evening news · Radio",
      volume: 40,
    });
    expect(stateOf({ ...speaker, state: "idle", attributes: {} }, "speaker")).toEqual({
      kind: "speaker",
      playing: false,
    });
    expect(stateOf({ ...speaker, state: "unavailable" }, "speaker")).toEqual({
      kind: "unavailable",
    });
    expect(
      serviceFor({ deviceId: domusvoxId(speaker.entity_id), action: "turn_off" }, speaker),
    ).toEqual({ domain: "media_player", service: "media_pause", entityId: "media_player.kitchen" });
  });

  it("read fans and humidity (#483)", () => {
    const fan = { entity_id: "fan.bathroom", state: "on", attributes: { percentage: 66.7 } };
    expect(kindOf(fan)).toBe("fan");
    expect(stateOf(fan, "fan")).toEqual({ kind: "fan", on: true, percent: 67 });
    const humid = {
      entity_id: "sensor.bathroom_humidity",
      state: "78.5",
      attributes: { device_class: "humidity", unit_of_measurement: "%" },
    };
    expect(kindOf(humid)).toBe("humidity");
    expect(stateOf(humid, "humidity")).toEqual({ kind: "humidity", percent: 78.5 });
    expect(stateOf({ ...humid, state: "unknown" }, "humidity")).toEqual({ kind: "unavailable" });
    expect(serviceFor({ deviceId: domusvoxId(fan.entity_id), action: "turn_off" }, fan)).toEqual({
      domain: "fan",
      service: "turn_off",
      entityId: "fan.bathroom",
    });
  });

  it("read thermostats and valves, and set a temperature (#479)", () => {
    const head = {
      entity_id: "climate.bedroom_radiator",
      state: "heat",
      attributes: { current_temperature: 18.5, temperature: 19, hvac_action: "heating" },
    };
    expect(kindOf(head)).toBe("thermostat");
    expect(stateOf(head, "thermostat")).toEqual({
      kind: "thermostat",
      celsius: 18.5,
      target: 19,
      demand: 100,
    });
    expect(stateOf({ ...head, state: "unavailable" }, "thermostat")).toEqual({
      kind: "unavailable",
    });
    expect(
      serviceFor(
        { deviceId: domusvoxId(head.entity_id), action: "set_temperature", celsius: 20 },
        head,
      ),
    ).toEqual({
      domain: "climate",
      service: "set_temperature",
      entityId: "climate.bedroom_radiator",
      data: { temperature: 20 },
    });
    const valve = { entity_id: "valve.loop_3", state: "closed", attributes: {} };
    expect(kindOf(valve)).toBe("valve");
    expect(stateOf(valve, "valve")).toEqual({ kind: "valve", open: false });
    expect(serviceFor({ deviceId: domusvoxId(valve.entity_id), action: "turn_on" }, valve)).toEqual(
      { domain: "valve", service: "open_valve", entityId: "valve.loop_3" },
    );
  });

  it("read smoke, CO and water leak alarms, never switched (#244)", () => {
    const smoke = {
      entity_id: "binary_sensor.hall_smoke",
      state: "on",
      attributes: { device_class: "smoke" },
    };
    expect(kindOf(smoke)).toBe("alarm");
    expect(stateOf(smoke, "alarm")).toEqual({ kind: "alarm", alarm: true, what: "smoke" });
    const leak = {
      entity_id: "binary_sensor.washer_leak",
      state: "off",
      attributes: { device_class: "moisture" },
    };
    expect(stateOf(leak, "alarm")).toEqual({ kind: "alarm", alarm: false, what: "water" });
    expect(kindOf({ ...leak, attributes: { device_class: "constructor" } })).toBeUndefined();
    expect(serviceFor({ deviceId: domusvoxId(smoke.entity_id), action: "turn_off" }, smoke)).toBe(
      undefined,
    );
  });

  it("read motion and presence sensors (#194)", () => {
    const motion = {
      entity_id: "binary_sensor.hallway_motion",
      state: "on",
      attributes: { device_class: "occupancy" },
    };
    expect(kindOf(motion)).toBe("motion");
    expect(stateOf(motion, "motion")).toEqual({ kind: "motion", detected: true });
    expect(stateOf({ ...motion, state: "off" }, "motion")).toEqual({
      kind: "motion",
      detected: false,
    });
  });

  it("read smart plugs, and leave other switches out (#230)", () => {
    const plug = {
      entity_id: "switch.fan_heater",
      state: "on",
      attributes: { device_class: "outlet" },
    };
    expect(kindOf(plug)).toBe("plug");
    expect(kindOf({ ...plug, attributes: {} })).toBeUndefined();
    expect(stateOf(plug, "plug")).toEqual({ kind: "plug", on: true });
    expect(stateOf({ ...plug, state: "unavailable" }, "plug")).toEqual({ kind: "unavailable" });
    expect(serviceFor({ deviceId: domusvoxId(plug.entity_id), action: "turn_off" }, plug)).toEqual({
      domain: "switch",
      service: "turn_off",
      entityId: "switch.fan_heater",
    });
  });

  it("read electric door locks, lock and unlock (#236)", () => {
    const lock = { entity_id: "lock.front_door", state: "unlocked", attributes: {} };
    expect(kindOf(lock)).toBe("lock");
    expect(stateOf(lock, "lock")).toEqual({ kind: "lock", locked: false });
    expect(stateOf({ ...lock, state: "locked" }, "lock")).toEqual({ kind: "lock", locked: true });
    expect(stateOf({ ...lock, state: "jammed" }, "lock")).toEqual({
      kind: "lock",
      locked: false,
      jammed: true,
    });
    const id = domusvoxId(lock.entity_id);
    expect(serviceFor({ deviceId: id, action: "turn_on" }, lock)).toEqual({
      domain: "lock",
      service: "lock",
      entityId: "lock.front_door",
    });
    expect(serviceFor({ deviceId: id, action: "turn_off" }, lock)).toEqual({
      domain: "lock",
      service: "unlock",
      entityId: "lock.front_door",
    });
  });
});

describe("commands", () => {
  it("switch lights", () => {
    const lamp = state("light.kitchen_ceiling");
    expect(serviceFor({ deviceId: domusvoxId(lamp.entity_id), action: "turn_on" }, lamp)).toEqual({
      domain: "light",
      service: "turn_on",
      entityId: "light.kitchen_ceiling",
    });
    expect(serviceFor({ deviceId: "homeassistant-light-other", action: "turn_on" }, lamp)).toBe(
      undefined,
    );
  });

  it("move shutters to a position, or open and close those that cannot", () => {
    const shutter = state("cover.living_room_shutter");
    expect(
      serviceFor(
        { deviceId: domusvoxId(shutter.entity_id), action: "set_position", position: 33.4 },
        shutter,
      ),
    ).toEqual({
      domain: "cover",
      service: "set_cover_position",
      entityId: "cover.living_room_shutter",
      data: { position: 33 },
    });
    const blind = state("cover.bedroom_blind");
    const id = domusvoxId(blind.entity_id);
    expect(serviceFor({ deviceId: id, action: "set_position", position: 80 }, blind)?.service).toBe(
      "open_cover",
    );
    expect(serviceFor({ deviceId: id, action: "set_position", position: 10 }, blind)?.service).toBe(
      "close_cover",
    );
  });

  it("do not switch what is not a lamp", () => {
    const window = state("binary_sensor.kitchen_window");
    expect(
      serviceFor({ deviceId: domusvoxId(window.entity_id), action: "turn_on" }, window),
    ).toBeUndefined();
  });
});

describe("places", () => {
  it("are floors by level with their areas inside", () => {
    expect(placesOf(registry)).toEqual([
      { id: "floor-ground_floor", name: "Ground floor" },
      { id: "floor-upstairs", name: "Upper floor" },
      { id: "area-kitchen", name: "Kitchen", parent: "floor-ground_floor" },
      { id: "area-living_room", name: "Living room", parent: "floor-ground_floor" },
      { id: "area-hallway", name: "Hallway", parent: "floor-ground_floor" },
      { id: "area-bedroom", name: "Bedroom", parent: "floor-upstairs" },
      { id: "area-garden", name: "Garden" },
    ]);
  });
});

describe("the capability vocabulary (#435)", () => {
  it("is all Home Assistant is asked to do", () => {
    const actions = [
      { action: "turn_on" },
      { action: "turn_off" },
      { action: "set_position", position: 50 },
    ] as const;
    for (const s of states) {
      const kind = kindOf(s);
      for (const command of actions) {
        const call = serviceFor({ ...command, deviceId: domusvoxId(s.entity_id) }, s);
        if (call) expect(kind && takesCommand(kind, command.action), s.entity_id).toBe(true);
      }
    }
  });
});

describe("doorbells (#264)", () => {
  const bell = (at: string): HaState => ({
    entity_id: "event.front_door_ding",
    state: at,
    attributes: { device_class: "doorbell", friendly_name: "Front door", event_type: "ring" },
  });
  const now = Date.parse("2026-12-06T22:00:30Z");
  const withCamera = indexRegistry({
    ...registry,
    entities: [
      ...registry.entities,
      { entity_id: "event.front_door_ding", device_id: "dev-door", area_id: null },
      { entity_id: "camera.front_door", device_id: "dev-door", area_id: null },
    ],
  });

  it("are event entities of class doorbell that ring for a minute", () => {
    expect(kindOf(bell("2026-12-06T22:00:00.000+00:00"))).toBe("doorbell");
    expect(stateOf(bell("2026-12-06T22:00:00.000+00:00"), "doorbell", now)).toEqual({
      kind: "doorbell",
      ringing: true,
      since: "2026-12-06T22:00:00.000+00:00",
    });
    expect(stateOf(bell("2026-12-06T21:58:00.000+00:00"), "doorbell", now)).toMatchObject({
      ringing: false,
    });
    expect(stateOf(bell("unknown"), "doorbell", now)).toEqual({ kind: "doorbell", ringing: false });
    expect(stateOf(bell("unavailable"), "doorbell", now)).toEqual({ kind: "unavailable" });
    expect(nextRingEnd([bell("2026-12-06T22:00:00.000+00:00")], now)).toBe(
      Date.parse("2026-12-06T22:01:00Z"),
    );
    expect(nextRingEnd([bell("2026-12-06T21:58:00.000+00:00")], now)).toBeUndefined();
  });

  it("name the camera of the same device (a video doorbell)", () => {
    const [device] = bridge([bell("2026-12-06T22:00:00.000+00:00")], withCamera, now);
    expect(device).toMatchObject({
      id: "homeassistant-event-front-door-ding",
      kind: "doorbell",
      camera: "homeassistant-camera-front-door",
    });
    const [alone] = bridge([bell("2026-12-06T22:00:00.000+00:00")], index, now);
    expect(alone?.camera).toBeUndefined();
  });

  it("read soil sensors and watering valves (#491)", () => {
    const soil = {
      entity_id: "sensor.bed_south_moisture",
      state: "41",
      attributes: { device_class: "moisture", unit_of_measurement: "%" },
    };
    expect(kindOf(soil)).toBe("soil");
    expect(stateOf(soil, "soil")).toEqual({ kind: "soil", percent: 41 });
    const valve = {
      entity_id: "valve.zone_1",
      state: "closed",
      attributes: { device_class: "water" },
    };
    expect(kindOf(valve)).toBe("valve");
    expect(stateOf(valve, "valve")).toEqual({ kind: "valve", open: false });
    expect(stateOf({ ...valve, state: "opening" }, "valve")).toEqual({ kind: "valve", open: true });
    expect(kindOf({ ...valve, attributes: { device_class: "gas" } })).toBeUndefined();
    expect(serviceFor({ deviceId: domusvoxId(valve.entity_id), action: "turn_on" }, valve)).toEqual(
      {
        domain: "valve",
        service: "open_valve",
        entityId: "valve.zone_1",
      },
    );
  });
});

describe("power meters in Home Assistant (#658)", () => {
  const power = (entity_id: string, value: string, unit = "W", name?: string): HaState => ({
    entity_id,
    state: value,
    attributes: {
      device_class: "power",
      unit_of_measurement: unit,
      ...(name && { friendly_name: name }),
    },
  });

  it("takes the grid, solar and battery, not every plug's power", () => {
    expect(kindOf(power("sensor.grid_power", "-2100"))).toBe("power");
    expect(kindOf(power("sensor.sma_inverter_power", "3000"))).toBe("power");
    expect(kindOf(power("sensor.x", "500", "W", "Batteriespeicher Leistung"))).toBe("power");
    expect(kindOf(power("sensor.kettle_power", "1800"))).toBeUndefined();
  });

  it("reads watts and kilowatts, keeping the sign", () => {
    expect(stateOf(power("sensor.grid_power", "-2100"), "power")).toEqual({
      kind: "power",
      watts: -2100,
    });
    expect(stateOf(power("sensor.pv_power", "3.25", "kW"), "power")).toEqual({
      kind: "power",
      watts: 3250,
    });
    expect(stateOf(power("sensor.pv_power", "unavailable"), "power")).toEqual({
      kind: "unavailable",
    });
  });
});

describe("the same Zigbee device in zigbee2mqtt (#48)", () => {
  const lamp: HaState = { entity_id: "light.hall", state: "on" };
  const withDevice = (device: Partial<HaRegistry["devices"][number]>) =>
    indexRegistry({
      ...registry,
      devices: [{ id: "zb1", name: "Hall lamp", ...device }],
      entities: [{ entity_id: "light.hall", device_id: "zb1" }],
    });

  it("reports the hardware from ZHA's connection", () => {
    const index = withDevice({ connections: [["zigbee", "00:12:4b:00:00:00:00:a1"]] }); // pii-check: ignore (synthetic)
    expect(hardwareOf("light.hall", index)).toBe("zigbee:0x00124b00000000a1");
    expect(bridge([lamp], index)[0]?.hardware).toBe("zigbee:0x00124b00000000a1");
  });

  it("reports the hardware from zigbee2mqtt's discovery", () => {
    const index = withDevice({ identifiers: [["mqtt", "zigbee2mqtt_0x00124B00000000A1"]] });
    expect(hardwareOf("light.hall", index)).toBe("zigbee:0x00124b00000000a1");
  });

  it("reports none for other devices", () => {
    const index = withDevice({ identifiers: [["hue", "abc"]] });
    expect(hardwareOf("light.hall", index)).toBeUndefined();
    expect(bridge([lamp], index)[0]).not.toHaveProperty("hardware");
  });
});

describe("batteries of Home Assistant devices (#735)", () => {
  it("takes the battery entities of the same device", () => {
    const own = indexRegistry({
      ...registry,
      entities: [
        ...registry.entities,
        { entity_id: "binary_sensor.made_up_window", device_id: "dev-made-up", area_id: null },
        { entity_id: "sensor.made_up_window_battery", device_id: "dev-made-up", area_id: null },
        {
          entity_id: "binary_sensor.made_up_window_battery_low",
          device_id: "dev-made-up",
          area_id: null,
        },
      ],
    });
    const window: HaState = {
      entity_id: "binary_sensor.made_up_window",
      state: "off",
      attributes: { device_class: "window", friendly_name: "Made-up window" },
    };
    const percent: HaState = {
      entity_id: "sensor.made_up_window_battery",
      state: "12",
      attributes: { device_class: "battery", unit_of_measurement: "%" },
    };
    const low: HaState = {
      entity_id: "binary_sensor.made_up_window_battery_low",
      state: "on",
      attributes: { device_class: "battery" },
    };
    const found = bridge([window, percent, low], own).find((d) => d.name === "Made-up window");
    expect(found?.state).toEqual({
      kind: "contact",
      open: false,
      battery: { percent: 12, low: true },
    });
    const empty = bridge([window, { ...percent, state: "0" }], own).find(
      (d) => d.name === "Made-up window",
    );
    expect(empty?.state).toEqual({ kind: "unavailable" });
  });
});
