/**
 * Signing in and looking after persons (#683, D73).
 *
 *   POST   /api/auth/login                 { name, password } → { person } or { next: "totp" }
 *   POST   /api/auth/second                { code } or { recovery } → { person }
 *   POST   /api/auth/logout
 *   GET    /api/auth/setup?link=…          { name } of an open setup link
 *   POST   /api/auth/setup                 { link, password } → { person }, signed in
 *   GET    /api/auth/account               { person, sessions, session }
 *   PUT    /api/auth/account/password      { current?, password }
 *   POST   /api/auth/account/totp          → { secret, uri } to scan
 *   POST   /api/auth/account/totp/confirm  { code } → { recoveryCodes }
 *   DELETE /api/auth/account/totp          { current? }
 *   POST   /api/auth/account/recovery      → { recoveryCodes }
 *   DELETE /api/auth/account/sessions/<id>
 *
 *   GET    /api/persons                    the persons of this home       (set up)
 *   POST   /api/persons                    { name, role, home?, scope? } → { person, link }
 *   PATCH  /api/persons/<id>               { name?, role?, home?, scope? }
 *   POST   /api/persons/<id>/reset         → { person, link }
 *   DELETE /api/persons/<id>
 *
 * /api/auth/* needs no role (accessGate lets it through) and checks the
 * session itself; /api/persons needs "set up" and stays in the requester's home.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { cookieOf, fenceOf, SESSION_COOKIE, type Requester } from "./access.ts";
import {
  cleanPersonName,
  deviceLine,
  isPassword,
  MIN_PASSWORD,
  SECOND_FACTOR_MS,
  SESSION_MS,
  type PersonInfo,
  type PersonRegistry,
  type SignInResult,
} from "./persons.ts";
import { readJson, sameOrigin, sendJson } from "./server.ts";
import { isRole, parseHome, parseScope, type Role, type TabletScope } from "./tablets.ts";
import { otpauthUri } from "./totp.ts";
import {
  PasskeyChallenges,
  PasskeyError,
  PUB_KEY_PARAMS,
  relyingParty,
  type CredentialJson,
} from "./passkeys.ts";

/** Challenges of this server process; tests pass their own. */
const serverChallenges = new PasskeyChallenges();
/** Credentials with keys and attestation are larger than other requests. */
const PASSKEY_BODY_LIMIT = 65_536;

/** The cookie between password and second factor, five minutes. */
export const SIGNIN_COOKIE = "domusvox_signin";

type Headers = Readonly<Record<string, string>>;

function secure(req: IncomingMessage): boolean {
  return (
    (req.socket as { encrypted?: boolean }).encrypted === true ||
    req.headers["x-forwarded-proto"] === "https"
  );
}

function cookie(req: IncomingMessage, name: string, value: string, seconds: number): string {
  return `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Strict${secure(req) ? "; Secure" : ""}`;
}

/** The address that counts for the lockout: the socket's, never a header a client sets. */
function addressOf(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? "unknown";
}

function deviceOf(req: IncomingMessage, requester: Requester) {
  return {
    shared: requester.tablet !== undefined && requester.tablet.kind !== "hub",
    device: deviceLine(req.headers["user-agent"]),
  };
}

function bad(res: ServerResponse, headers: Headers, error: string, reason?: string): true {
  sendJson(res, 400, { error, ...(reason && { reason }) }, headers);
  return true;
}

function notAllowed(res: ServerResponse, headers: Headers): true {
  sendJson(res, 405, { error: "Not allowed." }, headers);
  return true;
}

function foreign(res: ServerResponse, headers: Headers): true {
  sendJson(res, 403, { error: "Only DomusVox's own pages may do this." }, headers);
  return true;
}

function signedOut(res: ServerResponse, headers: Headers): true {
  sendJson(res, 401, { error: "Please sign in.", reason: "signedOut" }, headers);
  return true;
}

