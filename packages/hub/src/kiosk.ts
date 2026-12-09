/**
 * Fully Kiosk Browser as an optional way to look after a tablet (#417, D61):
 * what a web page cannot do itself, its REST API can (Remote Admin, PLUS
 * licence): restart the app, turn the screen on and off, set the brightness
 * and, on rooted or provisioned tablets, restart the tablet.
 *
 * Address and Remote Admin password are kept on this server in the data
 * folder (tablets/kiosk.json), never sent back to a browser.
 *
 *   GET    /api/tablets/<id>/kiosk          { set, address?, info?, problem? }       (set up)
 *   PUT    /api/tablets/<id>/kiosk          { address, password? }: set up and try   (set up)
 *   DELETE /api/tablets/<id>/kiosk          forget it                                (set up)
 *   POST   /api/tablets/<id>/kiosk/command  { action, value? }                       (set up)
 */
/* The file name is the configured data folder plus a fixed name, never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdir, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import { readJson, sameOrigin, sendJson } from "./server.ts";
import { readSealed, seal } from "./sealed.ts";

export const KIOSK_ACTIONS = [
  "restartApp",
  "screenOn",
  "screenOff",
  "rebootDevice",
  "brightness",
] as const;
export type KioskAction = (typeof KIOSK_ACTIONS)[number];

/** What Fully Kiosk tells about the tablet; every part only if it said so. */
export interface KioskInfo {
  readonly screenOn?: boolean;
  /** 0 to 255, as Fully Kiosk counts it. */
  readonly brightness?: number;
  /** 0 to 100. */
  readonly battery?: number;
  readonly plugged?: boolean;
  readonly version?: string;
  readonly model?: string;
}

export type KioskProblem = "unreachable" | "unauthorized" | "refused" | "error";

export interface KioskView {
  readonly set: boolean;
  readonly address?: string;
  readonly info?: KioskInfo;
  readonly problem?: KioskProblem;
}

interface KioskSetup {
  readonly address: string;
  readonly password: string;
}

/** "http://192.168.1.20:2323": http or https, a host and a port, nothing more. */
export function cleanAddress(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 200) return undefined;
  let url: URL;
  try {
    url = new URL(value.trim().includes("://") ? value.trim() : `http://${value.trim()}`);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (url.username || url.password || (url.pathname !== "/" && url.pathname !== "")) {
    return undefined;
  }
  // Fully Kiosk's Remote Admin listens on 2323 unless changed.
  return `${url.protocol}//${url.hostname}:${url.port || "2323"}`;
}

function pick(data: Record<string, unknown>): KioskInfo {
  const num = (v: unknown) =>
    typeof v === "number"
      ? v
      : typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))
        ? Number(v)
        : undefined;
  const info: {
    screenOn?: boolean;
    brightness?: number;
    battery?: number;
    plugged?: boolean;
    version?: string;
    model?: string;
  } = {};
  if (typeof data.screenOn === "boolean") info.screenOn = data.screenOn;
  const brightness = num(data.screenBrightness);
  if (brightness !== undefined) info.brightness = brightness;
  const battery = num(data.batteryLevel);
  if (battery !== undefined) info.battery = battery;
  if (typeof data.isPlugged === "boolean") info.plugged = data.isPlugged;
  if (typeof data.appVersionName === "string") info.version = data.appVersionName.slice(0, 40);
  if (typeof data.deviceModel === "string") info.model = data.deviceModel.slice(0, 80);
  return info;
}

export class KioskError extends Error {
  constructor(readonly problem: KioskProblem) {
    super(problem);
  }
}

export interface KioskOptions {
  /** The JSON file; leave out to keep the setups in memory only. */
  readonly file?: string | undefined;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

/** The Fully Kiosk setups of the tablets, and the calls to their REST API. */
export class KioskLink {
  private setups = new Map<string, KioskSetup>();
  private readonly fetch: typeof fetch;
  private saving: Promise<void> = Promise.resolve();

