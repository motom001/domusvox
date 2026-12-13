/**
 * Signing in an AI app with OAuth (#497, #683): an app such as Claude adds
 * DomusVox as a connector by its address alone. The person signs in to
 * DomusVox in the browser, with a passkey or a password and a second
 * factor, and says what the app may do. The app then gets a token that
 * acts as that person, with that person's role and home, and never more
 * than an AI key could do ("read" or "suggest").
 *
 * OAuth 2.1 as the MCP authorization spec (2025-11-25) asks for it:
 *
 *   GET  /.well-known/oauth-protected-resource[/mcp]   RFC 9728: where to sign in for /mcp
 *   GET  /.well-known/oauth-authorization-server       RFC 8414: the endpoints below
 *   POST /oauth/register     RFC 7591: an app registers itself (JSON)
 *   GET  /oauth/authorize    authorization code with PKCE (S256 only); opens connect.html
 *   POST /oauth/token        code or refresh token → access token (form encoded)
 *   POST /oauth/revoke       RFC 7009
 *
 *   GET  /api/auth/oauth/requests/<id>   what an app asks for (signed in)
 *   POST /api/auth/oauth/requests/<id>   { allow, right } → { redirect }
 *   GET  /api/ai-keys/connections        the connected apps (set up)
 *   DELETE /api/ai-keys/connections/<id> the app is signed out at once (set up)
 *
 * Only hashes of codes and tokens are kept, in tablets/ai-oauth.json sealed
 * with the server's key. Access tokens live an hour; refresh tokens are
 * replaced on every use and end after 90 days without use. A person who is
 * removed, or who loses the role, takes every connection with them.
 */
/* The file name is the configured data folder plus a fixed name, never text from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import { fenceOf, type Requester } from "./access.ts";
import { cleanShared, type AiKeyInfo, type AiRight, type AiShared } from "./ai-keys.ts";
import type { PersonInfo } from "./persons.ts";
import { readSealed, seal } from "./sealed.ts";
import { readJson, sameOrigin, sendJson } from "./server.ts";

export const ACCESS_PREFIX = "dvxat_";
export const REFRESH_PREFIX = "dvxrt_";
const CODE_PREFIX = "dvxc_";
const CLIENT_PREFIX = "dvxcl_";
const SECRET_PREFIX = "dvxcs_";
/** An access token works this long. */
export const ACCESS_MS = 3600_000;
/** A refresh token ends after this long without use. */
export const REFRESH_MS = 90 * 24 * 3600_000;
/** The code goes back to the app at once; it works once and this long. */
export const CODE_MS = 2 * 60_000;
/** The person has this long to sign in and say yes. */
export const REQUEST_MS = 15 * 60_000;
/** Registered apps kept; the oldest without a connection go first. */
export const MAX_CLIENTS = 200;
/** Open sign-in requests kept in memory. */
const MAX_REQUESTS = 200;

export const SCOPES: Record<AiRight, string> = { read: "mcp:read", suggest: "mcp:suggest" };
export const CONNECT_PAGE = "/connect.html";

type Headers = Readonly<Record<string, string>>;
type AuthMethod = "none" | "client_secret_post" | "client_secret_basic";
const AUTH_METHODS: readonly AuthMethod[] = ["none", "client_secret_post", "client_secret_basic"];

interface StoredClient {
  readonly id: string;
  readonly name: string;
  readonly redirectUris: readonly string[];
  readonly auth: AuthMethod;
  readonly secretHash?: string | undefined;
  readonly created: number;
}

interface StoredGrant {
  readonly id: string;
  readonly client: string;
  readonly person: string;
  readonly right: AiRight;
  /** Parts the person shared on top, e.g. the fuse box (#497). */
  readonly share?: readonly AiShared[];
  readonly created: number;
  readonly lastUsed?: number | undefined;
  readonly accessHash: string;
  readonly accessUntil: number;
  readonly refreshHash: string;
  readonly refreshUntil: number;
}

