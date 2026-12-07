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
}

/** Why reading failed, in a word the page turns into a sentence. */
export type ReadProblem = "login" | "unreachable" | "answer" | "server";

export class ReadProblemError extends Error {
  constructor(readonly problem: ReadProblem) {
    super(problem);
    this.name = "ReadProblemError";
  }
}

const json = (r: Response) => (r.headers.get("Content-Type") ?? "").includes("json");

/** The systems set up on the server; none when there is no server. */
export async function networkSources(): Promise<NetworkSource[]> {
  try {
    const response = await fetch("./api/network/sources");
    if (!response.ok || !json(response)) return [];
    const body = (await response.json()) as unknown;
    return Array.isArray(body)
      ? body.filter(
          (s): s is NetworkSource =>
            typeof s === "object" &&
            s !== null &&
            typeof (s as NetworkSource).id === "string" &&
            typeof (s as NetworkSource).name === "string",
        )
      : [];
  } catch {
    return [];
  }
}

export async function readNetwork(id: string): Promise<NetworkReading> {
  let response: Response;
  try {
    response = await fetch(`./api/network/${encodeURIComponent(id)}/read`, { method: "POST" });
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
