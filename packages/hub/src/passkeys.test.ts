import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { accessGate, handleTabletRequest, whoIs } from "./access.ts";
import { handleAuthRequest, handlePersonRequest } from "./auth.ts";
import { PasskeyChallenges, readCbor, relyingParty } from "./passkeys.ts";
import { PersonRegistry } from "./persons.ts";
import { TabletRegistry } from "./tablets.ts";

// --- A small CBOR writer and a software authenticator, for the tests only ---

type Item = number | string | Uint8Array | Map<Item, Item>;

function head(major: number, length: number): Buffer {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 256) return Buffer.from([(major << 5) | 24, length]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(length, 1);
  return b;
}

function cbor(item: Item): Buffer {
  if (typeof item === "number") return item >= 0 ? head(0, item) : head(1, -1 - item);
  if (typeof item === "string") {
    const text = Buffer.from(item);
    return Buffer.concat([head(3, text.length), text]);
  }
  if (item instanceof Map) {
    return Buffer.concat([
      head(5, item.size),
      ...[...item].flatMap(([k, v]) => [cbor(k), cbor(v)]),
    ]);
  }
  return Buffer.concat([head(2, item.length), item]);
}

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();
const b64 = (data: Buffer) => data.toString("base64url");

class Authenticator {
  readonly keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  readonly id = Buffer.from("credential-of-this-test");
  counter = 0;
  flags = 0x01 | 0x04;

  constructor(
    private readonly origin: string,
    private readonly rpId: string,
  ) {}

  private authData(attested: boolean): Buffer {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    const parts: Buffer[] = [
      sha256(this.rpId),
      Buffer.from([this.flags | (attested ? 0x40 : 0)]),
      counter,
    ];
    if (attested) {
      const jwk = this.keys.publicKey.export({ format: "jwk" });
      const cose = new Map<Item, Item>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x!, "base64url")],
        [-3, Buffer.from(jwk.y!, "base64url")],
      ]);
      const length = Buffer.alloc(2);
      length.writeUInt16BE(this.id.length);
      parts.push(Buffer.alloc(16), length, this.id, cbor(cose));
    }
    return Buffer.concat(parts);
  }

  create(challenge: string) {
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: "webauthn.create", challenge, origin: this.origin }),
    );
    const attestationObject = cbor(
      new Map<Item, Item>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", this.authData(true)],
      ]),
    );
    return {
      id: b64(this.id),
      type: "public-key",
      response: { clientDataJSON: b64(clientDataJSON), attestationObject: b64(attestationObject) },
    };
  }

  get(challenge: string, key: KeyObject = this.keys.privateKey) {
    this.counter += 1;
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: "webauthn.get", challenge, origin: this.origin }),
    );
    const authenticatorData = this.authData(false);
    const signature = sign(
      "sha256",
      Buffer.concat([authenticatorData, sha256(clientDataJSON)]),
      key,
    );
    return {
      id: b64(this.id),
      type: "public-key",
      response: {
        clientDataJSON: b64(clientDataJSON),
        authenticatorData: b64(authenticatorData),
        signature: b64(signature),
      },
    };
  }
}

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

async function start() {
  const persons = new PersonRegistry();
  const tablets = new TabletRegistry();
  const challenges = new PasskeyChallenges();
  server = createServer((req, res) => {
    void (async () => {
      const requester = whoIs(req, tablets, persons);
      if (accessGate(req, res, requester)) return;
      if (await handleAuthRequest(req, res, persons, requester, {}, challenges)) return;
      if (await handlePersonRequest(req, res, persons, requester)) return;
      if (await handleTabletRequest(req, res, tablets, requester)) return;
      res.writeHead(200).end("ok");
    })();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  // Passkeys need localhost or HTTPS with a name; the test talks to localhost.
  return { persons, base: `http://localhost:${port}`, origin: `http://localhost:${port}` };
}

const post = (body: unknown, cookie?: string): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) },
  body: JSON.stringify(body),
});

const sessionOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0]!)
    .filter((c) => c.startsWith("domusvox_session=") && !c.endsWith("="))
    .join("; ");

