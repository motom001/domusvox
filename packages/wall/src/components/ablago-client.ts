/**
 * Talks to Ablago through the DomusVox server (#409): the server keeps
 * Ablago's address and key and asks Ablago; this page never sees the key.
 */
import type { FolderDeadline } from "@domusvox/core";

export interface AblagoInfo {
  readonly set: boolean;
  readonly locked: boolean;
  readonly address?: string;
}

export interface AblagoFolder {
  readonly id: string;
  readonly title: string;
  readonly type?: string;
}

export interface AblagoFolderDetails extends AblagoFolder {
  readonly documents: readonly { readonly id: string; readonly name: string }[];
}

/** Why Ablago could not help, in a word the page turns into a sentence. */
export type AblagoProblem = "address" | "unreachable" | "refused" | "answer" | "missing" | "server";

export class AblagoProblemError extends Error {
  constructor(readonly problem: AblagoProblem) {
    super(problem);
    this.name = "AblagoProblemError";
  }
}

const BASE = "./api/ablago";

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, init);
  } catch {
    throw new AblagoProblemError("server");
  }
  const type = response.headers.get("Content-Type") ?? "";
  if (!type.includes("json")) throw new AblagoProblemError("server");
  const body = (await response.json().catch(() => undefined)) as unknown;
  if (!response.ok) {
    const reason =
      typeof body === "object" && body !== null && "reason" in body ? body.reason : undefined;
    throw new AblagoProblemError(
      reason === "address" ||
        reason === "unreachable" ||
        reason === "refused" ||
        reason === "answer" ||
        reason === "missing"
        ? reason
        : "server",
    );
  }
  return body as T;
}

/** How Ablago is set up; undefined where this copy of DomusVox has no server (the online demo). */
export async function ablagoInfo(): Promise<AblagoInfo | undefined> {
  if (typeof fetch === "undefined") return undefined;
  try {
    return await ask<AblagoInfo>("");
  } catch {
    return undefined;
  }
}

export function connectAblago(address: string, apiKey: string): Promise<AblagoInfo> {
  return ask<AblagoInfo>("", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, apiKey }),
  });
}

export function searchAblago(text: string): Promise<AblagoFolder[]> {
  return ask<AblagoFolder[]>(`/folders?q=${encodeURIComponent(text)}`);
}

export function ablagoFolder(id: string): Promise<AblagoFolderDetails> {
  return ask<AblagoFolderDetails>(`/folders/${encodeURIComponent(id)}`);
}

/** What Ablago will remind of for a folder (#412): planned reminders and open deadlines. */
export function ablagoDeadlines(id: string): Promise<FolderDeadline[]> {
  return ask<FolderDeadline[]>(`/folders/${encodeURIComponent(id)}/deadlines`);
}