const PASSWORD_HINT = `A password needs at least ${MIN_PASSWORD} characters.`;

/** Answers a sign-in step: a session cookie, the request for a second factor, or why not. */
function answerSignIn(
  req: IncomingMessage,
  res: ServerResponse,
  result: SignInResult,
  headers: Headers,
): true {
  if (result.ok === true) {
    res.setHeader("Set-Cookie", [
      cookie(req, SESSION_COOKIE, result.token, SESSION_MS / 1000),
      cookie(req, SIGNIN_COOKIE, "", 0),
    ]);
    sendJson(res, 200, { person: result.signedIn.person, role: result.signedIn.role }, headers);
    return true;
  }
  if (result.ok === "second") {
    sendJson(
      res,
      200,
      { next: "totp" },
      {
        ...headers,
        "Set-Cookie": cookie(req, SIGNIN_COOKIE, result.pending, SECOND_FACTOR_MS / 1000),
      },
    );
    return true;
  }
  if (result.reason === "locked") {
    sendJson(
      res,
      429,
      { error: "Too many wrong tries. Please wait 15 minutes.", reason: "locked" },
      { ...headers, "Retry-After": "900" },
    );
    return true;
  }
  sendJson(res, 401, { error: "Name or password is not right.", reason: "wrong" }, headers);
  return true;
}

