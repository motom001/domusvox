/**
 * Asks the DomusVox server for readings of the home network (#467): the
 * server keeps the FRITZ!Box password, the Omada secret or the UniFi key and
 * asks the system; this page never sees them. Without a server (the online
 * demo) there are simply no sources.
 */
import type { NetworkReading } from "@domusvox/core";

export interface NetworkSource {
  readonly id: string;
  readonly name: string;
  /** The home it belongs to; missing: no home yet, so it shows in every home. */
  readonly home?: string | undefined;
}

/** "?home=<id>" for the open home, nothing without one. */
const inHome = (home: string | undefined) => (home ? `?home=${encodeURIComponent(home)}` : "");

/** Why reading failed, in a word the page turns into a sentence. */
export type ReadProblem = "login" | "unreachable" | "answer" | "server";

export class ReadProblemError extends Error {
  constructor(readonly problem: ReadProblem) {
    super(problem);
    this.name = "ReadProblemError";
  }
}

const json = (r: Response) => (r.headers.get("Content-Type") ?? "").includes("json");

/**
 * The systems set up on the server for this home (and those of no home yet);
 * none when there is no server.
 */
export async function networkSources(home: string | undefined): Promise<NetworkSource[]> {
  try {
    const response = await fetch(`./api/network/sources${inHome(home)}`);
    if (!response.ok || !json(response)) return [];
    const body = (await response.json()) as unknown;
    return Array.isArray(body)
      ? body.filter(
          (s): s is NetworkSource =>
            typeof s === "object" &&
            s !== null &&
            typeof (s as NetworkSource).id === "string" &&
            typeof (s as NetworkSource).name === "string" &&
            ((s as NetworkSource).home === undefined ||
              typeof (s as NetworkSource).home === "string"),
        )
      : [];
  } catch {
    return [];
  }
}

/** Gives a system to this home (take), or lets it go again so it belongs to no home. */
export async function setNetworkHome(id: string, home: string, take: boolean): Promise<void> {
  const response = await fetch(`./api/network/${encodeURIComponent(id)}/home${inHome(home)}`, {
    method: take ? "PUT" : "DELETE",
  });
  if (!response.ok) throw new ReadProblemError("server");
}

export async function readNetwork(id: string, home: string | undefined): Promise<NetworkReading> {
  let response: Response;
  try {
    response = await fetch(`./api/network/${encodeURIComponent(id)}/read${inHome(home)}`, {
      method: "POST",
    });
  } catch {
    throw new ReadProblemError("server");
  }
  if (!json(response)) throw new ReadProblemError("server");
  const body = (await response.json().catch(() => undefined)) as unknown;
  if (!response.ok) {
    const reason =
      typeof body === "object" && body !== null && "reason" in body ? body.reason : undefined;
    throw new ReadProblemError(
      reason === "login" || reason === "unreachable" || reason === "answer" ? reason : "server",
    );
  }
  return body as NetworkReading;
}
