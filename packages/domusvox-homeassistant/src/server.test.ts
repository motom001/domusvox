import { describe, expect, it } from "vitest";
import registryJson from "./fixtures/registry.json" with { type: "json" };
import statesJson from "./fixtures/states.json" with { type: "json" };
import {
  HomeAssistantBridge,
  homeAssistantConfigFromEnv,
  normalizeAddress,
  websocketUrlOf,
  type SocketLike,
} from "./server.ts";

const TOKEN = "test-token-not-real";

type Message = Record<string, unknown> & { id?: number; type: string };

/** A fake Home Assistant: speaks its WebSocket protocol and records service calls. */
function fakeHomeAssistant(options: { token?: string; floors?: boolean } = {}) {
  const states = structuredClone(statesJson) as {
    entity_id: string;
    state: string;
    attributes: Record<string, unknown>;
  }[];
  const calls: Message[] = [];
  const sent: string[] = [];
  const sockets: FakeSocket[] = [];
  let reachable = true;

  class FakeSocket implements SocketLike {
    private readonly listeners = new Map<string, ((event: { data: unknown }) => void)[]>();
    private authed = false;
    closed = false;
    eventSubscription: number | undefined;

    constructor(readonly url: string) {
      sockets.push(this);
      setTimeout(() => {
        if (!reachable) this.emit("error");
        else this.reply({ type: "auth_required", ha_version: "2026.12.0" });
      }, 1);
    }

    addEventListener(type: string, listener: (event: { data: unknown }) => void) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }

    emit(type: string, data?: unknown) {
      for (const listener of this.listeners.get(type) ?? []) listener({ data });
    }

    reply(message: unknown) {
      if (!this.closed)
        setTimeout(() => {
          this.emit("message", JSON.stringify(message));
        }, 1);
    }

    close() {
      this.closed = true;
    }

    send(data: string) {
      sent.push(data);
      const message = JSON.parse(data) as Message;
      const ok = (result: unknown = null) => {
        this.reply({ id: message.id, type: "result", success: true, result });
      };
      if (message.type === "auth") {
        this.authed = message.access_token === (options.token ?? TOKEN);
        this.reply({ type: this.authed ? "auth_ok" : "auth_invalid" });
        return;
      }
      if (!this.authed) return;
      switch (message.type) {
        case "subscribe_events":
          if (message.event_type === "state_changed") this.eventSubscription = message.id;
          {
            ok();
            return;
          }
        case "get_states": {
          ok(states);
          return;
        }
        case "get_config": {
          // A made-up spot (the fictional town hall of the OSM fixtures), never a real home.
          ok({ location_name: "Somewhere", latitude: 51.0466, longitude: 13.7424 });
          return;
        }
        case "config/area_registry/list": {
          ok(registryJson.areas);
          return;
        }
        case "config/device_registry/list": {
          ok(registryJson.devices);
          return;
        }
        case "config/entity_registry/list": {
          ok(registryJson.entities);
          return;
        }
        case "config/floor_registry/list":
          if (options.floors === false) {
            this.reply({
              id: message.id,
              type: "result",
              success: false,
              error: { code: "unknown_command" },
            });
            return;
          }
          {
            ok(registryJson.floors);
            return;
          }
        case "ping": {
          this.reply({ id: message.id, type: "pong" });
          return;
        }
        case "call_service": {
          calls.push(message);
          ok({ context: { id: "c1" } });
          // Home Assistant then tells everyone the new state.
          const target = (message.target as { entity_id: string }).entity_id;
          const entity = states.find((s) => s.entity_id === target);
          if (entity && message.domain === "light") {
            entity.state = message.service === "turn_on" ? "on" : "off";
            this.reply({
              id: this.eventSubscription,
              type: "event",
              event: {
                event_type: "state_changed",
                data: { entity_id: target, new_state: entity },
              },
            });
          }
          return;
        }
        default: {
          this.reply({ id: message.id, type: "result", success: false });
          return;
        }
      }
    }
  }

  return {
    socket: (url: string) => new FakeSocket(url),
    calls,
    sent,
    sockets,
    current: () => sockets.at(-1),
    setReachable: (value: boolean) => {
      reachable = value;
    },
  };
}

