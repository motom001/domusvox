/**
 * Looking after tablets from the Workbench (#416, D61): what a web page can
 * do by itself. Each paired tablet keeps an event stream open; through it the
 * server knows it is online and sends it commands. The tablet reports its
 * version, page and, where the browser tells it, its battery.
 *
 *   GET  /api/me/events              Server-Sent Events for this tablet: "command"   (view)
 *   POST /api/me/report              { version?, page?, wall?, battery? }             (view)
 *   GET  /api/tablets/status         { <id>: { online, report? } }                    (set up)
 *   POST /api/tablets/<id>/command   { action: "reload" | "start" | "wake" }          (set up)
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Requester } from "./access.ts";
import { readJson, sameOrigin, sendJson } from "./server.ts";

export const TABLET_ACTIONS = ["reload", "start", "wake"] as const;
export type TabletAction = (typeof TABLET_ACTIONS)[number];

/** What a tablet says about itself; every part is optional. */
export interface TabletReport {
  readonly version?: string;
  /** The page it shows, e.g. "/" or "/house-3d.html". */
  readonly page?: string;
  readonly wall?: boolean;
  /** 0 to 1, only where the browser has the Battery Status API. */
  readonly battery?: { readonly level: number; readonly charging: boolean };
  /** When the server got it. */
  readonly at: string;
}

export interface TabletStatus {
  readonly online: boolean;
  readonly report?: TabletReport;
}

type Send = (event: string, data: unknown) => void;

/** Which tablets have their event stream open, and what they reported. */
export class TabletPresence {
  private readonly streams = new Map<string, Set<Send>>();
  private readonly reports = new Map<string, TabletReport>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Adds a stream of a tablet; returns a function that removes it. */
  connect(id: string, send: Send): () => void {
    let set = this.streams.get(id);
    if (!set) {
      set = new Set();
      this.streams.set(id, set);
    }
    set.add(send);
    return () => {
      set.delete(send);
      if (set.size === 0) this.streams.delete(id);
    };
  }

  report(id: string, report: Omit<TabletReport, "at">): void {
    this.reports.set(id, { ...report, at: new Date(this.now()).toISOString() });
  }

  /** Sends a command to every open stream of a tablet; false if it is not online. */
  command(id: string, action: TabletAction): boolean {
    const set = this.streams.get(id);
    if (!set || set.size === 0) return false;
    for (const send of set) send("command", { action });
    return true;
  }

  status(ids: readonly string[]): Record<string, TabletStatus> {
    const result: Record<string, TabletStatus> = {};
    for (const id of ids) {
      const report = this.reports.get(id);
      result[id] = { online: this.streams.has(id), ...(report && { report }) };
    }
    return result;
  }

  /** Forgets a removed tablet and closes nothing: its key no longer works anyway. */
  forget(id: string): void {
    this.reports.delete(id);
  }
}

/** A report from a request; undefined if it is not one. */
export function parseReport(data: unknown): Omit<TabletReport, "at"> | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const d = data as Record<string, unknown>;
  const report: {
    version?: string;
    page?: string;
    wall?: boolean;
    battery?: { level: number; charging: boolean };
  } = {};
  if (typeof d.version === "string" && /^[\w.+-]{1,40}$/u.test(d.version)) {
    report.version = d.version;
  }
  if (typeof d.page === "string" && /^\/[\w./-]{0,80}$/u.test(d.page)) report.page = d.page;
  if (typeof d.wall === "boolean") report.wall = d.wall;
  const b = d.battery as { level?: unknown; charging?: unknown } | undefined;
  if (
    b &&
    typeof b.level === "number" &&
    b.level >= 0 &&
    b.level <= 1 &&
    typeof b.charging === "boolean"
  ) {
    report.battery = { level: Math.round(b.level * 100) / 100, charging: b.charging };
  }
  return report;
}

/**
 * Answers the requests above; returns false for every other path. Call
 * accessGate() first: it checks the roles.
 */
export async function handleTabletCareRequest(
  req: IncomingMessage,
  res: ServerResponse,
  presence: TabletPresence,
  requester: Requester,
  ids: () => readonly string[],
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  const method = req.method ?? "GET";

  if (path === "/api/me/events" && method === "GET") {
    res.writeHead(200, {
      ...headers,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    res.write(": hello\n\n");
    // A browser that is not a paired tablet (open server) gets a quiet stream.
    const id = requester.tablet?.id;
    const remove = id
      ? presence.connect(id, (event, data) => {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        })
      : () => undefined;
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
    req.on("close", () => {
      clearInterval(keepAlive);
      remove();
    });
    return true;
  }

  if (path === "/api/me/report") {
    if (method !== "POST") return false;
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: "Only from DomusVox itself." }, headers);
      return true;
    }
    const report = parseReport(await readJson(req));
    if (!report) {
      sendJson(res, 400, { error: "Not a report DomusVox understands." }, headers);
      return true;
    }
    if (requester.tablet) presence.report(requester.tablet.id, report);
    res.writeHead(204, headers).end();
    return true;
  }

  if (path === "/api/tablets/status" && method === "GET") {
    sendJson(res, 200, presence.status(ids()), headers);
    return true;
  }

  const command = /^\/api\/tablets\/([\w-]{1,64})\/command$/u.exec(path);
  if (command?.[1] && method === "POST") {
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: "Only from DomusVox itself." }, headers);
      return true;
    }
    const data = (await readJson(req)) as { action?: unknown } | undefined;
    const action = data?.action;
    if (!TABLET_ACTIONS.includes(action as TabletAction)) {
      sendJson(res, 400, { error: "Not a command DomusVox understands." }, headers);
      return true;
    }
    if (!presence.command(command[1], action as TabletAction)) {
      sendJson(res, 409, { error: "This tablet is not online.", reason: "offline" }, headers);
      return true;
    }
    sendJson(res, 202, { sent: action }, headers);
    return true;
  }
  return false;
}
