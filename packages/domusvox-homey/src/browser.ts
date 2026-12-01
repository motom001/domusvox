/**
 * The Homey integration as the Hallway View sees it: it talks only to the
 * DomusVox server it was loaded from (/api/homey/), never to the Homey Pro
 * itself, so the API key stays on that server.
 */
import type {
  Command,
  DeviceState,
  DeviceStates,
  Integration,
  StatesListener,
} from "@domusvox/core";
import type { BridgedDevice } from "./homey.ts";

/** The answer of GET /api/homey/status and of every event on /api/homey/events. */
export type HomeyStatusMessage =
  | { readonly configured: false }
  | {
      readonly configured: true;
      readonly connected: boolean;
      readonly problem?: "unauthorized" | "unreachable" | "error";
      readonly devices: readonly BridgedDevice[];
    };

function statesOf(devices: readonly BridgedDevice[]): Map<string, DeviceState> {
  return new Map(devices.map((d) => [d.id, d.state]));
}

/** Minimal EventSource, so tests can pass a fake one. */
export interface EventSourceLike {
  onmessage: ((event: { data: string }) => void) | null;
  onerror: (() => void) | null;
  close(): void;
}

export interface HomeyIntegrationOptions {
  /** Where the DomusVox server is; "" for the server the page came from. */
  readonly base?: string;
  readonly fetch?: typeof fetch;
  readonly eventSource?: (url: string) => EventSourceLike;
}

export class HomeyIntegration implements Integration {
  readonly id = "homey";
  private current: Map<string, DeviceState>;
  private connected: boolean;
  private readonly listeners = new Set<StatesListener>();
  private readonly connectionListeners = new Set<(connected: boolean) => void>();
  private source: EventSourceLike | undefined;
  private readonly base: string;
  private readonly fetch: typeof fetch;

  constructor(
    initial: Extract<HomeyStatusMessage, { configured: true }>,
    private readonly options: HomeyIntegrationOptions = {},
  ) {
    this.current = statesOf(initial.devices);
    this.connected = initial.connected;
    this.base = options.base ?? "";
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Starts listening to the server; the browser reconnects the stream by itself. */
  start(): void {
    if (this.source) return;
    const url = `${this.base}/api/homey/events`;
    const open =
      this.options.eventSource ?? ((u: string) => new EventSource(u) as unknown as EventSourceLike);
    const source = open(url);
    this.source = source;
    source.onmessage = (event) => {
      let message: HomeyStatusMessage;
      try {
        message = JSON.parse(event.data) as HomeyStatusMessage;
      } catch {
        return;
      }
      if (!message.configured) return;
      this.update(statesOf(message.devices), message.connected);
    };
    source.onerror = () => {
      // The DomusVox server itself is gone: nobody can say how the devices are.
      const unknown = new Map<string, DeviceState>();
      for (const id of this.current.keys()) unknown.set(id, { kind: "unavailable" });
      this.update(unknown, false);
    };
  }

  stop(): void {
    this.source?.close();
    this.source = undefined;
  }

  isConnected(): boolean {
    return this.connected;
  }

  onConnection(listener: (connected: boolean) => void): () => void {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  }

  states(): DeviceStates {
    return this.current;
  }

  subscribe(listener: StatesListener): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  }

  async execute(command: Command): Promise<void> {
    const response = await this.fetch(`${this.base}/api/homey/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command),
    });
    if (!response.ok) throw new Error(`Homey command failed (${response.status})`);
  }

  private update(states: Map<string, DeviceState>, connected: boolean): void {
    this.current = states;
    for (const listener of this.listeners) listener(states);
    if (connected !== this.connected) {
      this.connected = connected;
      for (const listener of this.connectionListeners) listener(connected);
    }
  }
}

/**
 * Asks the DomusVox server whether Homey is set up there. Resolves to the
 * status (with the devices) or undefined when there is no Homey: a static
 * copy of DomusVox (the demo on GitHub Pages) has no /api at all.
 */
export async function homeyStatus(
  options: {
    readonly base?: string;
    readonly fetch?: typeof fetch;
    readonly timeoutMs?: number;
  } = {},
): Promise<Extract<HomeyStatusMessage, { configured: true }> | undefined> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  try {
    const response = await doFetch(`${options.base ?? ""}/api/homey/status`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs ?? 2000),
    });
    if (!response.ok) return undefined;
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("json")) return undefined;
    const status = (await response.json()) as HomeyStatusMessage;
    return status.configured ? status : undefined;
  } catch {
    return undefined;
  }
}
