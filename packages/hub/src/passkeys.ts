/**
 * Passkeys (#683, D73, WebAuthn Level 2): signing in with fingerprint, face or
 * device PIN, as in Ablago. DomusVox ships without npm dependencies, so the
 * few checks a relying party makes are written here with node:crypto:
 *
 * - **Bound to the address:** the RP id is the host name of the request and
 *   the origin must be `https://<host>`, or `http://localhost`. Browsers offer
 *   passkeys nowhere else; on `http://<address>` the answer says so
 *   (`reason: "https"`). Each passkey keeps its RP id and works only there.
 * - **Challenge** of 32 random bytes, once and for 5 minutes, kept in memory.
 * - **User verification** (PIN, biometrics) is always required, so a passkey
 *   counts as two factors.
 * - **Attestation** is not asked for ("none"): DomusVox trusts the person's
 *   own authenticator, not a maker's certificate.
 * - **Counter:** a counter that does not grow (once one was reported) means a
 *   copied passkey and is refused.
 * - **Keys:** ES256, EdDSA and RS256; only the public key is kept (SPKI).
 */
import { createHash, createPublicKey, randomBytes, verify, type KeyObject } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

const CHALLENGE_MS = 5 * 60_000;
const ES256 = -7;
const EDDSA = -8;
const RS256 = -257;

/** Flags in the authenticator data. */
const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const ATTESTED = 0x40;

export class PasskeyError extends Error {}

/** Where passkeys work for this request: RP id and expected origin; undefined over plain http. */
export function relyingParty(req: IncomingMessage): { rpId: string; origin: string } | undefined {
  const host = req.headers.host;
  if (!host || host.length > 255) return undefined;
  const colon = host.lastIndexOf(":");
  const hostname = (colon < 0 ? host : host.slice(0, colon)).toLowerCase();
  const port = colon < 0 ? "" : host.slice(colon + 1);
  if (!/^[\w.-]+$/u.test(hostname) || !/^\d{0,5}$/u.test(port)) return undefined;
  const encrypted =
    (req.socket as { encrypted?: boolean }).encrypted === true ||
    req.headers["x-forwarded-proto"] === "https";
  if (hostname === "localhost") {
    return { rpId: hostname, origin: `${encrypted ? "https" : "http"}://${host}` };
  }
  // Browsers refuse an IP address as RP id and every address without HTTPS.
  if (!encrypted || isIP(hostname) !== 0) return undefined;
  return { rpId: hostname, origin: `https://${host}` };
}

// --- A small CBOR reader: maps, arrays, integers, byte and text strings, simple values. ---

type Cbor =
  number | bigint | string | boolean | null | undefined | Uint8Array | Cbor[] | Map<Cbor, Cbor>;

class Reader {
  offset = 0;
  constructor(private readonly bytes: Uint8Array) {}

  private byte(): number {
    const value = this.bytes[this.offset];
    if (value === undefined) throw new PasskeyError("cbor");
    this.offset += 1;
    return value;
  }

  private length(info: number): number {
    if (info < 24) return info;
    let size: number;
    if (info === 24) size = 1;
    else if (info === 25) size = 2;
    else if (info === 26) size = 4;
    else throw new PasskeyError("cbor");
    let value = 0;
    for (let i = 0; i < size; i += 1) value = value * 256 + this.byte();
    return value;
  }

  private take(length: number): Uint8Array {
    if (this.offset + length > this.bytes.length) throw new PasskeyError("cbor");
    const part = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return part;
  }

  read(depth = 0): Cbor {
    if (depth > 8) throw new PasskeyError("cbor");
    const head = this.byte();
    const major = head >> 5;
    const info = head & 31;
    switch (major) {
      case 0:
        return this.length(info);
      case 1:
        return -1 - this.length(info);
      case 2:
        return this.take(this.length(info));
      case 3:
        return new TextDecoder().decode(this.take(this.length(info)));
      case 4: {
        const items: Cbor[] = [];
        for (let i = this.length(info); i > 0; i -= 1) items.push(this.read(depth + 1));
        return items;
      }
      case 5: {
        const map = new Map<Cbor, Cbor>();
        for (let i = this.length(info); i > 0; i -= 1)
          map.set(this.read(depth + 1), this.read(depth + 1));
        return map;
      }
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        throw new PasskeyError("cbor");
      default:
        throw new PasskeyError("cbor");
    }
  }
}

/** Reads one CBOR item; `rest` is where it ended. */
export function readCbor(bytes: Uint8Array): { value: Cbor; rest: number } {
  const reader = new Reader(bytes);
  const value = reader.read();
  return { value, rest: reader.offset };
}

