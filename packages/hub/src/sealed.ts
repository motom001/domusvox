/**
 * Secrets in the data folder, encrypted at rest (#582).
 *
 * The files that hold keys and passwords (smart home keys, Ablago, Fully Kiosk,
 * tablet keys, AI keys, the hub key for the smart home) are written sealed with
 * AES-256-GCM, so a copy of the data folder alone does not hand out the keys to
 * the house. The key never lies in the data folder:
 *
 * - DOMUSVOX_SECRET_KEY: a passphrase of at least 16 characters, or
 * - DOMUSVOX_SECRET_KEY_FILE: a file with the key; DomusVox creates it with a
 *   random key the first time. In the container it is /keys/secret.key when
 *   nothing else is set.
 *
 * A restore on another machine needs the data folder and the same key (the
 * passphrase or the key file). Files written before #582 are plain; they are
 * read as they are and sealed the first time they are read with a key.
 */
/* File names here come from the server's own configuration (data folder, key
   file), never from a request. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const PREFIX = "domusvox-sealed:v1:";
const KEY_BYTES = 32;
const IV_BYTES = 12;
/** Fixed salt: the passphrase must give the same key on every machine. */
const SALT = "domusvox-secret-key-v1";
const MIN_PASSPHRASE = 16;

let current: Buffer | undefined;

/** Uses this key from now on; undefined writes plain again (tests, memory only). */
export function useSecretKey(key: Buffer | undefined): void {
  if (key && key.length !== KEY_BYTES) throw new Error(`a secret key has ${KEY_BYTES} bytes`);
  current = key;
}

/** True if a key is in use, so secrets are written sealed. */
export function sealing(): boolean {
  return current !== undefined;
}

export function isSealed(text: string): boolean {
  return text.startsWith(PREFIX);
}

/** The text sealed with the key in use, or the text itself without a key. */
export function seal(text: string, key: Buffer | undefined = current): string {
  if (!key) return text;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${body.toString("base64")}`;
}

/** Thrown when a sealed file cannot be opened: no key, or not the key it was sealed with. */
export class SealedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SealedError";
  }
}

/** The plain text of a sealed text; a plain text comes back as it is. */
export function unseal(text: string, key: Buffer | undefined = current): string {
  if (!isSealed(text)) return text;
  if (!key) throw new SealedError("sealed, but no secret key is set");
  const [iv, tag, body] = text.slice(PREFIX.length).split(":");
  if (iv === undefined || tag === undefined || body === undefined) {
    throw new SealedError("not a sealed text");
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString(
      "utf8",
    );
  } catch {
    throw new SealedError("sealed with another key");
  }
}

/**
 * Reads a file that holds secrets. A plain file from before #582 is sealed in
 * place the first time it is read with a key; if that fails it stays readable.
 */
export async function readSealed(file: string): Promise<string> {
  const raw = await readFile(file, "utf8");
  if (isSealed(raw)) return unseal(raw);
  if (current) {
    try {
      await writeFile(`${file}.seal`, seal(raw), { mode: 0o600 });
      await rename(`${file}.seal`, file);
    } catch {
      // Read only or full: it stays plain and is sealed with the next change.
    }
  }
  return raw;
}

/** Where the key comes from, for the start message; never the key itself. */
export type SecretKeySource =
  | { readonly from: "env" }
  | { readonly from: "file"; readonly file: string; readonly created: boolean }
  | { readonly from: "none"; readonly reason: "no-file" | "short" | "unreadable" | "unwritable" };

export interface LoadedSecretKey {
  readonly key?: Buffer;
  readonly source: SecretKeySource;
}

/** The key from a passphrase: the same passphrase gives the same key everywhere. */
export function keyFromPassphrase(passphrase: string): Buffer {
  return scryptSync(passphrase, SALT, KEY_BYTES);
}

/**
 * The secret key from the environment: DOMUSVOX_SECRET_KEY, else the key file
 * DOMUSVOX_SECRET_KEY_FILE, created with a random key if it does not exist yet.
 */
export async function loadSecretKey(
  env: Readonly<Record<string, string | undefined>>,
  /** The key file when DOMUSVOX_SECRET_KEY_FILE is not set, e.g. the container's /keys/secret.key. */
  defaultFile?: string,
): Promise<LoadedSecretKey> {
  const passphrase = env.DOMUSVOX_SECRET_KEY?.trim();
  if (passphrase) {
    if (passphrase.length < MIN_PASSPHRASE) return { source: { from: "none", reason: "short" } };
    return { key: keyFromPassphrase(passphrase), source: { from: "env" } };
  }
  const given = env.DOMUSVOX_SECRET_KEY_FILE?.trim();
  const named = given !== undefined && given !== "" ? given : defaultFile;
  if (!named) return { source: { from: "none", reason: "no-file" } };
  const file = resolve(named);
  try {
    const text = (await readFile(file, "utf8")).trim();
    const key = Buffer.from(text, "base64");
    if (key.length !== KEY_BYTES) return { source: { from: "none", reason: "unreadable" } };
    return { key, source: { from: "file", file, created: false } };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      return { source: { from: "none", reason: "unreadable" } };
    }
  }
  const key = randomBytes(KEY_BYTES);
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    // "wx": never overwrite a key another start may have written meanwhile.
    await writeFile(file, `${key.toString("base64")}\n`, { mode: 0o600, flag: "wx" });
  } catch {
    return { source: { from: "none", reason: "unwritable" } };
  }
  return { key, source: { from: "file", file, created: true } };
}

/** The start message: where the key is and what a restore needs, in plain words. */
export function secretKeyMessage(source: SecretKeySource): string {
  switch (source.from) {
    case "env":
      return "✓ Secrets in the data folder are encrypted with DOMUSVOX_SECRET_KEY. A restore needs the data folder and the same passphrase.";
    case "file":
      return `✓ Secrets in the data folder are encrypted with the key in ${source.file}${source.created ? " (just created)" : ""}. Keep a copy of this file apart from the backup: a restore needs the data folder and this file.`;
    case "none":
      switch (source.reason) {
        case "short":
          return `✗ DOMUSVOX_SECRET_KEY is shorter than ${MIN_PASSPHRASE} characters; secrets in the data folder stay unencrypted.`;
        case "unreadable":
          return "✗ The key in DOMUSVOX_SECRET_KEY_FILE cannot be read; secrets in the data folder stay unencrypted.";
        case "unwritable":
          return "✗ The key file in DOMUSVOX_SECRET_KEY_FILE cannot be created; secrets in the data folder stay unencrypted.";
        case "no-file":
          return "! Secrets in the data folder are not encrypted: set DOMUSVOX_SECRET_KEY or DOMUSVOX_SECRET_KEY_FILE (docs/guides/install-nas.md).";
      }
  }
}