/** Answers /api/auth/…; returns false for every other path. */
export async function handleAuthRequest(
  req: IncomingMessage,
  res: ServerResponse,
  persons: PersonRegistry,
  requester: Requester,
  headers: Headers = {},
  challenges: PasskeyChallenges = serverChallenges,
): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://domusvox");
  const path = url.pathname;
  if (path !== "/api/auth" && !path.startsWith("/api/auth/")) return false;
  const method = req.method ?? "GET";
  const noStore = { ...headers, "Cache-Control": "no-store" };

  if (path === "/api/auth/setup" && method === "GET") {
    const person = persons.linkFor(url.searchParams.get("link") ?? "");
    if (!person) {
      sendJson(
        res,
        404,
        { error: "This setup link is used or has expired.", reason: "link" },
        noStore,
      );
      return true;
    }
    sendJson(res, 200, { name: person.name, role: person.role }, noStore);
    return true;
  }

  if (method === "GET" && path === "/api/auth/account") {
    if (!requester.person || !requester.session) return signedOut(res, noStore);
    sendJson(
      res,
      200,
      {
        person: requester.person,
        role: requester.role,
        session: requester.session,
        sessions: persons.sessionsOf(requester.person.id),
      },
      noStore,
    );
    return true;
  }

  if (method === "GET" || method === "HEAD") return notAllowed(res, headers);
  if (!sameOrigin(req)) return foreign(res, headers);

  if (path === "/api/auth/login") {
    if (method !== "POST") return notAllowed(res, headers);
    const data = (await readJson(req)) as { name?: unknown; password?: unknown } | undefined;
    const name = cleanPersonName(data?.name);
    if (!name || typeof data?.password !== "string" || data.password.length > 200) {
      return bad(res, noStore, "Please enter your name and password.");
    }
    const result = await persons.signIn(
      name,
      data.password,
      addressOf(req),
      deviceOf(req, requester),
    );
    return answerSignIn(req, res, result, noStore);
  }

  if (path === "/api/auth/second") {
    if (method !== "POST") return notAllowed(res, headers);
    const data = (await readJson(req)) as { code?: unknown; recovery?: unknown } | undefined;
    const code = typeof data?.code === "string" ? data.code.slice(0, 20) : undefined;
    const recovery = typeof data?.recovery === "string" ? data.recovery.slice(0, 40) : undefined;
    if (code === undefined && recovery === undefined) {
      return bad(res, noStore, "Please enter the code from your app or a recovery code.");
    }
    const result = await persons.secondFactor(
      cookieOf(req, SIGNIN_COOKIE) ?? "",
      { ...(code !== undefined && { code }), ...(recovery !== undefined && { recovery }) },
      addressOf(req),
    );
    if (result.ok === false && result.reason === "wrong") {
      sendJson(res, 401, { error: "This code is not right.", reason: "wrong" }, noStore);
      return true;
    }
    return answerSignIn(req, res, result, noStore);
  }

  if (path === "/api/auth/logout") {
    if (method !== "POST") return notAllowed(res, headers);
    await persons.signOut(cookieOf(req, SESSION_COOKIE));
    res.writeHead(204, { ...noStore, "Set-Cookie": cookie(req, SESSION_COOKIE, "", 0) }).end();
    return true;
  }

  if (path === "/api/auth/setup") {
    if (method !== "POST") return notAllowed(res, headers);
    const data = (await readJson(req)) as { link?: unknown; password?: unknown } | undefined;
    if (typeof data?.link !== "string" || data.link.length > 100) {
      return bad(res, noStore, "This setup link is used or has expired.", "link");
    }
    if (!isPassword(data.password)) return bad(res, noStore, PASSWORD_HINT, "password");
    const started = await persons.redeemLink(data.link, data.password, deviceOf(req, requester));
    if (!started) {
      sendJson(
        res,
        404,
        { error: "This setup link is used or has expired.", reason: "link" },
        noStore,
      );
      return true;
    }
    return answerSignIn(req, res, { ok: true, ...started }, noStore);
  }

  if (path.startsWith("/api/auth/passkey") || path.startsWith("/api/auth/setup/passkey")) {
    return handlePasskeySignIn(req, res, persons, requester, challenges, noStore);
  }

  if (!path.startsWith("/api/auth/account/")) return notAllowed(res, headers);
  const person = requester.person;
  if (!person || !requester.session) return signedOut(res, noStore);

  if (path.startsWith("/api/auth/account/passkeys")) {
    return handleOwnPasskeys(req, res, persons, person, challenges, noStore);
  }

  if (path === "/api/auth/account/password" && method === "PUT") {
    const data = (await readJson(req)) as { current?: unknown; password?: unknown } | undefined;
    if (!isPassword(data?.password)) return bad(res, noStore, PASSWORD_HINT, "password");
    const current = typeof data.current === "string" ? data.current.slice(0, 200) : undefined;
    if (!(await persons.changePassword(person.id, current, data.password))) {
      sendJson(
        res,
        403,
        { error: "The current password is not right.", reason: "current" },
        noStore,
      );
      return true;
    }
    res.writeHead(204, noStore).end();
    return true;
  }

  if (path === "/api/auth/account/totp" && method === "POST") {
    const secret = await persons.beginTotp(person.id);
    if (!secret) return signedOut(res, noStore);
    sendJson(res, 200, { secret, uri: otpauthUri(secret, person.name) }, noStore);
    return true;
  }

  if (path === "/api/auth/account/totp/confirm" && method === "POST") {
    const data = (await readJson(req)) as { code?: unknown } | undefined;
    const codes =
      typeof data?.code === "string"
        ? await persons.confirmTotp(person.id, data.code.slice(0, 20))
        : undefined;
    if (!codes) {
      sendJson(res, 400, { error: "This code is not right.", reason: "wrong" }, noStore);
      return true;
    }
    sendJson(res, 200, { recoveryCodes: codes }, noStore);
    return true;
  }

  if (path === "/api/auth/account/totp" && method === "DELETE") {
    const data = (await readJson(req)) as { current?: unknown } | undefined;
    if (person.password) {
      // Switching a factor off asks for the password again.
      const current = typeof data?.current === "string" ? data.current.slice(0, 200) : "";
      if (!(await persons.checkPasswordOf(person.id, current))) {
        sendJson(
          res,
          403,
          { error: "The current password is not right.", reason: "current" },
          noStore,
        );
        return true;
      }
    }
    await persons.removeTotp(person.id);
    res.writeHead(204, noStore).end();
    return true;
  }

  if (path === "/api/auth/account/recovery" && method === "POST") {
    const codes = await persons.newRecovery(person.id);
    if (!codes) {
      return bad(res, noStore, "Add an authenticator app or a passkey first.", "noSecondFactor");
    }
    sendJson(res, 200, { recoveryCodes: codes }, noStore);
    return true;
  }

  const session = /^\/api\/auth\/account\/sessions\/([\w-]{1,64})$/u.exec(path)?.[1];
  if (session && method === "DELETE") {
    if (!(await persons.endSession(person.id, session))) {
      sendJson(res, 404, { error: "No such session." }, noStore);
      return true;
    }
    res.writeHead(204, noStore).end();
    return true;
  }
  return notAllowed(res, headers);
}