const until = async (check: () => boolean, ms = 2000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

function bridgeWith(ha: ReturnType<typeof fakeHomeAssistant>, token = TOKEN) {
  return new HomeAssistantBridge({
    address: "http://ha.test:8123",
    token,
    socket: ha.socket,
    retryMs: 10,
  });
}

describe("configuration", () => {
  it("is off without address or token", () => {
    expect(homeAssistantConfigFromEnv({})).toBeUndefined();
    expect(homeAssistantConfigFromEnv({ HOMEASSISTANT_ADDRESS: "ha.local" })).toBeUndefined();
  });

  it("takes address and token from the environment", () => {
    expect(
      homeAssistantConfigFromEnv({
        HOMEASSISTANT_ADDRESS: "192.168.1.30",
        HOMEASSISTANT_TOKEN: ` ${TOKEN} `,
      }),
    ).toEqual({ address: "http://192.168.1.30:8123", token: TOKEN });
  });

  it("connects to its own Home Assistant as an add-on", () => {
    const config = homeAssistantConfigFromEnv({ SUPERVISOR_TOKEN: TOKEN });
    expect(config?.websocketUrl).toBe("ws://supervisor/core/websocket");
    expect(config?.httpUrl).toBe("http://supervisor/core");
  });

  it("understands addresses as people type them", () => {
    expect(normalizeAddress("homeassistant.local")).toBe("http://homeassistant.local:8123");
    expect(normalizeAddress("http://192.168.1.30:8123/")).toBe("http://192.168.1.30:8123");
    expect(normalizeAddress("https://ha.example.org")).toBe("https://ha.example.org");
    expect(normalizeAddress("https://example.org/ha/")).toBe("https://example.org/ha");
    expect(websocketUrlOf("https://ha.example.org")).toBe("wss://ha.example.org/api/websocket");
    expect(websocketUrlOf("homeassistant.local")).toBe(
      "ws://homeassistant.local:8123/api/websocket",
    );
  });
});

describe("camera pictures (#438)", () => {
  it("come from the camera proxy with the token, still or live", async () => {
    const ha = fakeHomeAssistant();
    const asked: { url: string; auth: string | null }[] = [];
    const bridge = new HomeAssistantBridge({
      address: "http://ha.test:8123",
      token: TOKEN,
      socket: ha.socket,
      retryMs: 10,
      fetch: (input, init) => {
        asked.push({
          url: input as string,
          auth: new Headers(init?.headers).get("authorization"),
        });
        return Promise.resolve(new Response("jpeg", { headers: { "Content-Type": "image/jpeg" } }));
      },
    });
    bridge.start();
    await until(() => bridge.status().connected);
    const camera = bridge.status().devices.find((d) => d.id === "homeassistant-camera-driveway");
    expect(camera?.picture).toBe("live");
    const signal = new AbortController().signal;
    expect(await bridge.picture("homeassistant-camera-driveway", false, signal)).toBeDefined();
    await bridge.picture("homeassistant-camera-driveway", true, signal);
    expect(asked).toEqual([
      { url: "http://ha.test:8123/api/camera_proxy/camera.driveway", auth: `Bearer ${TOKEN}` },
      {
        url: "http://ha.test:8123/api/camera_proxy_stream/camera.driveway",
        auth: `Bearer ${TOKEN}`,
      },
    ]);
    // A lamp has no picture.
    expect(await bridge.picture("homeassistant-light-hallway", false, signal)).toBeUndefined();
    bridge.stop();
  });
});

describe("the bridge", () => {
  it("logs in, reads devices and places and passes on live changes", async () => {
    const ha = fakeHomeAssistant();
    const bridge = bridgeWith(ha);
    bridge.start();
    await until(() => bridge.status().connected);
    const status = bridge.status();
    expect(status.devices).toHaveLength(10);
    expect(status.places?.map((p) => p.name)).toContain("Upper floor");
    // Where the home is, from the core config, to suggest the address (#366).
    expect(status.location).toEqual({ lat: 51.0466, lon: 13.7424 });
    expect(ha.current()?.url).toBe("ws://ha.test:8123/api/websocket");

    // A change in Home Assistant arrives without asking.
    const socket = ha.current();
    socket?.reply({
      id: socket.eventSubscription,
      type: "event",
      event: {
        event_type: "state_changed",
        data: {
          entity_id: "binary_sensor.front_door",
          new_state: {
            entity_id: "binary_sensor.front_door",
            state: "on",
            attributes: { device_class: "door", friendly_name: "Front door" },
          },
        },
      },
    });
    await until(
      () =>
        bridge.status().devices.find((d) => d.id === "homeassistant-binary-sensor-front-door")
          ?.state.kind === "contact" &&
        (
          bridge.status().devices.find((d) => d.id === "homeassistant-binary-sensor-front-door")
            ?.state as { open: boolean }
        ).open,
    );
    bridge.stop();
  });

  it("carries out commands as service calls; the new state follows", async () => {
    const ha = fakeHomeAssistant();
    const bridge = bridgeWith(ha);
    bridge.start();
    await until(() => bridge.status().connected);
    await bridge.execute({ deviceId: "homeassistant-light-kitchen-ceiling", action: "turn_on" });
    expect(ha.calls).toEqual([
      expect.objectContaining({
        type: "call_service",
        domain: "light",
        service: "turn_on",
        target: { entity_id: "light.kitchen_ceiling" },
      }),
    ]);
    await until(
      () =>
        JSON.stringify(
          bridge.status().devices.find((d) => d.id === "homeassistant-light-kitchen-ceiling")
            ?.state,
        ) === JSON.stringify({ kind: "light", on: true }),
    );
    await expect(
      bridge.execute({ deviceId: "homeassistant-binary-sensor-front-door", action: "turn_on" }),
    ).rejects.toThrow();
    bridge.stop();
  });

  it("works with Home Assistant from before floors", async () => {
    const ha = fakeHomeAssistant({ floors: false });
    const bridge = bridgeWith(ha);
    bridge.start();
    await until(() => bridge.status().connected);
    expect(bridge.status().places?.every((p) => p.parent === undefined)).toBe(true);
    bridge.stop();
  });

  it("says plainly when the token is wrong and does not try again and again", async () => {
    const ha = fakeHomeAssistant({ token: "another-token" });
    const bridge = bridgeWith(ha);
    bridge.start();
    await until(() => bridge.status().problem === "unauthorized");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(ha.sockets).toHaveLength(1);
    bridge.stop();
  });

  it("marks devices unavailable when the connection breaks and connects again by itself", async () => {
    const ha = fakeHomeAssistant();
    const bridge = bridgeWith(ha);
    bridge.start();
    await until(() => bridge.status().connected);
    ha.setReachable(false);
    ha.current()?.emit("close");
    await until(() => !bridge.status().connected);
    expect(bridge.status().problem).toBe("unreachable");
    expect(bridge.status().devices.every((d) => d.state.kind === "unavailable")).toBe(true);
    ha.setReachable(true);
    await until(() => bridge.status().connected);
    expect(bridge.status().devices.some((d) => d.state.kind === "light")).toBe(true);
    bridge.stop();
  });

  it("never sends the token anywhere but in the login", async () => {
    const ha = fakeHomeAssistant();
    const bridge = bridgeWith(ha);
    bridge.start();
    await until(() => bridge.status().connected);
    const withToken = ha.sent.filter((m) => m.includes(TOKEN));
    expect(withToken).toEqual([JSON.stringify({ type: "auth", access_token: TOKEN })]);
    expect(JSON.stringify(bridge.status())).not.toContain(TOKEN);
    expect(ha.current()?.url).not.toContain(TOKEN);
    bridge.stop();
  });
});