/** What the Workbench shows of a connected app. */
export interface OAuthConnection {
  readonly id: string;
  /** The name the app gave itself. */
  readonly app: string;
  /** Where the app takes its sign-in back to, e.g. "claude.ai". */
  readonly host: string;
  readonly person: string;
  readonly personName: string;
  readonly right: AiRight;
  readonly share: readonly AiShared[];
  readonly created: string;
  readonly lastUsed?: string | undefined;
}

/** What the connect page shows before the person says yes. */
export interface OAuthRequestInfo {
  readonly app: string;
  readonly host: string;
  /** The app takes the sign-in to this computer only (localhost). */
  readonly loopback: boolean;
  /** The rights the app asked for and this person may give, smallest first. */
  readonly rights: readonly AiRight[];
  /** Parts this person may share on top: the fuse box for a person who sets up (#497). */
  readonly canShare: readonly AiShared[];
}

interface PendingRequest {
  readonly client: string;
  readonly redirectUri: string;
  readonly state?: string | undefined;
  readonly challenge: string;
  readonly asked: readonly AiRight[];
  readonly until: number;
}

interface PendingCode {
  readonly client: string;
  readonly redirectUri: string;
  readonly challenge: string;
  readonly person: string;
  readonly right: AiRight;
  readonly share: readonly AiShared[];
  until: number;
  /** Set once the code was used: a second use ends that connection. */
  grant?: string;
}

export type TokenAnswer =
  | {
      readonly ok: true;
      readonly body: {
        access_token: string;
        token_type: "Bearer";
        expires_in: number;
        refresh_token: string;
        scope: string;
      };
    }
  | {
      readonly ok: false;
      readonly status: number;
      readonly error: string;
      readonly description: string;
    };

/** The access a token gives at /mcp: like an AI key, plus the home it is fenced to. */
export interface OAuthAccess {
  readonly key: AiKeyInfo;
  readonly home?: string | undefined;
}

export interface OAuthServerOptions {
  readonly file?: string | undefined;
  /** The person behind a connection, or undefined once removed. */
  readonly personOf: (id: string) => PersonInfo | undefined;
  readonly now?: () => number;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const token = (prefix: string) => prefix + randomBytes(32).toString("base64url");

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The rights a person may give an app: suggestions need "set up", reading any role. */
export function rightsOf(person: PersonInfo | undefined, role: string | undefined): AiRight[] {
  if (!person || person.scope) return [];
  return role === "setup" && person.role === "setup" ? ["read", "suggest"] : ["read"];
}

/** What a person may share with an app on top: the fuse box, only who sets up the house. */
export function sharable(person: PersonInfo | undefined, role: string | undefined): AiShared[] {
  return rightsOf(person, role).includes("suggest") ? ["electrical"] : [];
}

/** The rights a scope string asks for; none named means both. */
export function askedRights(scope: string | null | undefined): AiRight[] {
  const words = (scope ?? "").split(/\s+/u).filter(Boolean);
  const asked = (Object.keys(SCOPES) as AiRight[]).filter((r) => words.includes(SCOPES[r]));
  if (asked.includes("suggest")) return ["read", "suggest"];
  return asked.length > 0 ? asked : ["read", "suggest"];
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const BAD_SCHEMES = new Set(["javascript:", "data:", "file:", "vbscript:", "blob:", "about:"]);

/** True for an address an app may take the code back to: https, a loopback, or an app's own scheme. */
export function goodRedirect(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 500) return false;
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash !== "" || url.username !== "" || url.password !== "") return false;
  if (url.protocol === "https:") return true;
  if (url.protocol === "http:") return LOOPBACK.has(url.hostname);
  return !BAD_SCHEMES.has(url.protocol) && /^[a-z][a-z0-9+.-]*:$/u.test(url.protocol);
}

/** Exact match, and on a loopback any port (RFC 8252 7.3; Claude Code picks one per session). */
export function redirectMatches(registered: string, given: string): boolean {
  if (registered === given) return true;
  try {
    const a = new URL(registered);
    const b = new URL(given);
    return (
      a.protocol === "http:" &&
      b.protocol === "http:" &&
      LOOPBACK.has(a.hostname) &&
      a.hostname === b.hostname &&
      a.pathname === b.pathname &&
      a.search === b.search
    );
  } catch {
    return false;
  }
}