interface PersonChange {
  name?: string;
  role?: Role;
  home?: string | null;
  scope?: TabletScope | null;
}

function parsePersonChange(data: unknown): PersonChange | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const d = data as Record<string, unknown>;
  const change: PersonChange = {};
  if (d.name !== undefined) {
    const name = cleanPersonName(d.name);
    if (!name) return undefined;
    change.name = name;
  }
  if (d.role !== undefined) {
    if (!isRole(d.role)) return undefined;
    change.role = d.role;
  }
  if (d.home !== undefined) {
    const home = d.home === null ? null : parseHome(d.home);
    if (home === undefined) return undefined;
    change.home = home;
  }
  if (d.scope !== undefined) {
    const scope = parseScope(d.scope);
    if (scope === undefined) return undefined;
    change.scope = scope;
  }
  return change;
}

const PERSON_ERRORS: Record<string, [number, string]> = {
  unknown: [404, "No such person."],
  taken: [409, "Another person already has this name."],
  homeNeeded: [400, "Only a person who sets up belongs to every home."],
  lastSetup: [409, "At least one person must still be able to set up DomusVox."],
};

/** Answers /api/persons…; false for every other path. Call accessGate() first: it needs "set up". */
export async function handlePersonRequest(
  req: IncomingMessage,
  res: ServerResponse,
  persons: PersonRegistry,
  requester: Requester,
  headers: Headers = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  if (path !== "/api/persons" && !path.startsWith("/api/persons/")) return false;
  const method = req.method ?? "GET";
  const noStore = { ...headers, "Cache-Control": "no-store" };
  // Someone of one home looks after the persons of that home only, like tablets.
  const fence = fenceOf(requester);
  const inFence = (person: PersonInfo | undefined) =>
    person !== undefined && (fence === undefined || (person.scope?.home ?? person.home) === fence);

  if (path === "/api/persons" && (method === "GET" || method === "HEAD")) {
    sendJson(
      res,
      200,
      { persons: persons.list().filter(inFence), kept: persons.keptOn() },
      noStore,
    );
    return true;
  }
  if (!sameOrigin(req)) return foreign(res, headers);

  try {
    if (path === "/api/persons" && method === "POST") {
      const change = parsePersonChange(await readJson(req));
      if (!change?.name || !change.role) {
        return bad(res, noStore, "A person needs a name and a role.");
      }
      const home =
        change.scope?.home ?? (change.home === undefined ? fence : (change.home ?? undefined));
      if (fence !== undefined && home !== fence) return otherHome(res, noStore);
      const created = await persons.create({
        name: change.name,
        role: change.role,
        home,
        ...(change.scope && { scope: change.scope }),
      });
      sendJson(res, 201, created, noStore);
      return true;
    }

    const match = /^\/api\/persons\/([\w-]{1,64})(\/reset)?$/u.exec(path);
    const id = match?.[1];
    if (!id) return notAllowed(res, headers);
    if (!inFence(persons.get(id))) {
      sendJson(res, 404, { error: "No such person." }, noStore);
      return true;
    }
    if (match[2] && method === "POST") {
      const link = await persons.reset(id);
      sendJson(res, 200, { person: persons.get(id), link }, noStore);
      return true;
    }
    if (match[2]) return notAllowed(res, headers);
    if (method === "PATCH") {
      const change = parsePersonChange(await readJson(req));
      if (!change) return bad(res, noStore, "Not a change DomusVox understands.");
      const moved = change.scope?.home ?? change.home;
      if (fence !== undefined && moved !== undefined && moved !== fence) {
        return otherHome(res, noStore);
      }
      sendJson(res, 200, { person: await persons.update(id, change) }, noStore);
      return true;
    }
    if (method === "DELETE") {
      await persons.remove(id);
      res.writeHead(204, noStore).end();
      return true;
    }
  } catch (error) {
    const reason = (error as Error).message;
    const known = PERSON_ERRORS[reason];
    if (!known) throw error;
    sendJson(res, known[0], { error: known[1], reason }, noStore);
    return true;
  }
  return notAllowed(res, headers);
}

