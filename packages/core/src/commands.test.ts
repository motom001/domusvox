import { describe, expect, it } from "vitest";
import { answered, PendingCommands } from "./commands.ts";
import type { Command } from "./integration.ts";

function clock() {
  const timers: { at: number; run: () => void }[] = [];
  let now = 0;
  return {
    setTimeout: (run: () => void, ms: number) => {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer: unknown) => {
      const i = timers.indexOf(timer as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
    advance(ms: number) {
      now += ms;
      for (const t of timers.filter((t) => t.at <= now)) {
        timers.splice(timers.indexOf(t), 1);
        t.run();
      }
    },
  };
}

const on: Command = { deviceId: "lamp", action: "turn_on" };

describe("answered", () => {
  it("knows when a light or shutter did what it was asked", () => {
    expect(answered(on, { kind: "light", on: true })).toBe(true);
    expect(answered(on, { kind: "light", on: false })).toBe(false);
    expect(answered(on, { kind: "unavailable" })).toBe(false);
    expect(answered(on, { kind: "fan", on: true, percent: 40 })).toBe(true);
    const down: Command = { deviceId: "s", action: "set_position", position: 0 };
    expect(answered(down, { kind: "cover", position: 100, moving: "closing" })).toBe(true);
    expect(answered(down, { kind: "cover", position: 1 })).toBe(true);
    expect(answered(down, { kind: "cover", position: 50 })).toBe(false);
    // Thermostats and valve actuators (#479).
    const warmer: Command = { deviceId: "t", action: "set_temperature", celsius: 20 };
    expect(answered(warmer, { kind: "thermostat", celsius: 18, target: 20 })).toBe(true);
    expect(answered(warmer, { kind: "thermostat", celsius: 18, target: 19 })).toBe(false);
    expect(answered(on, { kind: "valve", open: true })).toBe(true);
  });
});

describe("PendingCommands", () => {
  it("waits until the state answers the command", () => {
    const c = clock();
    const pending = new PendingCommands(c);
    pending.start(on);
    expect(pending.pending().get("lamp")).toBe(on);
    pending.settle(new Map([["lamp", { kind: "light", on: false }]]));
    expect(pending.pending().size).toBe(1);
    pending.settle(new Map([["lamp", { kind: "light", on: true }]]));
    expect(pending.pending().size).toBe(0);
  });

  it("gives up after the time limit and says so", () => {
    const c = clock();
    const late: Command[] = [];
    const pending = new PendingCommands({ ...c, timeoutMs: 5000, onNoAnswer: (x) => late.push(x) });
    pending.start(on);
    c.advance(4999);
    expect(late).toEqual([]);
    c.advance(1);
    expect(late).toEqual([on]);
    expect(pending.pending().size).toBe(0);
  });

  it("lets the newest command for a device win, and cancels without a message", () => {
    const c = clock();
    const late: Command[] = [];
    const pending = new PendingCommands({ ...c, onNoAnswer: (x) => late.push(x) });
    const off: Command = { deviceId: "lamp", action: "turn_off" };
    pending.start(on);
    pending.start(off);
    c.advance(10_000);
    expect(late).toEqual([off]);
    pending.start(on);
    pending.cancel(on);
    c.advance(10_000);
    expect(late).toEqual([off]);
  });

  it("tells listeners what is pending", () => {
    const c = clock();
    const pending = new PendingCommands(c);
    const seen: number[] = [];
    pending.subscribe((p) => seen.push(p.size));
    pending.start(on);
    pending.clear();
    expect(seen).toEqual([1, 0]);
  });
});