describe("passkeys (#683)", () => {
  it("works only on localhost or over HTTPS with a name", () => {
    const req = (host: string, https = false) =>
      ({
        headers: { host, ...(https && { "x-forwarded-proto": "https" }) },
        socket: {},
      }) as never;
    expect(relyingParty(req("localhost:4173"))).toEqual({
      rpId: "localhost",
      origin: "http://localhost:4173",
    });
    expect(relyingParty(req("192.168.1.20:4173"))).toBeUndefined();
    expect(relyingParty(req("192.168.1.20", true))).toBeUndefined();
    expect(relyingParty(req("domusvox.example"))).toBeUndefined();
    expect(relyingParty(req("domusvox.example", true))).toEqual({
      rpId: "domusvox.example",
      origin: "https://domusvox.example",
    });
  });

  it("sets up a person with a passkey from the setup link and signs in with two factors", async () => {
    const { persons, base, origin } = await start();
    const { link } = await persons.create({ name: "Ben", role: "setup" });
    const device = new Authenticator(origin, "localhost");

    const options = (await (
      await fetch(`${base}/api/auth/setup/passkey/options`, post({ link }))
    ).json()) as { challenge: string; rp: { id: string }; authenticatorSelection: object };
    expect(options.rp.id).toBe("localhost");
    expect(options.authenticatorSelection).toMatchObject({ userVerification: "required" });
    const created = await fetch(
      `${base}/api/auth/setup/passkey`,
      post({ link, credential: device.create(options.challenge), name: "Laptop" }),
    );
    expect(created.status).toBe(200);
    // A passkey counts as two factors: Ben may set up at once.
    expect(((await created.json()) as { role: string }).role).toBe("setup");
    expect(persons.list()[0]).toMatchObject({ passkeys: [{ name: "Laptop" }], password: false });

    const signIn = async (credential: (challenge: string) => unknown) => {
      const { challenge } = (await (
        await fetch(`${base}/api/auth/passkey/options`, post({}))
      ).json()) as { challenge: string };
      return fetch(`${base}/api/auth/passkey`, post({ credential: credential(challenge) }));
    };
    const ok = await signIn((c) => device.get(c));
    expect(ok.status).toBe(200);
    const cookie = sessionOf(ok);
    const me = (await (await fetch(`${base}/api/me`, { headers: { Cookie: cookie } })).json()) as {
      role: string;
    };
    expect(me.role).toBe("setup");

    // Another key, a counter that does not grow, or a challenge used twice are refused.
    const stranger = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    expect((await signIn((c) => device.get(c, stranger))).status).toBe(400);
    device.counter -= 2;
    expect((await signIn((c) => device.get(c))).status).toBe(400);
    device.counter += 5;
    const { challenge } = (await (
      await fetch(`${base}/api/auth/passkey/options`, post({}))
    ).json()) as { challenge: string };
    const once = device.get(challenge);
    expect((await fetch(`${base}/api/auth/passkey`, post({ credential: once }))).status).toBe(200);
    expect((await fetch(`${base}/api/auth/passkey`, post({ credential: once }))).status).toBe(400);

    // Nothing sent, or a credential without a signature, signs nobody in.
    expect((await fetch(`${base}/api/auth/passkey`, post({}))).status).toBe(400);
    expect(
      (await fetch(`${base}/api/auth/passkey`, post({ credential: { id: device.get("x").id } })))
        .status,
    ).toBe(400);

    // Without user verification (just a tap) a passkey does not sign in.
    device.flags = 0x01;
    expect((await signIn((c) => device.get(c))).status).toBe(400);
  });

  it("lets a signed-in person add and remove passkeys", async () => {
    const { persons, base, origin } = await start();
    const { link } = await persons.create({ name: "Pia", role: "view", home: "a" });
    const signedIn = await fetch(
      `${base}/api/auth/setup`,
      post({ link, password: "a long enough password" }),
    );
    const cookie = sessionOf(signedIn);
    const device = new Authenticator(origin, "localhost");
    const { challenge } = (await (
      await fetch(`${base}/api/auth/account/passkeys/options`, post({}, cookie))
    ).json()) as { challenge: string };
    // A challenge for a sign-in does not register a passkey.
    const wrongPurpose = (await (
      await fetch(`${base}/api/auth/passkey/options`, post({}))
    ).json()) as { challenge: string };
    expect(
      (
        await fetch(
          `${base}/api/auth/account/passkeys`,
          post({ credential: device.create(wrongPurpose.challenge) }, cookie),
        )
      ).status,
    ).toBe(400);
    const added = await fetch(
      `${base}/api/auth/account/passkeys`,
      post({ credential: device.create(challenge), name: "Phone" }, cookie),
    );
    expect(added.status).toBe(201);
    const { passkey } = (await added.json()) as { passkey: { id: string } };
    const removed = await fetch(`${base}/api/auth/account/passkeys/${passkey.id}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    expect(removed.status).toBe(204);
    expect(persons.list()[0]?.passkeys).toEqual([]);
  });

  it("reads CBOR and refuses what is cut short", () => {
    expect(
      readCbor(
        cbor(
          new Map<Item, Item>([
            ["a", 1],
            [-7, "x"],
          ]),
        ),
      ).value,
    ).toEqual(
      new Map<unknown, unknown>([
        ["a", 1],
        [-7, "x"],
      ]),
    );
    expect(() => readCbor(cbor("hello").subarray(0, 3))).toThrow();
  });
});
