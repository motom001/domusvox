/**
 * Fetching a site's devices from an Omada controller over its Open API
 * (#525). Runs on the home server only: it holds the client secret.
 *
 * Client credentials (Omada: Settings → Platform Integration → Open API,
 * "Client" mode with viewer rights) give an access token; with it the sites,
 * the devices of the chosen site and each access point's radios are read.
 * Nothing is ever written to the controller.
 */
import type { OmadaDevice, OmadaRadios } from "./omada.ts";

export interface OmadaAccess {
  /** The controller, e.g. "https://omada.local:8043". */
  readonly url: string;
  readonly omadacId: string;
  readonly clientId: string;
  readonly clientSecret: string;
  /** The site's name or id; the first site if left out. */
  readonly site?: string;
}

type Fetch = typeof fetch;
const TIMEOUT_MS = 10_000;

/** Why reading failed, in words the settings page can show. */
export class OmadaError extends Error {
  constructor(
    readonly reason: "unreachable" | "login" | "answer",
    message: string,
  ) {
    super(message);
    this.name = "OmadaError";
  }
}

interface Envelope<T> {
  readonly errorCode?: number;
  readonly msg?: string;
  readonly result?: T;
}

/** The address without slashes at the end, read without a regular expression. */
function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === "/") end--;
  return url.slice(0, end);
}

async function call<T>(fetcher: Fetch, url: URL, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new OmadaError("unreachable", `Omada controller not reachable: ${String(error)}`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new OmadaError("login", "Omada refused the login");
  }
  let body: Envelope<T>;
  try {
    body = (await response.json()) as Envelope<T>;
  } catch {
    throw new OmadaError("answer", `Omada answered no JSON (HTTP ${String(response.status)})`);
  }
  if (body.errorCode !== 0 || body.result === undefined) {
    // -44106 and its neighbours: wrong client id or secret, or a token that ran out.
    const login =
      typeof body.errorCode === "number" && body.errorCode <= -44100 && body.errorCode > -44200;
    throw new OmadaError(
      login ? "login" : "answer",
      `Omada: ${body.msg ?? "error"} (${String(body.errorCode)})`,
    );
  }
  return body.result;
}

/** Everything that is read from one site: the devices, and each access point's radios by MAC. */
export interface OmadaSite {
  readonly devices: readonly OmadaDevice[];
  readonly radios: Readonly<Record<string, OmadaRadios>>;
}

export async function fetchOmadaSite(
  access: OmadaAccess,
  fetcher: Fetch = fetch,
): Promise<OmadaSite> {
  const base = withoutTrailingSlashes(access.url);
  const at = (path: string) => new URL(`${base}${path}`);
  const id = encodeURIComponent(access.omadacId);

  const token = await call<{ accessToken: string }>(
    fetcher,
    at("/openapi/authorize/token?grant_type=client_credentials"),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        omadacId: access.omadacId,
        client_id: access.clientId,
        client_secret: access.clientSecret,
      }),
    },
  );
  const headers = { authorization: `AccessToken=${token.accessToken}` };

  const sites = await call<{ data?: { siteId: string; name?: string }[] }>(
    fetcher,
    at(`/openapi/v1/${id}/sites?page=1&pageSize=100`),
    { headers },
  );
  const site =
    (sites.data ?? []).find((s) => s.siteId === access.site || s.name === access.site) ??
    (access.site ? undefined : sites.data?.[0]);
  if (!site) throw new OmadaError("answer", `Omada has no site ${access.site ?? ""}`.trim());
  const siteId = encodeURIComponent(site.siteId);

  const list = await call<{ data?: OmadaDevice[] }>(
    fetcher,
    at(`/openapi/v1/${id}/sites/${siteId}/devices?page=1&pageSize=1000`),
    { headers },
  );
  const devices = list.data ?? [];
  const radios: Record<string, OmadaRadios> = {};
  for (const ap of devices.filter((d) => d.type === "ap")) {
    try {
      radios[ap.mac] = await call<OmadaRadios>(
        fetcher,
        at(`/openapi/v1/${id}/sites/${siteId}/aps/${encodeURIComponent(ap.mac)}/radios`),
        { headers },
      );
    } catch (error) {
      // An access point that is offline has no radios to tell; the others still count.
      if (error instanceof OmadaError && error.reason === "answer") continue;
      throw error;
    }
  }
  return { devices, radios };
}