function isLoopback(uri: string): boolean {
  try {
    const url = new URL(uri);
    return url.protocol === "http:" && LOOPBACK.has(url.hostname);
  } catch {
    return false;
  }
}

function hostOf(uri: string): string {
  try {
    const url = new URL(uri);
    return url.host || url.protocol.replace(/:$/u, "");
  } catch {
    return uri;
  }
}

/** PKCE S256: the hash of the verifier must be the challenge. */
export function pkceMatches(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/u.test(verifier)) return false;
  return sameText(createHash("sha256").update(verifier).digest("base64url"), challenge);
}

function cleanAppName(value: unknown): string {
  const name = typeof value === "string" ? value.replace(/[\s\p{C}]+/gu, " ").trim() : "";
  return name.slice(0, 60) || "AI app";
}

export class OAuthServer {
  private clients: StoredClient[] = [];
  private grants: StoredGrant[] = [];
  private readonly requests = new Map<string, PendingRequest>();
  private readonly codes = new Map<string, PendingCode>();
  private readonly written = new Map<string, number>();
  private kept: "disk" | "memory" = "memory";
  private saving: Promise<void> = Promise.resolve();
  private readonly now: () => number;

  constructor(private readonly options: OAuthServerOptions) {
    this.now = options.now ?? Date.now;
  }

  async load(): Promise<"disk" | "memory"> {
    const file = this.options.file;
    if (!file) return this.kept;
    try {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      this.kept = "disk";
    } catch {
      return this.kept;
    }
    try {
      const data = JSON.parse(await readSealed(file)) as { clients?: unknown; grants?: unknown };
      if (Array.isArray(data.clients)) {
        this.clients = (data.clients as StoredClient[]).filter(
          (c) => typeof c.id === "string" && Array.isArray(c.redirectUris),
        );
      }
      if (Array.isArray(data.grants)) {
        this.grants = (data.grants as StoredGrant[]).filter(
          (g) => typeof g.id === "string" && typeof g.refreshHash === "string",
        );
      }
    } catch {
      // Nothing registered yet, or a file that cannot be read: every app signs in again.
    }
    return this.kept;
  }

