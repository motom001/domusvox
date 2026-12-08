/**
 * Commands that are on their way (D53).
 *
 * A command is accepted at once, but only the state that comes back says that
 * it worked. Until then the view shows "switching"; if no fitting state comes
 * within the time limit, the view goes back to the real state and says that
 * the system did not respond.
 */
import type { Command, DeviceState, DeviceStates } from "./integration.ts";

/** True if the state shows that the command was carried out (or is being carried out). */
export function answered(command: Command, state: DeviceState | undefined): boolean {
  if (!state) return false;
  switch (command.action) {
    case "turn_on":
      return (
        ((state.kind === "light" || state.kind === "fan" || state.kind === "plug") && state.on) ||
        (state.kind === "valve" && state.open) ||
        (state.kind === "speaker" && state.playing) ||
        (state.kind === "lock" && state.locked)
      );
    case "turn_off":
      return (
        ((state.kind === "light" || state.kind === "fan" || state.kind === "plug") && !state.on) ||
        (state.kind === "valve" && !state.open) ||
        (state.kind === "speaker" && !state.playing) ||
        (state.kind === "lock" && !state.locked && !state.jammed)
      );
    case "set_temperature":
      return (
        state.kind === "thermostat" &&
        state.target !== undefined &&
        Math.abs(state.target - command.celsius) <= 0.25
      );
    case "set_position":
      // A shutter that starts moving has answered; it takes a while to get there.
      return (
        state.kind === "cover" &&
        (state.moving !== undefined || Math.abs(state.position - command.position) <= 2)
      );
  }
}

export interface PendingCommandsOptions {
  /** How long to wait for the state that shows the command worked, in ms (default 10000). */
  readonly timeoutMs?: number;
  /** Called when no fitting state came in time. */
  readonly onNoAnswer?: (command: Command) => void;
  readonly setTimeout?: (run: () => void, ms: number) => unknown;
  readonly clearTimeout?: (timer: unknown) => void;
}

/** The timer functions every JavaScript host has; the core is built without DOM or Node types. */
const timers = globalThis as unknown as {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
};

type PendingListener = (pending: ReadonlyMap<string, Command>) => void;

/** Keeps the commands that wait for their answer, one per device (the newest wins). */
export class PendingCommands {
  private readonly waiting = new Map<string, { command: Command; timer: unknown }>();
  private readonly listeners = new Set<PendingListener>();
  private readonly setTimer: (run: () => void, ms: number) => unknown;
  private readonly clearTimer: (timer: unknown) => void;

  constructor(private readonly options: PendingCommandsOptions = {}) {
    this.setTimer = options.setTimeout ?? ((run, ms) => timers.setTimeout(run, ms));
    this.clearTimer =
      options.clearTimeout ??
      ((timer) => {
        timers.clearTimeout(timer);
      });
  }

  /** The commands still waiting, by device id. */
  pending(): ReadonlyMap<string, Command> {
    return new Map([...this.waiting].map(([id, w]) => [id, w.command]));
  }

  subscribe(listener: PendingListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A command was sent; it waits until the states answer it or the time is up. */
  start(command: Command): void {
    this.drop(command.deviceId);
    const timer = this.setTimer(() => {
      const still = this.waiting.get(command.deviceId);
      if (still?.command !== command) return;
      this.waiting.delete(command.deviceId);
      this.publish();
      this.options.onNoAnswer?.(command);
    }, this.options.timeoutMs ?? 10_000);
    this.waiting.set(command.deviceId, { command, timer });
    this.publish();
  }

  /** The command could not even be sent: it stops waiting without a message. */
  cancel(command: Command): void {
    if (this.waiting.get(command.deviceId)?.command !== command) return;
    this.drop(command.deviceId);
    this.publish();
  }

  /** New states came in: every command they answer is done. */
  settle(states: DeviceStates): void {
    let changed = false;
    for (const [id, { command }] of this.waiting) {
      if (answered(command, states.get(id))) {
        this.drop(id);
        changed = true;
      }
    }
    if (changed) this.publish();
  }

  /** Stops all timers, e.g. when the view closes. */
  clear(): void {
    for (const id of [...this.waiting.keys()]) this.drop(id);
    this.publish();
  }

  private drop(deviceId: string): void {
    const before = this.waiting.get(deviceId);
    if (!before) return;
    this.clearTimer(before.timer);
    this.waiting.delete(deviceId);
  }

  private publish(): void {
    const pending = this.pending();
    for (const listener of this.listeners) listener(pending);
  }
}
