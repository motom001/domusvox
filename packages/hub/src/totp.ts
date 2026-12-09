/**
 * Codes from an authenticator app (#683, D73): TOTP after RFC 6238 with the
 * values every app understands (SHA-1, 6 digits, 30 seconds), as in Ablago.
 * The secret is 20 random bytes, shown as Base32 and as an otpauth:// link.
 */
import { createHmac, randomBytes } from "node:crypto";

export const TOTP_STEP_SECONDS = 30;
const DIGITS = 6;
/** One step of clock drift either way. */
const DRIFT = 1;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET.charAt((value << (5 - bits)) & 31);
  return out;
}

/** Decodes Base32, ignoring spaces, case and padding; undefined if it is none. */
export function base32Decode(text: string): Buffer | undefined {
  const clean = text.replace(/[\s=]/gu, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) return undefined;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new secret for an authenticator app, in Base32. */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** The code for one counter value (RFC 4226). */
export function hotp(secret: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(message).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 15;
  const number = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** The time step for a moment in milliseconds. */
export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

/**
 * The step a code belongs to, if it is right for now (one step either way)
 * and newer than `usedStep`, so a code works only once; undefined otherwise.
 */
export function checkTotp(
  secret: string,
  code: string,
  nowMs: number,
  usedStep = -1,
): number | undefined {
  const clean = code.replace(/\s/gu, "");
  if (!/^\d{6}$/u.test(clean)) return undefined;
  const key = base32Decode(secret);
  if (!key || key.length === 0) return undefined;
  const now = totpStep(nowMs);
  for (let step = now - DRIFT; step <= now + DRIFT; step += 1) {
    if (step > usedStep && hotp(key, step) === clean) return step;
  }
  return undefined;
}

/** The link an authenticator app reads from a QR code. */
export function otpauthUri(secret: string, account: string, issuer = "DomusVox"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}
