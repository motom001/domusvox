/* The test reads files it wrote into its own temporary folder. */
/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { accessGate, handleTabletRequest, whoIs } from "./access.ts";
import { handleAuthRequest, handlePersonRequest } from "./auth.ts";
import { PersonRegistry, SHARED_IDLE_MS } from "./persons.ts";
import { TabletRegistry } from "./tablets.ts";
import { base32Decode, hotp, totpStep } from "./totp.ts";

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

let clock = Date.UTC(2026, 11, 9, 12);
const now = () => clock;

async function start(persons = new PersonRegistry({ now }), tablets = new TabletRegistry({ now })) {
  server = createServer((req, res) => {
    void (async () => {
      const requester = whoIs(req, tablets, persons);
      if (accessGate(req, res, requester)) return;
      if (await handleAuthRequest(req, res, persons, requester)) return;
      if (await handlePersonRequest(req, res, persons, requester)) return;
      if (await handleTabletRequest(req, res, tablets, requester)) return;
      res.writeHead(200).end("ok");
    })();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return { persons, tablets, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

function send(method: string, body?: unknown, cookie?: string): RequestInit {
  return {
    method,
    headers: {
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(cookie && { Cookie: cookie }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  };
}

function cookies(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0]!)
    .filter((c) => !c.endsWith("="))
    .join("; ");
}

const PASSWORD = "a long enough password";

/** Creates the first person (while the server is open) and redeems the link with a password. */
async function firstPerson(base: string, name = "Ben") {
  const created = await fetch(`${base}/api/persons`, send("POST", { name, role: "setup" }));
  expect(created.status).toBe(201);
  const { link } = (await created.json()) as { link: string };
  const redeemed = await fetch(
    `${base}/api/auth/setup`,
    send("POST", { link, password: PASSWORD }),
  );
  expect(redeemed.status).toBe(200);
  return { link, cookie: cookies(redeemed) };
}

function codeFor(secret: string, at = clock): string {
  return hotp(base32Decode(secret)!, totpStep(at));
}

describe("person accounts (#683)", () => {
  it("closes the open server with the first person and asks for a second factor to set up", async () => {
    const { base } = await start();
    expect(await (await fetch(`${base}/api/me`)).json()).toEqual({ open: true, role: "setup" });
    const { link, cookie } = await firstPerson(base);

    // The link worked once; strangers are out now.
    expect((await fetch(`${base}/api/auth/setup?link=${link}`)).status).toBe(404);
    expect((await fetch(`${base}/api/devices`)).status).toBe(401);

    // With a password alone a person who sets up may switch, not set up.
    const me = (await (await fetch(`${base}/api/me`, send("GET", undefined, cookie))).json()) as {
      role: string;
      person: { name: string; password: boolean };
    };
    expect(me.role).toBe("switch");
    expect(me.person).toMatchObject({ name: "Ben", password: true });
    expect((await fetch(`${base}/api/persons`, send("GET", undefined, cookie))).status).toBe(403);

    // Add an authenticator app, then sign in again with both factors.
    const totp = (await (
      await fetch(`${base}/api/auth/account/totp`, send("POST", {}, cookie))
    ).json()) as { secret: string; uri: string };
    expect(totp.uri).toContain("otpauth://totp/");
    const confirmed = await fetch(
      `${base}/api/auth/account/totp/confirm`,
      send("POST", { code: codeFor(totp.secret) }, cookie),
    );
    const { recoveryCodes } = (await confirmed.json()) as { recoveryCodes: string[] };
    expect(recoveryCodes).toHaveLength(10);

    const first = await fetch(
      `${base}/api/auth/login`,
      send("POST", { name: "ben", password: PASSWORD }),
    );
    expect(await first.json()).toEqual({ next: "totp" });
    const pending = cookies(first);
    // The code just used to confirm does not work twice.
    const reused = await fetch(
      `${base}/api/auth/second`,
      send("POST", { code: codeFor(totp.secret) }, pending),
    );
    expect(reused.status).toBe(401);
    clock += 30_000;
    const second = await fetch(
      `${base}/api/auth/second`,
      send("POST", { code: codeFor(totp.secret) }, pending),
    );
    expect(second.status).toBe(200);
    const full = cookies(second);
    expect(((await second.json()) as { role: string }).role).toBe("setup");
    expect((await fetch(`${base}/api/persons`, send("GET", undefined, full))).status).toBe(200);

    // A recovery code works once instead of the app's code.
    const again = cookies(
      await fetch(`${base}/api/auth/login`, send("POST", { name: "Ben", password: PASSWORD })),
    );
    const recovery = recoveryCodes[0]!.toUpperCase();
    expect((await fetch(`${base}/api/auth/second`, send("POST", { recovery }, again))).status).toBe(
      200,
    );
    const twice = cookies(
      await fetch(`${base}/api/auth/login`, send("POST", { name: "Ben", password: PASSWORD })),
    );
    expect((await fetch(`${base}/api/auth/second`, send("POST", { recovery }, twice))).status).toBe(
      401,
    );

    // Signing out ends the session.
    expect((await fetch(`${base}/api/auth/logout`, send("POST", undefined, full))).status).toBe(
      204,
    );
    expect((await fetch(`${base}/api/devices`, send("GET", undefined, full))).status).toBe(401);
  });

  it("locks a name after five wrong passwords without saying whether it exists", async () => {
    const { base } = await start();
    await firstPerson(base);
    for (let i = 0; i < 5; i += 1) {
      const wrong = await fetch(
        `${base}/api/auth/login`,
        send("POST", { name: "Ben", password: "wrong one!!" }),
      );
      expect(wrong.status).toBe(401);
    }
    const unknown = await fetch(
      `${base}/api/auth/login`,
      send("POST", { name: "Nobody", password: PASSWORD }),
    );
    expect(await unknown.json()).toMatchObject({ reason: "wrong" });
    const locked = await fetch(
      `${base}/api/auth/login`,
      send("POST", { name: "Ben", password: PASSWORD }),
    );
    expect(locked.status).toBe(429);
    clock += 16 * 60_000;
    const later = await fetch(
      `${base}/api/auth/login`,
      send("POST", { name: "Ben", password: PASSWORD }),
    );
    expect(later.status).toBe(200);
  });

  it("keeps persons in their home, like tablets", async () => {
    const persons = new PersonRegistry({ now });
    const { base } = await start(persons);
    await persons.create({ name: "Admin", role: "setup" });
    const { link } = await persons.create({ name: "Pia", role: "setup", home: "a" });
    await persons.create({ name: "Mara", role: "switch", home: "b" });
    const pia = cookies(
      await fetch(`${base}/api/auth/setup`, send("POST", { link, password: PASSWORD })),
    );
    // Give Pia two factors directly, as if she had added an app.
    const secret = await persons.beginTotp(persons.list().find((p) => p.name === "Pia")!.id);
    await persons.confirmTotp(persons.list().find((p) => p.name === "Pia")!.id, codeFor(secret!));
    clock += 30_000;
    const step = cookies(
      await fetch(`${base}/api/auth/login`, send("POST", { name: "Pia", password: PASSWORD })),
    );
    const full = cookies(
      await fetch(`${base}/api/auth/second`, send("POST", { code: codeFor(secret!) }, step)),
    );
    expect(pia).not.toBe(full);
    const list = (await (
      await fetch(`${base}/api/persons`, send("GET", undefined, full))
    ).json()) as {
      persons: { name: string }[];
    };
    expect(list.persons.map((p) => p.name)).toEqual(["Pia"]);
    const elsewhere = await fetch(
      `${base}/api/persons`,
      send("POST", { name: "Guest", role: "view", home: "b" }, full),
    );
    expect(elsewhere.status).toBe(403);
    const here = await fetch(
      `${base}/api/persons`,
      send("POST", { name: "Guest", role: "view" }, full),
    );
    expect(await here.json()).toMatchObject({ person: { home: "a", role: "view" } });
    const taken = await fetch(
      `${base}/api/persons`,
      send("POST", { name: "guest", role: "view" }, full),
    );
    expect(taken.status).toBe(409);
  });

  it("ends a session on a shared tablet after 15 minutes without a request", async () => {
    const tablets = new TabletRegistry({ now });
    const persons = new PersonRegistry({ now });
    const { base } = await start(persons, tablets);
    const paired = await tablets.pair(
      tablets.createPairing("Hallway", "switch", "tablet", "a").code,
    );
    if (!paired.ok) throw new Error(paired.reason);
    const tablet = `domusvox_tablet=${paired.key}`;
    const { link } = await persons.create({ name: "Ben", role: "view", home: "a" });
    const signedIn = await fetch(
      `${base}/api/auth/setup`,
      send("POST", { link, password: PASSWORD }, tablet),
    );
    const both = `${tablet}; ${cookies(signedIn)}`;
    const me = (await (await fetch(`${base}/api/me`, send("GET", undefined, both))).json()) as {
      role: string;
      person?: unknown;
      tablet?: unknown;
    };
    // The person counts, not the tablet: Ben may only view here.
    expect(me).toMatchObject({
      role: "view",
      person: { name: "Ben" },
      tablet: { name: "Hallway" },
    });
    clock += SHARED_IDLE_MS + 1;
    const after = (await (await fetch(`${base}/api/me`, send("GET", undefined, both))).json()) as {
      role: string;
      person?: unknown;
    };
    expect(after.role).toBe("switch");
    expect(after.person).toBeUndefined();
  });

  it("refuses requests from other pages and removing the last person who sets up", async () => {
    const persons = new PersonRegistry({ now });
    const { base } = await start(persons);
    const created = await fetch(`${base}/api/persons`, {
      ...send("POST", { name: "Ben", role: "setup" }),
      headers: { "Content-Type": "application/json", Origin: "http://evil.example" },
    });
    expect(created.status).toBe(403);
    const ben = await persons.create({ name: "Ben", role: "setup" });
    await persons.create({ name: "Pia", role: "view", home: "a" });
    await expect(persons.remove(ben.person.id)).rejects.toThrow("lastSetup");
    await expect(persons.update(ben.person.id, { role: "switch", home: "a" })).rejects.toThrow(
      "lastSetup",
    );
  });

  it("keeps only hashes and seals the file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "domusvox-persons-"));
    try {
      const persons = new PersonRegistry({ dir, now });
      expect(await persons.load()).toBe("disk");
      const { person, link } = await persons.create({ name: "Ben", role: "setup" });
      const started = await persons.redeemLink(link, PASSWORD, {
        shared: false,
        device: "Firefox on Linux",
      });
      const text = await readFile(join(dir, "persons.json"), "utf8");
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(link);
      expect(await readFile(join(dir, "sessions.json"), "utf8")).not.toContain(started!.token);

      const again = new PersonRegistry({ dir, now });
      await again.load();
      expect(again.authenticate(started!.token)?.person.id).toBe(person.id);
      const reset = await again.reset(person.id);
      expect(reset).toMatch(/^dvxl_/u);
      expect(again.authenticate(started!.token)).toBeUndefined();
      expect(again.get(person.id)).toMatchObject({ password: false, totp: false });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