function otherHome(res: ServerResponse, headers: Headers): true {
  sendJson(
    res,
    403,
    { error: "This person belongs to another home.", reason: "otherHome" },
    headers,
  );
  return true;
}

function noPasskeys(res: ServerResponse, headers: Headers): true {
  sendJson(
    res,
    400,
    {
      error: "Passkeys work only when DomusVox is opened over HTTPS with a name, or on localhost.",
      reason: "https",
    },
    headers,
  );
  return true;
}

function passkeyRefused(res: ServerResponse, headers: Headers, error: unknown): true {
  if (!(error instanceof PasskeyError) && !(error instanceof SyntaxError)) throw error;
  sendJson(
    res,
    400,
    { error: "This passkey could not be checked. Please try again.", reason: "passkey" },
    headers,
  );
  return true;
}

/** Options for navigator.credentials.create() for a person. */
function creationOptions(
  challenges: PasskeyChallenges,
  rp: { rpId: string; origin: string },
  person: PersonInfo,
  existing: readonly { id: string }[],
) {
  return {
    challenge: challenges.issue({ purpose: "create", ...rp, person: person.id }),
    rp: { id: rp.rpId, name: "DomusVox" },
    user: {
      id: Buffer.from(person.id).toString("base64url"),
      name: person.name,
      displayName: person.name,
    },
    pubKeyCredParams: PUB_KEY_PARAMS,
    timeout: 300_000,
    attestation: "none",
    authenticatorSelection: {
      residentKey: "required",
      requireResidentKey: true,
      userVerification: "required",
    },
    excludeCredentials: existing.map((k) => ({ type: "public-key", id: k.id })),
  };
}

function passkeyName(value: unknown, req: IncomingMessage): string {
  return cleanPersonName(value) ?? deviceLine(req.headers["user-agent"]);
}

