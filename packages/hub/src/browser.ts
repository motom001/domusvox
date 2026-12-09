/**
 * The views' one connection to the DomusVox core (D53): devices and states of
 * every smart home system, live, and commands. A view never talks to Homey or
 * another system itself, so keys stay on the server.
 */
import type {
  CameraPicture,
  Command,
  DeviceState,
  DeviceStates,
  Integration,
  StatesListener,
} from "@domusvox/core";
import type {
  CommandAccepted,
  CommandFailed,
  HubDevice,
  HubStatus,
  SourceLocation,
} from "./messages.ts";

/** Minimal EventSource, so tests can pass a fake one. */
export interface EventSourceLike {
  addEventListener(type: string, listener: (event: { data: string }) => void): void;
  onerror: (() => void) | null;
  close(): void;
}

export interface CoreLinkOptions {
  /** Where the DomusVox server is; "" or "." for the server the page came from. */
  readonly base?: string;
  /** Only the systems of this home (#47); every system when left out. */
  readonly home?: string | undefined;
  readonly fetch?: typeof fetch;
  readonly eventSource?: (url: string) => EventSourceLike;
}

/** Every device's state by its id, and by the ids it has in other systems (#48). */
export function statesOf(status: HubStatus): Map<string, DeviceState> {
  return new Map(
    status.devices.flatMap((d) => [d.id, ...(d.aliases ?? [])].map((id) => [id, d.state] as const)),
  );
}

export class CoreLink implements Integration {
  readonly id = "core";
  private current: HubStatus;
  private states_: Map<string, DeviceState>;
  private readonly listeners = new Set<StatesListener>();
  private readonly statusListeners = new Set<(status: HubStatus) => void>();
  private readonly failedListeners = new Set<(failed: CommandFailed) => void>();
  private events: EventSourceLike | undefined;
  private readonly base: string;
  private readonly fetch: typeof fetch;

