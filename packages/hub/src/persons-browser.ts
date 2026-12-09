/**
 * The views' side of person accounts (#683, D73): signing in with a passkey
 * or a password and a second factor, the own account, and the persons in the
 * Workbench. No Node.js here.
 */
import type { PersonInfo, SessionInfo } from "./persons.ts";
import type { Role, TabletScope } from "./tablets.ts";

export type { PersonInfo, SessionInfo } from "./persons.ts";

interface FetchOptions {
  readonly base?: string;
  readonly fetch?: typeof fetch;
}

/** Thrown with the server's reason ("wrong", "locked", "link", "https", "lastSetup" …). */
export class AuthError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | undefined,
  ) {
    super(`Sign-in request failed (${String(status)}${reason ? `, ${reason}` : ""})`);
  }
}

async function send<T>(
  path: string,
  method: string,
  body: unknown,
  options: FetchOptions,
): Promise<T | undefined> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const response = await doFetch(`${options.base ?? ""}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const answer = (await response.json().catch(() => ({}))) as { reason?: string };
    throw new AuthError(response.status, answer.reason);
  }
  if (response.status === 204) return undefined;
  return (await response.json()) as T;
}

async function must<T>(answer: Promise<T | undefined>): Promise<T> {
  const value = await answer;
  if (value === undefined) throw new AuthError(500, undefined);
  return value;
}

/** After a sign-in step: signed in, or the code from the app comes next. */
export type SignInStep =
  | { readonly next: "totp" }
  | { readonly next?: undefined; readonly person: PersonInfo; readonly role: Role };

export function signIn(name: string, password: string, options: FetchOptions = {}) {
  return must(send<SignInStep>("/api/auth/login", "POST", { name, password }, options));
}

/** The second step: a code from the authenticator app, or a recovery code. */
export function secondFactor(
  answer: { readonly code: string } | { readonly recovery: string },
  options: FetchOptions = {},
) {
  return must(send<SignInStep>("/api/auth/second", "POST", answer, options));
}

export async function signOut(options: FetchOptions = {}): Promise<void> {
  await send("/api/auth/logout", "POST", undefined, options);
}

/** Whom an open setup link is for. */
export function setupLinkInfo(link: string, options: FetchOptions = {}) {
  return must(
    send<{ name: string; role: Role }>(
      `/api/auth/setup?link=${encodeURIComponent(link)}`,
      "GET",
      undefined,
      options,
    ),
  );
}

export function setUpWithPassword(link: string, password: string, options: FetchOptions = {}) {
  return must(send<SignInStep>("/api/auth/setup", "POST", { link, password }, options));
}

// --- Passkeys ---

/** True if this browser can use passkeys here: a secure page (HTTPS or localhost) with WebAuthn. */
export function passkeysPossible(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential === "function"
  );
}

function fromB64(text: string): ArrayBuffer {
  const base64 = text.replace(/-/gu, "+").replace(/_/gu, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function toB64(buffer: ArrayBuffer | null | undefined): string | undefined {
  if (!buffer) return undefined;
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

interface CreationJson {
  readonly challenge: string;
  readonly user: { readonly id: string; readonly name: string; readonly displayName: string };
  readonly excludeCredentials?: readonly { readonly type: string; readonly id: string }[];
}

function creationOptions(json: CreationJson): PublicKeyCredentialCreationOptions {
  return {
    ...(json as unknown as PublicKeyCredentialCreationOptions),
    challenge: fromB64(json.challenge),
    user: { ...json.user, id: fromB64(json.user.id) },
    excludeCredentials: (json.excludeCredentials ?? []).map((c) => ({
      type: "public-key",
      id: fromB64(c.id),
    })),
  };
}

/** A credential as the server reads it (like PublicKeyCredential.toJSON()). */
function credentialJson(credential: Credential | null): unknown {
  if (!credential || !(credential instanceof PublicKeyCredential)) {
    throw new AuthError(400, "cancelled");
  }
  const response = credential.response;
  const attestation =
    "attestationObject" in response
      ? toB64((response as AuthenticatorAttestationResponse).attestationObject)
      : undefined;
  const assertion = response as Partial<AuthenticatorAssertionResponse>;
  return {
    id: credential.id,
    type: credential.type,
    response: {
      clientDataJSON: toB64(response.clientDataJSON),
      ...(attestation && { attestationObject: attestation }),
      ...(assertion.authenticatorData && {
        authenticatorData: toB64(assertion.authenticatorData),
        signature: toB64(assertion.signature),
        userHandle: toB64(assertion.userHandle),
      }),
    },
  };
}

async function create(json: CreationJson): Promise<unknown> {
  try {
    return credentialJson(await navigator.credentials.create({ publicKey: creationOptions(json) }));
  } catch (error) {
    if (error instanceof AuthError) throw error;
    // The person closed the dialog or the device said no.
    throw new AuthError(400, "cancelled");
  }
}

/** Signs in with a passkey of this device; the browser asks which one. */
export async function signInWithPasskey(options: FetchOptions = {}) {
  const json = await must(
    send<{ challenge: string; rpId: string; timeout: number }>(
      "/api/auth/passkey/options",
      "POST",
      {},
      options,
    ),
  );
  let credential: unknown;
  try {
    credential = credentialJson(
      await navigator.credentials.get({
        publicKey: {
          challenge: fromB64(json.challenge),
          rpId: json.rpId,
          timeout: json.timeout,
          userVerification: "required",
        },
      }),
    );
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(400, "cancelled");
  }
  return must(send<SignInStep>("/api/auth/passkey", "POST", { credential }, options));
}

/** Sets up an account from its link with a passkey instead of a password. */
export async function setUpWithPasskey(link: string, name: string, options: FetchOptions = {}) {
  const json = await must(
    send<CreationJson>("/api/auth/setup/passkey/options", "POST", { link }, options),
  );
  const credential = await create(json);
  return must(
    send<SignInStep>("/api/auth/setup/passkey", "POST", { link, credential, name }, options),
  );
}

/** Adds a passkey of this device to the signed-in person. */
export async function addPasskey(name: string, options: FetchOptions = {}) {
  const json = await must(
    send<CreationJson>("/api/auth/account/passkeys/options", "POST", {}, options),
  );
  const credential = await create(json);
  return must(
    send<{ passkey: { id: string; name: string } }>(
      "/api/auth/account/passkeys",
      "POST",
      { credential, name },
      options,
    ),
  );
}

export async function removePasskey(id: string, options: FetchOptions = {}): Promise<void> {
  await send(`/api/auth/account/passkeys/${encodeURIComponent(id)}`, "DELETE", undefined, options);
}

// --- The own account ---

export interface Account {
  readonly person: PersonInfo;
  readonly role: Role;
  readonly session: SessionInfo;
  readonly sessions: readonly SessionInfo[];
}

export function loadAccount(options: FetchOptions = {}) {
  return must(send<Account>("/api/auth/account", "GET", undefined, options));
}

export async function changePassword(
  current: string | undefined,
  password: string,
  options: FetchOptions = {},
): Promise<void> {
  await send(
    "/api/auth/account/password",
    "PUT",
    { ...(current !== undefined && { current }), password },
    options,
  );
}

/** A new secret for an authenticator app, to scan as QR code or type. */
export function beginTotp(options: FetchOptions = {}) {
  return must(send<{ secret: string; uri: string }>("/api/auth/account/totp", "POST", {}, options));
}

/** Confirms the app with a code; gives the recovery codes, shown once. */
export function confirmTotp(code: string, options: FetchOptions = {}) {
  return must(
    send<{ recoveryCodes: string[] }>("/api/auth/account/totp/confirm", "POST", { code }, options),
  );
}

export async function removeTotp(current: string, options: FetchOptions = {}): Promise<void> {
  await send("/api/auth/account/totp", "DELETE", { current }, options);
}

export function newRecoveryCodes(options: FetchOptions = {}) {
  return must(send<{ recoveryCodes: string[] }>("/api/auth/account/recovery", "POST", {}, options));
}

export async function endSession(id: string, options: FetchOptions = {}): Promise<void> {
  await send(`/api/auth/account/sessions/${encodeURIComponent(id)}`, "DELETE", undefined, options);
}

// --- The persons in the Workbench ---

export function listPersons(options: FetchOptions = {}) {
  return must(
    send<{ persons: PersonInfo[]; kept: "disk" | "memory" }>(
      "/api/persons",
      "GET",
      undefined,
      options,
    ),
  );
}

export interface PersonChange {
  readonly name?: string;
  readonly role?: Role;
  /** null: every home (only for a person who sets up). */
  readonly home?: string | null;
  readonly scope?: TabletScope | null;
}

/** A new person and their setup link (once, 24 hours). */
export function createPerson(
  person: PersonChange & { readonly name: string; readonly role: Role },
  options: FetchOptions = {},
) {
  return must(send<{ person: PersonInfo; link: string }>("/api/persons", "POST", person, options));
}

export function changePerson(id: string, change: PersonChange, options: FetchOptions = {}) {
  return must(
    send<{ person: PersonInfo }>(
      `/api/persons/${encodeURIComponent(id)}`,
      "PATCH",
      change,
      options,
    ),
  );
}

/** Takes away every way in and gives a new setup link. */
export function resetPerson(id: string, options: FetchOptions = {}) {
  return must(
    send<{ person: PersonInfo; link: string }>(
      `/api/persons/${encodeURIComponent(id)}/reset`,
      "POST",
      {},
      options,
    ),
  );
}

export async function removePerson(id: string, options: FetchOptions = {}): Promise<void> {
  await send(`/api/persons/${encodeURIComponent(id)}`, "DELETE", undefined, options);
}

/** The address a person opens to set up their account; the link after "#" never reaches a log. */
export function setupAddress(link: string, page: URL): string {
  return new URL(`./login.html#link=${link}`, page).href;
}