  /** RFC 7591: registers an app; throws with the OAuth error for a bad request. */
  async register(data: unknown): Promise<Record<string, unknown>> {
    const d = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
    const uris = d.redirect_uris;
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      uris.length > 10 ||
      !uris.every(goodRedirect)
    ) {
      throw new OAuthError(
        "invalid_redirect_uri",
        "redirect_uris: https, a loopback or an app's own scheme",
      );
    }
    const asked = d.token_endpoint_auth_method ?? "client_secret_basic";
    if (!(AUTH_METHODS as readonly unknown[]).includes(asked)) {
      throw new OAuthError("invalid_client_metadata", "token_endpoint_auth_method not supported");
    }
    const grantTypes = d.grant_types ?? ["authorization_code"];
    if (
      !Array.isArray(grantTypes) ||
      !grantTypes.every((g) => g === "authorization_code" || g === "refresh_token")
    ) {
      throw new OAuthError("invalid_client_metadata", "Only authorization_code and refresh_token");
    }
    const responseTypes = d.response_types ?? ["code"];
    if (!Array.isArray(responseTypes) || !responseTypes.every((r) => r === "code")) {
      throw new OAuthError("invalid_client_metadata", "Only response type code");
    }
    const auth = asked as AuthMethod;
    const secret = auth === "none" ? undefined : token(SECRET_PREFIX);
    const now = this.now();
    const client: StoredClient = {
      id: CLIENT_PREFIX + randomBytes(16).toString("base64url"),
      name: cleanAppName(d.client_name),
      redirectUris: uris,
      auth,
      ...(secret && { secretHash: sha256(secret) }),
      created: now,
    };
    this.clients = this.pruneClients([...this.clients, client]);
    await this.save();
    return {
      client_id: client.id,
      client_id_issued_at: Math.floor(now / 1000),
      ...(secret && { client_secret: secret, client_secret_expires_at: 0 }),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: auth,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    };
  }

  /** Keeps at most MAX_CLIENTS: those with a connection, then the newest. */
  private pruneClients(clients: StoredClient[]): StoredClient[] {
    if (clients.length <= MAX_CLIENTS) return clients;
    const used = new Set(this.grants.map((g) => g.client));
    const unused = clients.filter((c) => !used.has(c.id)).sort((a, b) => a.created - b.created);
    const drop = new Set(unused.slice(0, clients.length - MAX_CLIENTS).map((c) => c.id));
    return clients.filter((c) => !drop.has(c.id));
  }

  client(id: string | null | undefined): StoredClient | undefined {
    return id ? this.clients.find((c) => c.id === id) : undefined;
  }

  /**
   * Checks an authorization request. Returns where to send the browser: the
   * connect page with the request's id, or back to the app with an error.
   * Throws for an unknown app or address, which must not be redirected to.
   */
  authorize(params: URLSearchParams, resource: string): { readonly redirect: string } {
    const client = this.client(params.get("client_id"));
    if (!client) throw new OAuthError("invalid_client", "This app is not registered.");
    const redirectUri = params.get("redirect_uri") ?? client.redirectUris[0] ?? "";
    if (!client.redirectUris.some((r) => redirectMatches(r, redirectUri))) {
      throw new OAuthError("invalid_request", "This return address is not registered for the app.");
    }
    const state = params.get("state") ?? undefined;
    const back = (error: string, description: string) => ({
      redirect: withParams(redirectUri, {
        error,
        error_description: description,
        ...(state !== undefined && { state }),
      }),
    });
    if (params.get("response_type") !== "code") {
      return back("unsupported_response_type", "Only code");
    }
    const challenge = params.get("code_challenge") ?? "";
    if (params.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/u.test(challenge)) {
      return back("invalid_request", "PKCE with S256 is required");
    }
    const target = params.get("resource");
    if (target !== null && !sameResource(target, resource)) {
      return back("invalid_target", "This server is not that resource");
    }
    const now = this.now();
    for (const [id, r] of this.requests) if (r.until <= now) this.requests.delete(id);
    if (this.requests.size >= MAX_REQUESTS) {
      const oldest = this.requests.keys().next().value;
      if (oldest !== undefined) this.requests.delete(oldest);
    }
    const id = randomBytes(18).toString("base64url");
    this.requests.set(id, {
      client: client.id,
      redirectUri,
      ...(state !== undefined && { state }),
      challenge,
      asked: askedRights(params.get("scope")),
      until: now + REQUEST_MS,
    });
    return { redirect: `${CONNECT_PAGE}#request=${id}` };
  }

  /** What an open request asks of this person; undefined once it is gone. */
  request(id: string, person: PersonInfo, role: string | undefined): OAuthRequestInfo | undefined {
    const r = this.requests.get(id);
    if (!r || r.until <= this.now()) return undefined;
    const client = this.client(r.client);
    if (!client) return undefined;
    const may = rightsOf(person, role);
    return {
      app: client.name,
      host: hostOf(r.redirectUri),
      loopback: isLoopback(r.redirectUri),
      rights: r.asked.filter((x) => may.includes(x)),
      canShare: sharable(person, role),
    };
  }

  /** The person's answer; returns where the browser goes back to the app. */
  decide(
    id: string,
    person: PersonInfo,
    role: string | undefined,
    answer: {
      readonly allow: boolean;
      readonly right?: AiRight | undefined;
      readonly share?: readonly AiShared[] | undefined;
    },
    issuer: string,
  ): string | undefined {
    const r = this.requests.get(id);
    if (!r || r.until <= this.now()) return undefined;
    this.requests.delete(id);
    const state = r.state !== undefined ? { state: r.state } : {};
    const may = rightsOf(person, role).filter((x) => r.asked.includes(x));
    const right = answer.right ?? "read";
    if (!answer.allow || !may.includes(right)) {
      return withParams(r.redirectUri, {
        error: "access_denied",
        error_description: "The person said no.",
        ...state,
        iss: issuer,
      });
    }
    const code = token(CODE_PREFIX);
    this.codes.set(sha256(code), {
      client: r.client,
      redirectUri: r.redirectUri,
      challenge: r.challenge,
      person: person.id,
      right,
      share: (answer.share ?? []).filter((x) => sharable(person, role).includes(x)),
      until: this.now() + CODE_MS,
    });
    return withParams(r.redirectUri, { code, ...state, iss: issuer });
  }

  /** The token endpoint for both grants. */
  async token(
    form: URLSearchParams,
    basic: { id: string; secret: string } | undefined,
  ): Promise<TokenAnswer> {
    const clientId = basic?.id ?? form.get("client_id") ?? "";
    const client = this.client(clientId);
    const fail = (status: number, error: string, description: string): TokenAnswer => ({
      ok: false,
      status,
      error,
      description,
    });
    if (!client) return fail(401, "invalid_client", "Unknown app");
    if (client.auth !== "none") {
      const secret = basic?.secret ?? form.get("client_secret") ?? "";
      if (!client.secretHash || !sameText(sha256(secret), client.secretHash)) {
        return fail(401, "invalid_client", "Wrong app secret");
      }
    }
    const now = this.now();
    const type = form.get("grant_type");
    if (type === "authorization_code") {
      const hash = sha256(form.get("code") ?? "");
      const code = this.codes.get(hash);
      if (code?.client !== client.id) return fail(400, "invalid_grant", "Unknown code");
      if (code.grant !== undefined) {
        // A code used twice was stolen: the connection made with it ends.
        await this.revokeGrant(code.grant);
        this.codes.delete(hash);
        return fail(400, "invalid_grant", "Code already used");
      }
      if (code.until <= now) {
        this.codes.delete(hash);
        return fail(400, "invalid_grant", "Code expired");
      }
      const redirect = form.get("redirect_uri");
      if (redirect !== null && redirect !== code.redirectUri) {
        return fail(400, "invalid_grant", "Other return address than at the start");
      }
      if (!pkceMatches(form.get("code_verifier"), code.challenge)) {
        return fail(400, "invalid_grant", "code_verifier does not match");
      }
      for (const [h, c] of this.codes)
        if (c.until <= now && c.grant === undefined) this.codes.delete(h);
      const access = token(ACCESS_PREFIX);
      const refresh = token(REFRESH_PREFIX);
      // One connection per app registration and person: a new sign-in replaces the old one.
      this.grants = this.grants.filter(
        (g) => !(g.client === client.id && g.person === code.person),
      );
      const grant: StoredGrant = {
        id: randomUUID(),
        client: client.id,
        person: code.person,
        right: code.right,
        ...(code.share.length > 0 && { share: code.share }),
        created: now,
        accessHash: sha256(access),
        accessUntil: now + ACCESS_MS,
        refreshHash: sha256(refresh),
        refreshUntil: now + REFRESH_MS,
      };
      code.grant = grant.id;
      code.until = now + CODE_MS;
      this.grants = [...this.grants, grant];
      await this.save();
      return { ok: true, body: tokenBody(access, refresh, grant.right) };
    }
    if (type === "refresh_token") {
      const wanted = sha256(form.get("refresh_token") ?? "");
      const grant = this.grants.find((g) => sameText(g.refreshHash, wanted));
      if (grant?.client !== client.id || grant.refreshUntil <= now) {
        return fail(400, "invalid_grant", "Unknown or expired refresh token");
      }
      if (!this.personAllows(grant)) {
        await this.revokeGrant(grant.id);
        return fail(400, "invalid_grant", "The person may not do this any more");
      }
      const access = token(ACCESS_PREFIX);
      const refresh = token(REFRESH_PREFIX);
      const next: StoredGrant = {
        ...grant,
        accessHash: sha256(access),
        accessUntil: now + ACCESS_MS,
        refreshHash: sha256(refresh),
        refreshUntil: now + REFRESH_MS,
      };
      this.grants = this.grants.map((g) => (g.id === grant.id ? next : g));
      await this.save();
      return { ok: true, body: tokenBody(access, refresh, grant.right) };
    }
    return fail(400, "unsupported_grant_type", "authorization_code or refresh_token");
  }

  /** RFC 7009: ends the connection of an access or refresh token. */
  async revokeToken(value: string): Promise<void> {
    const wanted = sha256(value);
    const grant = this.grants.find(
      (g) => sameText(g.accessHash, wanted) || sameText(g.refreshHash, wanted),
    );
    if (grant) await this.revokeGrant(grant.id);
  }

  /** True if the person behind it still exists and may still give this right. */
  private personAllows(grant: StoredGrant): PersonInfo | undefined {
    const person = this.options.personOf(grant.person);
    if (!person || person.scope) return undefined;
    if (grant.right === "suggest" && person.role !== "setup") return undefined;
    return person;
  }

  /** The access of a bearer token at /mcp, or undefined. Notes its use. */
  authenticate(value: string | undefined): OAuthAccess | undefined {
    if (!value?.startsWith(ACCESS_PREFIX)) return undefined;
    const wanted = sha256(value);
    const grant = this.grants.find((g) => sameText(g.accessHash, wanted));
    const now = this.now();
    if (!grant || grant.accessUntil <= now) return undefined;
    const person = this.personAllows(grant);
    if (!person) return undefined;
    const client = this.client(grant.client);
    const used: StoredGrant = { ...grant, lastUsed: now };
    this.grants = this.grants.map((g) => (g.id === grant.id ? used : g));
    if (now - (this.written.get(grant.id) ?? 0) > 5 * 60_000) {
      this.written.set(grant.id, now);
      void this.save();
    }
    return {
      key: {
        id: grant.id,
        name: `${client?.name ?? "AI app"} · ${person.name}`,
        right: grant.right,
        hide: [],
        share: grant.share && person.role === "setup" ? cleanShared(grant.share) : [],
        created: new Date(grant.created).toISOString(),
        expires: new Date(grant.accessUntil).toISOString(),
        lastUsed: new Date(now).toISOString(),
      },
      home: person.home,
    };
  }

  /** The connected apps; with a home, only those of that home's persons. */
  connections(home?: string): OAuthConnection[] {
    const now = this.now();
    return this.grants
      .filter((g) => g.refreshUntil > now)
      .flatMap((g) => {
        const person = this.options.personOf(g.person);
        if (!person) return [];
        if (home !== undefined && person.home !== home) return [];
        const client = this.client(g.client);
        return [
          {
            id: g.id,
            app: client?.name ?? "AI app",
            host: hostOf(client?.redirectUris[0] ?? ""),
            person: person.id,
            personName: person.name,
            right: g.right,
            share: cleanShared(g.share),
            created: new Date(g.created).toISOString(),
            ...(g.lastUsed !== undefined && { lastUsed: new Date(g.lastUsed).toISOString() }),
          },
        ];
      });
  }

  /** Ends a connection; its tokens stop working at once. False if there is none. */
  async revokeGrant(id: string): Promise<boolean> {
    const before = this.grants.length;
    this.grants = this.grants.filter((g) => g.id !== id);
    if (this.grants.length === before) return false;
    this.written.delete(id);
    await this.save();
    return true;
  }

  keptOn(): "disk" | "memory" {
    return this.kept;
  }

  private save(): Promise<void> {
    const file = this.options.file;
    if (!file || this.kept !== "disk") return Promise.resolve();
    this.saving = this.saving
      .catch(() => undefined)
      .then(async () => {
        const text = `${JSON.stringify({ clients: this.clients, grants: this.grants })}\n`;
        const temp = `${file}.tmp`;
        await writeFile(temp, seal(text), { mode: 0o600 });
        await rename(temp, file);
      });
    return this.saving;
  }
}