/** Signing in with a passkey, and the first passkey from a setup link. */
async function handlePasskeySignIn(
  req: IncomingMessage,
  res: ServerResponse,
  persons: PersonRegistry,
  requester: Requester,
  challenges: PasskeyChallenges,
  headers: Headers,
): Promise<true> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  if (req.method !== "POST") return notAllowed(res, headers);
  const rp = relyingParty(req);
  if (!rp) return noPasskeys(res, headers);
  const data = (await readJson(req, PASSKEY_BODY_LIMIT)) as
    { credential?: CredentialJson; link?: unknown; name?: unknown } | undefined;

  if (path === "/api/auth/passkey/options") {
    const challenge = challenges.issue({ purpose: "get", ...rp });
    sendJson(
      res,
      200,
      { challenge, rpId: rp.rpId, userVerification: "required", timeout: 300_000 },
      headers,
    );
    return true;
  }

  if (path === "/api/auth/passkey") {
    if (!data?.credential) return bad(res, headers, "No passkey was sent.");
    try {
      const id = typeof data.credential.id === "string" ? data.credential.id : "";
      const owner = persons.byPasskey(id);
      const used = challenges.verifyGet(data.credential, (wanted) =>
        owner ? persons.passkeysOf(owner.id).find((k) => k.id === wanted) : undefined,
      );
      if (!owner) throw new PasskeyError("unknown");
      const now = new Date().toISOString();
      await persons.setPasskeys(
        owner.id,
        persons
          .passkeysOf(owner.id)
          .map((k) => (k.id === used.id ? { ...k, counter: used.counter, lastUsed: now } : k)),
      );
      const started = await persons.startSession(owner.id, 2, deviceOf(req, requester));
      return answerSignIn(req, res, { ok: true, ...started }, headers);
    } catch (error) {
      return passkeyRefused(res, headers, error);
    }
  }

  const link = typeof data?.link === "string" && data.link.length <= 100 ? data.link : "";
  const person = persons.linkFor(link);
  if (!person) {
    sendJson(
      res,
      404,
      { error: "This setup link is used or has expired.", reason: "link" },
      headers,
    );
    return true;
  }
  if (path === "/api/auth/setup/passkey/options") {
    sendJson(res, 200, creationOptions(challenges, rp, person, []), headers);
    return true;
  }
  if (path === "/api/auth/setup/passkey") {
    if (!data?.credential) return bad(res, headers, "No passkey was sent.");
    try {
      const created = challenges.verifyCreate(data.credential, person.id);
      if (persons.byPasskey(created.id)) throw new PasskeyError("taken");
      if (!(await persons.takeLink(link))) throw new PasskeyError("link");
      await persons.setPasskeys(person.id, [
        { ...created, name: passkeyName(data.name, req), created: new Date().toISOString() },
      ]);
      const started = await persons.startSession(person.id, 2, deviceOf(req, requester));
      return answerSignIn(req, res, { ok: true, ...started }, headers);
    } catch (error) {
      return passkeyRefused(res, headers, error);
    }
  }
  return notAllowed(res, headers);
}

/** The signed-in person adds and removes their own passkeys. */
async function handleOwnPasskeys(
  req: IncomingMessage,
  res: ServerResponse,
  persons: PersonRegistry,
  person: PersonInfo,
  challenges: PasskeyChallenges,
  headers: Headers,
): Promise<true> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  const method = req.method ?? "GET";
  const own = persons.passkeysOf(person.id);
  const one = /^\/api\/auth\/account\/passkeys\/([\w-]{1,1400})$/u.exec(path)?.[1];
  if (one && method === "DELETE") {
    if (!own.some((k) => k.id === one)) {
      sendJson(res, 404, { error: "No such passkey." }, headers);
      return true;
    }
    await persons.setPasskeys(
      person.id,
      own.filter((k) => k.id !== one),
    );
    res.writeHead(204, headers).end();
    return true;
  }
  if (method !== "POST") return notAllowed(res, headers);
  const rp = relyingParty(req);
  if (!rp) return noPasskeys(res, headers);
  if (path === "/api/auth/account/passkeys/options") {
    sendJson(res, 200, creationOptions(challenges, rp, person, own), headers);
    return true;
  }
  if (path !== "/api/auth/account/passkeys") return notAllowed(res, headers);
  const data = (await readJson(req, PASSKEY_BODY_LIMIT)) as
    { credential?: CredentialJson; name?: unknown } | undefined;
  if (!data?.credential) return bad(res, headers, "No passkey was sent.");
  try {
    const created = challenges.verifyCreate(data.credential, person.id);
    if (persons.byPasskey(created.id)) throw new PasskeyError("taken");
    const passkey = {
      ...created,
      name: passkeyName(data.name, req),
      created: new Date().toISOString(),
    };
    await persons.setPasskeys(person.id, [...own, passkey]);
    sendJson(
      res,
      201,
      { passkey: { id: passkey.id, name: passkey.name, created: passkey.created } },
      headers,
    );
    return true;
  } catch (error) {
    return passkeyRefused(res, headers, error);
  }
}
