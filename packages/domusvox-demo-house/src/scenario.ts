import type { DeviceState } from "@domusvox/core";
import type { DemoIntegration } from "./index.ts";

/** One thing that happens in the demo house, as if a person did it. */
export interface DemoEvent {
  readonly deviceId: string;
  readonly state: DeviceState;
}

/**
 * A day in the demo house, played in a loop: windows are opened for fresh
 * air and closed again, lights go on and off, someone comes home. The list
 * ends where it started, so the house never drifts into a strange state.
 * Shutters are moved through the integration, so they travel like real ones.
 */
export const DEMO_DAY: readonly DemoEvent[] = [
  { deviceId: "bathroom-window", state: { kind: "contact", open: true, tilted: true } },
  { deviceId: "study-light", state: { kind: "light", on: true } },
  { deviceId: "front-door", state: { kind: "contact", open: true } },
  { deviceId: "front-door", state: { kind: "contact", open: false } },
  { deviceId: "bedroom-shutter", state: { kind: "cover", position: 100 } },
  { deviceId: "kitchen-window", state: { kind: "contact", open: false } },
  // A parcel at the garden gate (#585): it rings, someone answers on the intercom, then quiet.
  { deviceId: "garden-gate-bell", state: { kind: "doorbell", ringing: true } },
  { deviceId: "garden-gate-bell", state: { kind: "doorbell", ringing: true, talking: true } },
  { deviceId: "garden-gate-bell", state: { kind: "doorbell", ringing: false } },
  { deviceId: "bathroom-window", state: { kind: "contact", open: false } },
  { deviceId: "hallway-light", state: { kind: "light", on: false } },
  { deviceId: "childrens-room-window", state: { kind: "contact", open: true } },
  { deviceId: "study-light", state: { kind: "light", on: false } },
  { deviceId: "childrens-room-window", state: { kind: "contact", open: false } },
  { deviceId: "kitchen-window", state: { kind: "contact", open: true } },
  { deviceId: "hallway-light", state: { kind: "light", on: true } },
  // A neighbour rings at the front door, and the bell falls quiet again.
  { deviceId: "front-door-bell", state: { kind: "doorbell", ringing: true } },
  { deviceId: "front-door-bell", state: { kind: "doorbell", ringing: false } },
  { deviceId: "bedroom-shutter", state: { kind: "cover", position: 0 } },
];

export interface ScenarioOptions {
  /** Time between two events in milliseconds. Default: 15 seconds. */
  readonly intervalMs?: number;
  readonly events?: readonly DemoEvent[];
}

/**
 * Plays the demo day in a loop so the Hallway View shows a living house.
 * Devices that no longer exist are skipped. Returns a function that stops it.
 */
export function playDemoDay(
  integration: DemoIntegration,
  options: ScenarioOptions = {},
): () => void {
  const events = options.events ?? DEMO_DAY;
  let next = 0;
  const timer = setInterval(() => {
    const event = events[next % events.length];
    next += 1;
    if (!event || !integration.states().has(event.deviceId)) return;
    if (event.state.kind === "cover") {
      void integration.execute({
        deviceId: event.deviceId,
        action: "set_position",
        position: event.state.position,
      });
    } else {
      integration.set(event.deviceId, event.state);
    }
  }, options.intervalMs ?? 15_000);
  return () => {
    clearInterval(timer);
  };
}

/**
 * Moments a demo link opens with (#730): "?demo=doorbell" shows the house still, with the
 * front door ringing; "?demo=gate" with the garden gate ringing. "?demo=still" is the house
 * as it starts. Each moment keeps the house still, so a shared link shows what it promises.
 */
export const DEMO_MOMENTS: Readonly<Record<string, readonly DemoEvent[]>> = {
  still: [],
  doorbell: [{ deviceId: "front-door-bell", state: { kind: "doorbell", ringing: true } }],
  gate: [{ deviceId: "garden-gate-bell", state: { kind: "doorbell", ringing: true } }],
};

/**
 * Starts the demo house as the link asks: a known moment from `?demo=` is set and the house
 * stays still; without one (or with an unknown one) the demo day plays. Returns a function
 * that stops it.
 */
export function startDemo(
  integration: DemoIntegration,
  demo: string | null,
  options: ScenarioOptions = {},
): () => void {
  const moment =
    demo !== null && Object.hasOwn(DEMO_MOMENTS, demo) ? DEMO_MOMENTS[demo] : undefined;
  if (!moment) return playDemoDay(integration, options);
  for (const event of moment) {
    if (integration.states().has(event.deviceId)) integration.set(event.deviceId, event.state);
  }
  return () => undefined;
}