export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
  ) {
    super(description);
  }
}

function tokenBody(access: string, refresh: string, right: AiRight) {
  return {
    access_token: access,
    token_type: "Bearer" as const,
    expires_in: ACCESS_MS / 1000,
    refresh_token: refresh,
    scope: right === "suggest" ? `${SCOPES.read} ${SCOPES.suggest}` : SCOPES.read,
  };
}

function withParams(uri: string, params: Record<string, string>): string {
  const url = new URL(uri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.href;
}

/** Same server: the resource an app names may differ in a trailing slash only. */
function sameResource(given: string, resource: string): boolean {
  const strip = (s: string) => s.replace(/\/+$/u, "");
  return strip(given) === strip(resource);
}

/** The server's address as the app sees it: https behind a proxy that says so. */
export function issuerOf(req: IncomingMessage): string {
  const secure =
    (req.socket as { encrypted?: boolean }).encrypted === true ||
    req.headers["x-forwarded-proto"] === "https";
  return `${secure ? "https" : "http"}://${req.headers.host ?? "localhost"}`;
}

/** The address of the protected resource metadata, for WWW-Authenticate at /mcp. */
export function resourceMetadataUrl(req: IncomingMessage): string {
  return `${issuerOf(req)}/.well-known/oauth-protected-resource/mcp`;
}

export function protectedResourceMetadata(issuer: string): Record<string, unknown> {
  return {
    resource: `${issuer}/mcp`,
    authorization_servers: [issuer],
    scopes_supported: [SCOPES.read, SCOPES.suggest],
    bearer_methods_supported: ["header"],
    resource_name: "DomusVox",
  };
}

export function authorizationServerMetadata(issuer: string): Record<string, unknown> {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    scopes_supported: [SCOPES.read, SCOPES.suggest, "offline_access"],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: AUTH_METHODS,
    revocation_endpoint_auth_methods_supported: AUTH_METHODS,
    authorization_response_iss_parameter_supported: true,
  };
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
  "Access-Control-Max-Age": "600",
};

