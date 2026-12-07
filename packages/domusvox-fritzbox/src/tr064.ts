/**
 * Fetching the mesh list from a FRITZ!Box over TR-064 (#522). Runs on the
 * home server only: it holds the FRITZ!Box user's password, which never
 * reaches a browser or the house file.
 *
 * Two steps, both on port 49000 in the home network: the SOAP action
 * Hosts:1 `X_AVM-DE_GetMeshListPath` answers a path with a session id, and a
 * plain GET of that path answers the mesh list JSON. TR-064 asks for HTTP
 * digest authentication (RFC 7616, MD5 with qop=auth), done here by hand so
 * the package needs no dependency.
 */
import { createHash, randomBytes } from "node:crypto";
import type { MeshList } from "./mesh.ts";

export interface FritzBoxAccess {
  /** E.g. "http://fritz.box:49000" or "http://192.168.178.1:49000". */
  readonly url: string;
  /** A FRITZ!Box user with the right "FRITZ!Box settings"; empty for the default user. */
  readonly user: string;
  readonly password: string;
}

const SERVICE = "urn:dslforum-org:service:Hosts:1";
const ACTION = "X_AVM-DE_GetMeshListPath";
const CONTROL = "/upnp/control/hosts";
const TIMEOUT_MS = 10_000;

const md5 = (s: string): string => createHash("md5").update(s).digest("hex");

/** The parameters of a `WWW-Authenticate: Digest …` header. */
export function digestChallenge(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  let rest = header.trimStart();
  if (rest.slice(0, 6).toLowerCase() === "digest") rest = rest.slice(6);
  // key=value or key="value", separated by commas; read by hand, no backtracking.
  let i = 0;
  while (i < rest.length) {
    while (i < rest.length && (rest[i] === " " || rest[i] === "," || rest[i] === "\t")) i++;
    const eq = rest.indexOf("=", i);
    if (eq < 0) break;
    const key = rest.slice(i, eq).trim().toLowerCase();
    let value: string;
    if (rest[eq + 1] === '"') {
      const close = rest.indexOf('"', eq + 2);
      const end = close < 0 ? rest.length : close;
      value = rest.slice(eq + 2, end);
      i = end + 1;
    } else {
      const comma = rest.indexOf(",", eq + 1);
      const end = comma < 0 ? rest.length : comma;
      value = rest.slice(eq + 1, end).trim();
      i = end;
    }
    if (key) out[key] = value;
  }
  return out;
}

/** The `Authorization` header answering a digest challenge. */
export function digestAuthorization(
  challenge: Record<string, string>,
  method: string,
  uri: string,
  user: string,
  password: string,
  cnonce: string = randomBytes(8).toString("hex"),
  nc = "00000001",
): string {
  const realm = challenge.realm ?? "";
  const nonce = challenge.nonce ?? "";
  const ha1 = md5(`${user}:${realm}:${password}`);
  const ha2 = md5(`${method}:${uri}`);
  const qop = (challenge.qop ?? "")
    .split(",")
    .map((q) => q.trim())
    .includes("auth")
    ? "auth"
    : undefined;
  const response = qop
    ? md5(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : md5(`${ha1}:${nonce}:${ha2}`);
  const parts = [
    `username="${user}"`,
    `realm="${realm}"`,
    `nonce="${nonce}"`,
    `uri="${uri}"`,
    `response="${response}"`,
    ...(challenge.opaque ? [`opaque="${challenge.opaque}"`] : []),
    ...(qop ? [`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`] : []),
    `algorithm=MD5`,
  ];
  return `Digest ${parts.join(", ")}`;
}

type Fetch = typeof fetch;

/** A request that answers a digest challenge once. */
async function withDigest(
  fetcher: Fetch,
  access: FritzBoxAccess,
  path: string,
  init: RequestInit,
): Promise<Response> {
  const url = new URL(path, access.url);
  const first = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (first.status !== 401) return first;
  const header = first.headers.get("www-authenticate") ?? "";
  if (!/^\s*Digest/iu.test(header)) return first;
  const authorization = digestAuthorization(
    digestChallenge(header),
    init.method ?? "GET",
    url.pathname + url.search,
    access.user,
    access.password,
  );
  return fetcher(url, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), authorization },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** Why reading failed, in words the settings page can show. */
export class FritzBoxError extends Error {
  constructor(
    readonly reason: "unreachable" | "login" | "answer",
    message: string,
  ) {
    super(message);
    this.name = "FritzBoxError";
  }
}

/** The path the mesh list is served at, e.g. "/meshlist.lua?sid=…". */
export async function meshListPath(
  access: FritzBoxAccess,
  fetcher: Fetch = fetch,
): Promise<string> {
  const body =
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ` +
    `s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">` +
    `<s:Body><u:${ACTION} xmlns:u="${SERVICE}"></u:${ACTION}></s:Body></s:Envelope>`;
  let response: Response;
  try {
    response = await withDigest(fetcher, access, CONTROL, {
      method: "POST",
      headers: {
        "content-type": 'text/xml; charset="utf-8"',
        soapaction: `"${SERVICE}#${ACTION}"`,
      },
      body,
    });
  } catch (error) {
    throw new FritzBoxError("unreachable", `FRITZ!Box not reachable: ${String(error)}`);
  }
  if (response.status === 401) throw new FritzBoxError("login", "FRITZ!Box refused the login");
  const text = await response.text();
  const path = /<NewX_AVM-DE_MeshListPath>([^<]+)<\/NewX_AVM-DE_MeshListPath>/u.exec(text)?.[1];
  if (!response.ok || !path) {
    throw new FritzBoxError(
      "answer",
      `FRITZ!Box gave no mesh list (HTTP ${String(response.status)})`,
    );
  }
  return path.replace(/&amp;/gu, "&");
}

/** The mesh list itself. */
export async function fetchMeshList(
  access: FritzBoxAccess,
  fetcher: Fetch = fetch,
): Promise<MeshList> {
  const path = await meshListPath(access, fetcher);
  let response: Response;
  try {
    response = await fetcher(new URL(path, access.url), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new FritzBoxError("unreachable", `FRITZ!Box not reachable: ${String(error)}`);
  }
  if (!response.ok) {
    throw new FritzBoxError("answer", `FRITZ!Box mesh list: HTTP ${String(response.status)}`);
  }
  try {
    return (await response.json()) as MeshList;
  } catch {
    throw new FritzBoxError("answer", "FRITZ!Box mesh list is not JSON");
  }
}