  constructor(
    initial: HubStatus,
    private readonly options: CoreLinkOptions = {},
  ) {
    this.current = initial;
    this.states_ = statesOf(initial);
    this.base = options.base ?? "";
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Starts listening to the core; the browser reconnects the stream by itself. */
  start(): void {
    if (this.events) return;
    const open =
      this.options.eventSource ?? ((u: string) => new EventSource(u) as unknown as EventSourceLike);
    const events = open(`${this.base}/api/devices/events${homeQuery(this.options.home)}`);
    this.events = events;
    events.addEventListener("status", (event) => {
      try {
        this.update(JSON.parse(event.data) as HubStatus);
      } catch {
        // not a status: ignore it
      }
    });
    events.addEventListener("command", (event) => {
      try {
        const failed = JSON.parse(event.data) as CommandFailed;
        for (const listener of this.failedListeners) listener(failed);
      } catch {
        // not a command event: ignore it
      }
    });
    events.onerror = () => {
      // The DomusVox server itself is gone (or restarting): nobody can say how the
      // devices are. What it last said about each system stays.
      this.update({
        ...this.current,
        devices: this.current.devices.map((d) => ({
          ...d,
          state: { kind: "unavailable", offline: "DomusVox" },
        })),
      });
    };
  }

  stop(): void {
    this.events?.close();
    this.events = undefined;
  }

  status(): HubStatus {
    return this.current;
  }

  /** Called on every change of devices, states or connections. */
  onStatus(listener: (status: HubStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /** Called when a system refused or could not carry out a command. */
  onCommandFailed(listener: (failed: CommandFailed) => void): () => void {
    this.failedListeners.add(listener);
    return () => this.failedListeners.delete(listener);
  }

  states(): DeviceStates {
    return this.states_;
  }

  subscribe(listener: StatesListener): () => void {
    this.listeners.add(listener);
    listener(this.states_);
    return () => this.listeners.delete(listener);
  }

  /** A device by its id, or by an id it has in another system (#48). */
  private device(deviceId: string): HubDevice | undefined {
    return this.current.devices.find((d) => d.id === deviceId || d.aliases?.includes(deviceId));
  }

  sourceName(deviceId: string): string | undefined {
    const source = this.device(deviceId)?.source;
    return this.current.sources.find((s) => s.id === source)?.name;
  }

  /** A camera's picture through this server (#438), if its system has one. */
  picture(deviceId: string): CameraPicture | undefined {
    const kind = this.device(deviceId)?.picture;
    if (!kind) return undefined;
    const at = `${this.base}/api/devices/${encodeURIComponent(deviceId)}`;
    return { still: `${at}/picture`, ...(kind === "live" ? { live: `${at}/live` } : {}) };
  }

  /** A doorbell's camera, as its system knows it (#264). */
  cameraOf(deviceId: string): string | undefined {
    return this.device(deviceId)?.camera;
  }

  /** Sends a command; resolves with its id once the core accepted it. */
  async execute(command: Command): Promise<void> {
    await this.send(command);
  }

  async send(command: Command): Promise<CommandAccepted> {
    const response = await this.fetch(`${this.base}/api/devices/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command),
    });
    if (response.status !== 202) throw new Error(`Command not accepted (${response.status})`);
    return (await response.json()) as CommandAccepted;
  }

  private update(status: HubStatus): void {
    this.current = status;
    this.states_ = statesOf(status);
    for (const listener of this.listeners) listener(this.states_);
    for (const listener of this.statusListeners) listener(status);
  }
}

/** "?home=<id>" for a home, nothing without one. */
function homeQuery(home: string | undefined): string {
  return home ? `?home=${encodeURIComponent(home)}` : "";
}

/**
 * Asks the DomusVox server for its devices. Resolves to undefined when there
 * is no server part (a static copy such as the demo on GitHub Pages) or no
 * smart home system is set up there.
 */
export async function coreStatus(
  options: {
    readonly base?: string;
    readonly fetch?: typeof fetch;
    readonly timeoutMs?: number;
    /** Only the systems of this home (#47); every system when left out. */
    readonly home?: string | undefined;
  } = {},
): Promise<HubStatus | undefined> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  try {
    const response = await doFetch(`${options.base ?? ""}/api/devices${homeQuery(options.home)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs ?? 2000),
    });
    if (!response.ok) return undefined;
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("json")) return undefined;
    const status = (await response.json()) as HubStatus;
    return Array.isArray(status.sources) && status.sources.length > 0 ? status : undefined;
  } catch {
    return undefined;
  }
}

/** One kind of smart home system and how it is set up (GET /api/sources). */
export interface SourceSetupView {
  readonly id: string;
  readonly name: string;
  readonly fields: readonly string[];
  readonly set: boolean;
  readonly locked: boolean;
  readonly values: Readonly<Record<string, string>>;
  readonly kept: "disk" | "memory";
  readonly status?: {
    readonly connected: boolean;
    readonly problem?: "unauthorized" | "unreachable" | "error";
  };
  /** Other homes this kind of system is set up for (#47), by id. */
  readonly elsewhere?: readonly string[];
  /** Where the connected system says the house is (#366): to suggest the address. */
  readonly location?: SourceLocation;
}

interface FetchOptions {
  readonly base?: string;
  readonly fetch?: typeof fetch;
  /** The home the systems belong to (#47). */
  readonly home?: string | undefined;
}

/** The smart home systems this DomusVox server can connect; undefined without a server part. */
export async function sourceSetups(
  options: FetchOptions = {},
): Promise<SourceSetupView[] | undefined> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  try {
    const response = await doFetch(`${options.base ?? ""}/api/sources${homeQuery(options.home)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(3000),
    });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.includes("json")) return undefined;
    const setups = (await response.json()) as unknown;
    return Array.isArray(setups) ? (setups as SourceSetupView[]) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Sets a system up on the server, or changes it, and resolves with how it
 * answered. A secret left empty keeps the one the server already has.
 */
export async function saveSource(
  id: string,
  values: Readonly<Record<string, string>>,
  options: FetchOptions = {},
): Promise<SourceSetupView> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const response = await doFetch(sourceUrl(id, options), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ values }),
  });
  if (!response.ok) throw new Error(`Not saved (${response.status})`);
  return (await response.json()) as SourceSetupView;
}

/** Takes a system over from another home into the one in the options (#47). */
export async function moveSource(
  id: string,
  from: string,
  options: FetchOptions = {},
): Promise<SourceSetupView> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const response = await doFetch(sourceUrl(id, options), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from }),
  });
  if (!response.ok) throw new Error(`Not moved (${response.status})`);
  return (await response.json()) as SourceSetupView;
}

function sourceUrl(id: string, options: FetchOptions): string {
  return `${options.base ?? ""}/api/sources/${encodeURIComponent(id)}${homeQuery(options.home)}`;
}

/** Takes a system away from the server. */
export async function removeSource(id: string, options: FetchOptions = {}): Promise<void> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const response = await doFetch(sourceUrl(id, options), {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
  });
  if (!response.ok) throw new Error(`Not removed (${response.status})`);
}

/** A smart home system the server found in the home network (GET /api/discover, #366). */
export interface FoundSmartHome {
  readonly system: "home-assistant" | "homey";
  readonly name: string;
  readonly host: string;
  readonly port: number;
  readonly url?: string;
  /** Homey's id, for the link to its API keys page. */
  readonly id?: string;
}

/**
 * Asks the server to look for smart home systems in the home network. Resolves
 * with an empty list when nothing answers or there is no server part.
 */
export async function findSmartHomes(options: FetchOptions = {}): Promise<FoundSmartHome[]> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  try {
    const response = await doFetch(`${options.base ?? ""}/api/discover`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.includes("json")) return [];
    const body = (await response.json()) as { found?: unknown };
    return Array.isArray(body.found)
      ? ((body.found as Record<string, unknown>[]).filter(
          (found) =>
            (found.system === "homey" || found.system === "home-assistant") &&
            typeof found.name === "string" &&
            typeof found.host === "string" &&
            Number.isInteger(found.port),
        ) as unknown as FoundSmartHome[])
      : [];
  } catch {
    return [];
  }
}

/** A connected smart home system that knows where the house is (#366). */
export interface SmartHomeLocation {
  /** The system's name, as people know it: "Homey". */
  readonly name: string;
  readonly location: SourceLocation;
}

/** The first connected system with a location, to suggest the address from. */
export function smartHomeLocation(
  setups: readonly SourceSetupView[] | undefined,
): SmartHomeLocation | undefined {
  const setup = setups?.find((s) => s.status?.connected && s.location);
  return setup?.location ? { name: setup.name, location: setup.location } : undefined;
}