async function readForm(req: IncomingMessage, limit = 8192): Promise<URLSearchParams | undefined> {
  const type = req.headers["content-type"] ?? "";
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) return undefined;
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (type.startsWith("application/x-www-form-urlencoded")) return new URLSearchParams(text);
  if (type.startsWith("application/json")) {
    try {
      const data = JSON.parse(text) as Record<string, unknown>;
      return new URLSearchParams(
        Object.entries(data).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])),
      );
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** client_id and secret from "Authorization: Basic …" (RFC 6749 2.3.1). */
function basicAuth(req: IncomingMessage): { id: string; secret: string } | undefined {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Basic ")) return undefined;
  const text = Buffer.from(auth.slice(6).trim(), "base64").toString("utf8");
  const at = text.indexOf(":");
  if (at < 0) return undefined;
  try {
    return {
      id: decodeURIComponent(text.slice(0, at)),
      secret: decodeURIComponent(text.slice(at + 1)),
    };
  } catch {
    return undefined;
  }
}

function oauthError(
  res: ServerResponse,
  status: number,
  error: string,
  description: string,
  headers: Headers,
): true {
  sendJson(res, status, { error, error_description: description }, { ...headers, ...CORS });
  return true;
}

function plainPage(res: ServerResponse, status: number, text: string, headers: Headers): true {
  res
    .writeHead(status, {
      ...headers,
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    })
    .end(text);
  return true;
}

