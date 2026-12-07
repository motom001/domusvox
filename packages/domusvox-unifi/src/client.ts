/**
 * Fetching a site's devices from a UniFi console over the Network
 * integration API (#525). Runs on the home server only: it holds the API key.
 *
 * The key is made in UniFi Network under Settings → Control Plane →
 * Integrations. The console answers at
 * `https://<console>/proxy/network/integration/v1/…` with the header
 * `X-API-KEY`. Nothing is ever written to the console.
 */
import type { UnifiDevice } from "./unifi.ts";

export interface UnifiAccess {
  /** The console, e.g. "https://192.168.1.1". */
  readonly url: string;
  readonly apiKey: string;
  /** The site's name or id; the first site if left out. */
  readonly site?: string;
}

type Fetch = typeof fetch;
const TIMEOUT_MS = 10_000;
const PAGE = 200;

/** Why reading failed, in words the settings page can show. */
export class UnifiError extends Error {
  constructor(
    readonly reason: "unreachable" | "login" | "answer",
    message: string,
  ) {
    super(message);
    this.name = "UnifiError";
  }
}

/** The address without slashes at the end, read without a regular expression. */
function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === "/") end--;
  return url.slice(0, end);
}

async function get<T>(fetcher: Fetch, access: UnifiAccess, path: string): Promise<T> {
  const url = new URL(`${withoutTrailingSlashes(access.url)}/proxy/network/integration/v1${path}`);
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { "x-api-key": access.apiKey, accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new UnifiError("unreachable", `UniFi console not reachable: ${String(error)}`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new UnifiError("login", "UniFi refused the API key");
  }
  if (!response.ok) throw new UnifiError("answer", `UniFi: HTTP ${String(response.status)}`);
  try {
    return (await response.json()) as T;
  } catch {
    throw new UnifiError("answer", "UniFi answered no JSON");
  }
}

interface Page<T> {
  readonly data?: readonly T[];
  readonly totalCount?: number;
}

async function all<T>(fetcher: Fetch, access: UnifiAccess, path: string): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await get<Page<T>>(
      fetcher,
      access,
      `${path}?offset=${String(offset)}&limit=${String(PAGE)}`,
    );
    out.push(...(page.data ?? []));
    const total = page.totalCount ?? out.length;
    if ((page.data ?? []).length < PAGE || out.length >= total) return out;
  }
}

/** The devices of the site, each with its details (uplink, radios). */
export async function fetchUnifiDevices(
  access: UnifiAccess,
  fetcher: Fetch = fetch,
): Promise<UnifiDevice[]> {
  const sites = await all<{ id: string; name?: string }>(fetcher, access, "/sites");
  const site =
    sites.find((s) => s.id === access.site || s.name === access.site) ??
    (access.site ? undefined : sites[0]);
  if (!site) throw new UnifiError("answer", `UniFi has no site ${access.site ?? ""}`.trim());
  const siteId = encodeURIComponent(site.id);
  const list = await all<{ id: string }>(fetcher, access, `/sites/${siteId}/devices`);
  const details: UnifiDevice[] = [];
  for (const d of list) {
    details.push(
      await get<UnifiDevice>(
        fetcher,
        access,
        `/sites/${siteId}/devices/${encodeURIComponent(d.id)}`,
      ),
    );
  }
  return details;
}