// --- Authenticator data and keys ---

interface AuthData {
  readonly rpIdHash: Buffer;
  readonly flags: number;
  readonly counter: number;
  readonly credentialId?: Buffer;
  readonly coseKey?: Map<Cbor, Cbor>;
}

function parseAuthData(data: Buffer): AuthData {
  if (data.length < 37) throw new PasskeyError("authData");
  const flags = data[32] ?? 0;
  const result = { rpIdHash: data.subarray(0, 32), flags, counter: data.readUInt32BE(33) };
  if ((flags & ATTESTED) === 0) return result;
  if (data.length < 55) throw new PasskeyError("authData");
  const idLength = data.readUInt16BE(53);
  const credentialId = data.subarray(55, 55 + idLength);
  if (credentialId.length !== idLength || idLength === 0 || idLength > 1023) {
    throw new PasskeyError("authData");
  }
  const { value } = readCbor(data.subarray(55 + idLength));
  if (!(value instanceof Map)) throw new PasskeyError("key");
  return { ...result, credentialId, coseKey: value };
}

function bytesOf(value: Cbor): Buffer {
  if (!(value instanceof Uint8Array)) throw new PasskeyError("key");
  return Buffer.from(value);
}

/** A COSE public key as a Node key and its algorithm; only ES256, EdDSA and RS256. */
export function coseToKey(cose: Map<Cbor, Cbor>): { key: KeyObject; alg: number } {
  const kty = cose.get(1);
  const alg = cose.get(3);
  const b64 = (v: Cbor) => bytesOf(v).toString("base64url");
  if (kty === 2 && alg === ES256 && cose.get(-1) === 1) {
    const key = createPublicKey({
      key: { kty: "EC", crv: "P-256", x: b64(cose.get(-2)), y: b64(cose.get(-3)) },
      format: "jwk",
    });
    return { key, alg };
  }
  if (kty === 1 && alg === EDDSA && cose.get(-1) === 6) {
    const key = createPublicKey({
      key: { kty: "OKP", crv: "Ed25519", x: b64(cose.get(-2)) },
      format: "jwk",
    });
    return { key, alg };
  }
  if (kty === 3 && alg === RS256) {
    const key = createPublicKey({
      key: { kty: "RSA", n: b64(cose.get(-1)), e: b64(cose.get(-2)) },
      format: "jwk",
    });
    return { key, alg };
  }
  throw new PasskeyError("algorithm");
}

function verifySignature(alg: number, key: KeyObject, data: Buffer, signature: Buffer): boolean {
  try {
    if (alg === EDDSA) return verify(null, data, key, signature);
    return verify("sha256", data, key, signature);
  } catch {
    return false;
  }
}

function sha256(data: Buffer | string): Buffer {
  return createHash("sha256").update(data).digest();
}

function b64(value: unknown, max = 16_384): Buffer {
  if (typeof value !== "string" || value.length > max || !/^[\w-]*={0,2}$/u.test(value)) {
    throw new PasskeyError("format");
  }
  return Buffer.from(value, "base64url");
}

interface ClientData {
  readonly type: string;
  readonly challenge: string;
  readonly origin: string;
}

function clientData(raw: Buffer): ClientData {
  const data = JSON.parse(raw.toString("utf8")) as Partial<ClientData>;
  if (
    typeof data.type !== "string" ||
    typeof data.challenge !== "string" ||
    typeof data.origin !== "string"
  ) {
    throw new PasskeyError("clientData");
  }
  return data as ClientData;
}

// --- What the server keeps between options and answer ---

interface Challenge {
  readonly purpose: "create" | "get";
  readonly rpId: string;
  readonly origin: string;
  /** The person a new passkey is for. */
  readonly person?: string | undefined;
  readonly until: number;
}

export interface NewPasskey {
  readonly id: string;
  readonly publicKey: string;
  readonly alg: number;
  readonly counter: number;
  readonly rpId: string;
}

export interface UsedPasskey {
  readonly id: string;
  readonly counter: number;
}

/** A credential from the browser, as `PublicKeyCredential.toJSON()` gives it. */
export interface CredentialJson {
  readonly id?: unknown;
  readonly type?: unknown;
  readonly response?: {
    readonly clientDataJSON?: unknown;
    readonly attestationObject?: unknown;
    readonly authenticatorData?: unknown;
    readonly signature?: unknown;
    readonly userHandle?: unknown;
  };
}

export class PasskeyChallenges {
  private readonly open = new Map<string, Challenge>();

  constructor(private readonly now: () => number = Date.now) {}