  constructor(private readonly options: KioskOptions = {}) {
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async load(): Promise<void> {
    if (!this.options.file) return;
    try {
      const data = JSON.parse(await readSealed(this.options.file)) as Record<string, KioskSetup>;
      this.setups = new Map(
        Object.entries(data).filter(
          ([, s]) => typeof s.address === "string" && typeof s.password === "string",
        ),
      );
    } catch {
      // None set up yet.
    }
  }

  address(id: string): string | undefined {
    return this.setups.get(id)?.address;
  }

  /** Sends one command; resolves with Fully Kiosk's JSON answer. */
  private async call(
    setup: KioskSetup,
    cmd: string,
    params: Readonly<Record<string, string>> = {},
  ): Promise<Record<string, unknown>> {
    const url = new URL(setup.address);
    url.search = new URLSearchParams({
      cmd,
      type: "json",
      password: setup.password,
      ...params,
    }).toString();
    let response: Response;
    try {
      response = await this.fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 5000),
        redirect: "error",
      });
    } catch {
      throw new KioskError("unreachable");
    }
    if (response.status === 401 || response.status === 403) throw new KioskError("unauthorized");
    if (!response.ok) throw new KioskError("error");
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new KioskError("error");
    }
    if (typeof data !== "object" || data === null) throw new KioskError("error");
    const answer = data as Record<string, unknown>;
    if (answer.status === "Error") {
      const text = typeof answer.statustext === "string" ? answer.statustext : "";
      throw new KioskError(/password/iu.test(text) ? "unauthorized" : "refused");
    }
    return answer;
  }

  async info(id: string): Promise<KioskView> {
    const setup = this.setups.get(id);
    if (!setup) return { set: false };
    try {
      return {
        set: true,
        address: setup.address,
        info: pick(await this.call(setup, "deviceInfo")),
      };
    } catch (error) {
      return {
        set: true,
        address: setup.address,
        problem: error instanceof KioskError ? error.problem : "error",
      };
    }
  }

  /** Sets up (or changes) a tablet's Fully Kiosk and asks it once. An empty password keeps the old one. */
  async save(id: string, address: string, password: string): Promise<KioskView> {
    const before = this.setups.get(id);
    const secret = password !== "" ? password : before?.password;
    if (!secret) throw new KioskError("unauthorized");
    this.setups.set(id, { address, password: secret });
    await this.write();
    return this.info(id);
  }

  async remove(id: string): Promise<void> {
    this.setups.delete(id);
    await this.write();
  }

  async command(id: string, action: KioskAction, value?: number): Promise<void> {
    const setup = this.setups.get(id);
    if (!setup) throw new KioskError("error");
    if (action === "brightness") {
      const level = Math.round(Math.min(255, Math.max(0, value ?? 128)));
      await this.call(setup, "setStringSetting", { key: "screenBrightness", value: String(level) });
      return;
    }
    await this.call(setup, action);
  }

  private write(): Promise<void> {
    const file = this.options.file;
    if (!file) return Promise.resolve();
    const text = `${JSON.stringify(Object.fromEntries(this.setups), null, 2)}\n`;
    this.saving = this.saving
      .catch(() => undefined)
      .then(async () => {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        const temp = `${file}.tmp`;
        await writeFile(temp, seal(text), { mode: 0o600 });
        await rename(temp, file);
      });
    return this.saving;
  }
}

/** Answers /api/tablets/<id>/kiosk…; returns false for every other path. Call accessGate() first. */
export async function handleKioskRequest(
  req: IncomingMessage,
  res: ServerResponse,
  kiosk: KioskLink,
  known: (id: string) => boolean,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  const match = /^\/api\/tablets\/([\w-]{1,64})\/kiosk(\/command)?$/u.exec(path);
  const id = match?.[1];
  if (!id) return false;
  const method = req.method ?? "GET";
  if (!known(id)) {
    sendJson(res, 404, { error: "No such tablet." }, headers);
    return true;
  }
  if (method !== "GET" && !sameOrigin(req)) {
    sendJson(res, 403, { error: "Only from DomusVox itself." }, headers);
    return true;
  }

  if (match[2]) {
    if (method !== "POST") return notAllowed(res, headers);
    const data = (await readJson(req)) as { action?: unknown; value?: unknown } | undefined;
    const action = data?.action as KioskAction;
    if (!KIOSK_ACTIONS.includes(action)) {
      sendJson(res, 400, { error: "Not a command DomusVox understands." }, headers);
      return true;
    }
    try {
      await kiosk.command(id, action, typeof data?.value === "number" ? data.value : undefined);
      sendJson(res, 200, { done: action }, headers);
    } catch (error) {
      const problem = error instanceof KioskError ? error.problem : "error";
      sendJson(res, 502, { error: "Fully Kiosk did not do it.", reason: problem }, headers);
    }
    return true;
  }

  if (method === "GET") {
    sendJson(res, 200, await kiosk.info(id), headers);
    return true;
  }
  if (method === "PUT") {
    const data = (await readJson(req)) as { address?: unknown; password?: unknown } | undefined;
    const address = cleanAddress(data?.address);
    const password = typeof data?.password === "string" ? data.password.slice(0, 200) : "";
    if (!address) {
      sendJson(
        res,
        400,
        { error: "Enter the address of Fully Kiosk, e.g. 192.168.1.20:2323." },
        headers,
      );
      return true;
    }
    try {
      sendJson(res, 200, await kiosk.save(id, address, password), headers);
    } catch {
      sendJson(
        res,
        400,
        { error: "Enter the Remote Admin password.", reason: "password" },
        headers,
      );
    }
    return true;
  }
  if (method === "DELETE") {
    await kiosk.remove(id);
    res.writeHead(204, headers).end();
    return true;
  }
  return notAllowed(res, headers);
}

function notAllowed(res: ServerResponse, headers: Readonly<Record<string, string>>): true {
  sendJson(res, 405, { error: "Not allowed." }, headers);
  return true;
}
