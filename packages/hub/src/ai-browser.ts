/**
 * The Workbench's side of AI assistants (#497, D66): the keys an AI uses for
 * the MCP server and the log of what they did. No Node.js here.
 */
import type { AiHidden, AiKeyInfo, AiLogEntry, AiRight } from "./ai-keys.ts";

export type { AiHidden, AiKeyInfo, AiLogEntry, AiRight } from "./ai-keys.ts";

interface FetchOptions {
  readonly base?: string;
  readonly fetch?: typeof fetch;
}

const doFetch = (options: FetchOptions): typeof fetch =>
  options.fetch ?? globalThis.fetch.bind(globalThis);

export class AiKeyError extends Error {
  constructor(readonly status: number) {
    super(`AI keys: HTTP ${String(status)}`);
    this.name = "AiKeyError";
  }
}

/** The keys and the newest log entries. */
export async function listAiKeys(
  options: FetchOptions = {},
): Promise<{ readonly keys: readonly AiKeyInfo[]; readonly log: readonly AiLogEntry[] }> {
  const response = await doFetch(options)(`${options.base ?? ""}/api/ai-keys`, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new AiKeyError(response.status);
  return (await response.json()) as { keys: AiKeyInfo[]; log: AiLogEntry[] };
}

/** Creates a key; the key comes back once and is never shown again. */
export async function createAiKey(
  request: {
    readonly name: string;
    readonly right: AiRight;
    readonly hide: readonly AiHidden[];
    readonly days?: number | undefined;
  },
  options: FetchOptions = {},
): Promise<{ readonly key: string; readonly info: AiKeyInfo }> {
  const response = await doFetch(options)(`${options.base ?? ""}/api/ai-keys`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new AiKeyError(response.status);
  return (await response.json()) as { key: string; info: AiKeyInfo };
}

/** Removes a key; it stops working at once. */
export async function removeAiKey(id: string, options: FetchOptions = {}): Promise<void> {
  const response = await doFetch(options)(
    `${options.base ?? ""}/api/ai-keys/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  if (!response.ok && response.status !== 404) throw new AiKeyError(response.status);
}

/**
 * What an MCP client needs: the server's address and the header with the key,
 * as the configuration most clients read ("mcpServers").
 */
export function mcpClientConfig(server: string, key: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        domusvox: {
          type: "http",
          url: new URL("mcp", server.endsWith("/") ? server : `${server}/`).href,
          headers: { Authorization: `Bearer ${key}` },
        },
      },
    },
    null,
    2,
  );
}