  /** A new challenge (base64url); at most 1000 open at once. */
  issue(challenge: Omit<Challenge, "until">): string {
    const now = this.now();
    for (const [key, c] of this.open) if (c.until < now) this.open.delete(key);
    if (this.open.size >= 1000) {
      const oldest = this.open.keys().next().value;
      if (oldest !== undefined) this.open.delete(oldest);
    }
    const value = randomBytes(32).toString("base64url");
    this.open.set(value, { ...challenge, until: now + CHALLENGE_MS });
    return value;
  }

  /** Takes a challenge once; undefined if unknown, used or expired. */
  private take(value: string, purpose: Challenge["purpose"]): Challenge | undefined {
    const challenge = this.open.get(value);
    this.open.delete(value);
    if (!challenge || challenge.until < this.now() || challenge.purpose !== purpose)
      return undefined;
    return challenge;
  }

  /**
   * Checks a new passkey (navigator.credentials.create) for `person` and
   * returns what to keep. Throws PasskeyError when anything does not fit.
   */
  verifyCreate(credential: CredentialJson, person: string): NewPasskey {
    const raw = b64(credential.response?.clientDataJSON);
    const data = clientData(raw);
    if (data.type !== "webauthn.create") throw new PasskeyError("type");
    const challenge = this.take(data.challenge, "create");
    if (challenge?.person !== person) throw new PasskeyError("challenge");
    if (data.origin !== challenge.origin) throw new PasskeyError("origin");
    const { value } = readCbor(b64(credential.response?.attestationObject, 65_536));
    if (!(value instanceof Map)) throw new PasskeyError("attestation");
    const auth = parseAuthData(bytesOf(value.get("authData")));
    if (!auth.rpIdHash.equals(sha256(challenge.rpId))) throw new PasskeyError("rpId");
    checkFlags(auth.flags);
    if (!auth.credentialId || !auth.coseKey) throw new PasskeyError("authData");
    const { key, alg } = coseToKey(auth.coseKey);
    const id = auth.credentialId.toString("base64url");
    if (typeof credential.id === "string" && credential.id !== id) throw new PasskeyError("id");
    return {
      id,
      publicKey: key.export({ type: "spki", format: "der" }).toString("base64url"),
      alg,
      counter: auth.counter,
      rpId: challenge.rpId,
    };
  }

  /**
   * Checks a sign-in (navigator.credentials.get) against the stored passkey
   * `find` returns for the credential id; gives the new counter.
   */
  verifyGet(
    credential: CredentialJson,
    find: (
      id: string,
    ) => { publicKey: string; alg?: number | undefined; counter: number; rpId: string } | undefined,
  ): UsedPasskey {
    const raw = b64(credential.response?.clientDataJSON);
    const data = clientData(raw);
    if (data.type !== "webauthn.get") throw new PasskeyError("type");
    const challenge = this.take(data.challenge, "get");
    if (!challenge) throw new PasskeyError("challenge");
    if (data.origin !== challenge.origin) throw new PasskeyError("origin");
    if (typeof credential.id !== "string" || credential.id.length > 1400)
      throw new PasskeyError("id");
    const stored = find(credential.id);
    if (stored?.rpId !== challenge.rpId) throw new PasskeyError("unknown");
    const authData = b64(credential.response?.authenticatorData);
    const auth = parseAuthData(authData);
    if (!auth.rpIdHash.equals(sha256(challenge.rpId))) throw new PasskeyError("rpId");
    checkFlags(auth.flags);
    const key = createPublicKey({
      key: Buffer.from(stored.publicKey, "base64url"),
      format: "der",
      type: "spki",
    });
    const alg = stored.alg ?? algOf(key);
    const signed = Buffer.concat([authData, sha256(raw)]);
    if (!verifySignature(alg, key, signed, b64(credential.response?.signature))) {
      throw new PasskeyError("signature");
    }
    if ((auth.counter !== 0 || stored.counter !== 0) && auth.counter <= stored.counter) {
      throw new PasskeyError("counter");
    }
    return { id: credential.id, counter: auth.counter };
  }
}

function checkFlags(flags: number): void {
  if ((flags & USER_PRESENT) === 0 || (flags & USER_VERIFIED) === 0) {
    throw new PasskeyError("verification");
  }
}

function algOf(key: KeyObject): number {
  if (key.asymmetricKeyType === "ed25519") return EDDSA;
  if (key.asymmetricKeyType === "rsa") return RS256;
  return ES256;
}

/** The algorithms DomusVox asks for, best first. */
export const PUB_KEY_PARAMS = [ES256, EDDSA, RS256].map((alg) => ({ type: "public-key", alg }));