/**
 * Answers the OAuth paths, the connect page's API and the connections in
 * the Workbench; false for every other path. Call accessGate() first:
 * /api/ai-keys/connections needs "set up", the rest needs no role.
 */
export async function handleOAuthRequest(
  req: IncomingMessage,
  res: ServerResponse,
  oauth: OAuthServer,
  requester: Requester,
  headers: Headers = {},
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://domusvox");
  const path = url.pathname;
  const method = req.method ?? "GET";
  const issuer = issuerOf(req);
  const open = path.startsWith("/.well-known/oauth-") || path.startsWith("/oauth/");
  if (open && method === "OPTIONS") {
    res.writeHead(204, { ...headers, ...CORS }).end();
    return true;
  }
  if (
    path === "/.well-known/oauth-protected-resource" ||
    path === "/.well-known/oauth-protected-resource/mcp"
  ) {
    sendJson(res, 200, protectedResourceMetadata(issuer), { ...headers, ...CORS });
    return true;
  }
  if (path === "/.well-known/oauth-authorization-server") {
    sendJson(res, 200, authorizationServerMetadata(issuer), { ...headers, ...CORS });
    return true;
  }
  if (path === "/oauth/register") {
    if (method !== "POST") return oauthError(res, 405, "invalid_request", "POST only", headers);
    const data = await readJson(req, 16_384);
    if (data === undefined) {
      return oauthError(res, 400, "invalid_client_metadata", "Send JSON", headers);
    }
    try {
      sendJson(res, 201, await oauth.register(data), { ...headers, ...CORS });
    } catch (error) {
      if (!(error instanceof OAuthError)) throw error;
      return oauthError(res, 400, error.error, error.description, headers);
    }
    return true;
  }
  if (path === "/oauth/authorize") {
    if (method !== "GET") return plainPage(res, 405, "GET only", headers);
    try {
      const { redirect } = oauth.authorize(url.searchParams, `${issuer}/mcp`);
      res.writeHead(302, { ...headers, Location: redirect, "Cache-Control": "no-store" }).end();
    } catch (error) {
      if (!(error instanceof OAuthError)) throw error;
      return plainPage(res, 400, `DomusVox: ${error.description}`, headers);
    }
    return true;
  }
  if (path === "/oauth/token") {
    if (method !== "POST") return oauthError(res, 405, "invalid_request", "POST only", headers);
    const form = await readForm(req);
    if (!form) return oauthError(res, 400, "invalid_request", "Send a form", headers);
    const answer = await oauth.token(form, basicAuth(req));
    if (!answer.ok)
      return oauthError(res, answer.status, answer.error, answer.description, headers);
    sendJson(res, 200, answer.body, { ...headers, ...CORS, Pragma: "no-cache" });
    return true;
  }
  if (path === "/oauth/revoke") {
    if (method !== "POST") return oauthError(res, 405, "invalid_request", "POST only", headers);
    const form = await readForm(req);
    const value = form?.get("token");
    if (value) await oauth.revokeToken(value);
    res.writeHead(200, { ...headers, ...CORS, "Cache-Control": "no-store" }).end();
    return true;
  }
  const asked = /^\/api\/auth\/oauth\/requests\/([\w-]{1,64})$/u.exec(path);
  if (asked?.[1]) {
    const person = requester.person;
    if (!person) {
      sendJson(res, 401, { error: "Please sign in.", reason: "signedOut" }, headers);
      return true;
    }
    if (method === "GET") {
      const info = oauth.request(asked[1], person, requester.role);
      if (!info) sendJson(res, 404, { error: "This request is gone.", reason: "gone" }, headers);
      else sendJson(res, 200, { request: info, person: { name: person.name } }, headers);
      return true;
    }
    if (method !== "POST") {
      sendJson(res, 405, { error: "Not allowed." }, headers);
      return true;
    }
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: "Only DomusVox's own pages may do this." }, headers);
      return true;
    }
    const data = (await readJson(req)) as
      { allow?: unknown; right?: unknown; share?: unknown } | undefined;
    const right =
      data?.right === "suggest" ? "suggest" : data?.right === "read" ? "read" : undefined;
    const redirect = oauth.decide(
      asked[1],
      person,
      requester.role,
      { allow: data?.allow === true, right, share: cleanShared(data?.share) },
      issuer,
    );
    if (!redirect) sendJson(res, 404, { error: "This request is gone.", reason: "gone" }, headers);
    else sendJson(res, 200, { redirect }, headers);
    return true;
  }
  if (path === "/api/ai-keys/connections" && method === "GET") {
    sendJson(res, 200, { connections: oauth.connections(fenceOf(requester)) }, headers);
    return true;
  }
  const one = /^\/api\/ai-keys\/connections\/([\w-]{1,64})$/u.exec(path);
  if (one?.[1]) {
    if (method !== "DELETE") {
      sendJson(res, 405, { error: "Not allowed." }, headers);
      return true;
    }
    if (!sameOrigin(req)) {
      sendJson(res, 403, { error: "Changes are only accepted from DomusVox itself." }, headers);
      return true;
    }
    const fence = fenceOf(requester);
    const mine = oauth.connections(fence).some((c) => c.id === one[1]);
    if (!mine || !(await oauth.revokeGrant(one[1]))) {
      sendJson(res, 404, { error: "No such connection." }, headers);
      return true;
    }
    res.writeHead(204, headers).end();
    return true;
  }
  return false;
}
