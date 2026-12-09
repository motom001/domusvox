/* eslint-disable security/detect-non-literal-fs-filename -- temporary test folders */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KioskLink } from "./kiosk.ts";
import {
  isSealed,
  keyFromPassphrase,
  loadSecretKey,
  readSealed,
  seal,
  SealedError,
  secretKeyMessage,
  unseal,
  useSecretKey,
} from "./sealed.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "domusvox-sealed-"));
});
afterEach(async () => {
  useSecretKey(undefined);
  await rm(dir, { recursive: true, force: true });
});

describe("secrets in the data folder (#582)", () => {
  const key = keyFromPassphrase("a made-up passphrase for tests");

  it("seals and opens again, and never shows the secret", () => {
    const text = JSON.stringify({ apiKey: "made-up-key-0000" });
    const sealed = seal(text, key);
    expect(isSealed(sealed)).toBe(true);
    expect(sealed).not.toContain("made-up-key");
    expect(seal(text, key)).not.toBe(sealed);
    expect(unseal(sealed, key)).toBe(text);
  });

  it("refuses without the key or with another one", () => {
    const sealed = seal("secret", key);
    expect(() => unseal(sealed, undefined)).toThrow(SealedError);
    expect(() => unseal(sealed, keyFromPassphrase("another made-up passphrase"))).toThrow(
      SealedError,
    );
  });

  it("writes plain without a key, as before", () => {
    expect(seal("plain")).toBe("plain");
    expect(unseal("plain")).toBe("plain");
  });

  it("seals a plain file from before the first time it is read", async () => {
    const file = join(dir, "values.json");
    await writeFile(file, '{"apiKey":"made-up-key-0000"}');
    useSecretKey(key);
    expect(await readSealed(file)).toBe('{"apiKey":"made-up-key-0000"}');
    const onDisk = await readFile(file, "utf8");
    expect(isSealed(onDisk)).toBe(true);
    expect(onDisk).not.toContain("made-up-key");
    expect(await readSealed(file)).toBe('{"apiKey":"made-up-key-0000"}');
  });

  it("keeps a store's file sealed and reads it back after a restart", async () => {
    const file = join(dir, "tablets", "kiosk.json");
    await mkdir(join(dir, "tablets"));
    await writeFile(
      file,
      JSON.stringify({ hall: { address: "http://192.0.2.10:2323", password: "made-up-0000" } }),
    );
    useSecretKey(key);
    const kiosk = new KioskLink({ file });
    await kiosk.load();
    expect(kiosk.address("hall")).toBe("http://192.0.2.10:2323");
    expect(await readFile(file, "utf8")).not.toContain("made-up-0000");
    const again = new KioskLink({ file });
    await again.load();
    expect(again.address("hall")).toBe("http://192.0.2.10:2323");
  });

  it("takes the passphrase from DOMUSVOX_SECRET_KEY, the same on every machine", async () => {
    const loaded = await loadSecretKey({ DOMUSVOX_SECRET_KEY: "a made-up passphrase for tests" });
    expect(loaded.source).toEqual({ from: "env" });
    expect(loaded.key?.equals(key)).toBe(true);
    expect((await loadSecretKey({ DOMUSVOX_SECRET_KEY: "too short" })).key).toBeUndefined();
  });

  it("creates the key file once and reads it afterwards", async () => {
    const file = join(dir, "keys", "secret.key");
    const first = await loadSecretKey({ DOMUSVOX_SECRET_KEY_FILE: file });
    expect(first.source).toEqual({ from: "file", file, created: true });
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    const again = await loadSecretKey({ DOMUSVOX_SECRET_KEY_FILE: file });
    expect(again.source).toEqual({ from: "file", file, created: false });
    expect(again.key?.equals(first.key ?? Buffer.alloc(0))).toBe(true);
  });

  it("says plainly where the key is and what a restore needs", async () => {
    const none = await loadSecretKey({});
    expect(none.key).toBeUndefined();
    expect(secretKeyMessage(none.source)).toContain("not encrypted");
    const message = secretKeyMessage({ from: "file", file: "/keys/secret.key", created: false });
    expect(message).toContain("/keys/secret.key");
    expect(message).toContain("restore");
  });
});
