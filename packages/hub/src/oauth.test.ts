import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryLayerStore } from "@domusvox/core";
import type { Requester } from "./access.ts";
import { AiKeyRegistry } from "./ai-keys.ts";
import { JsonHomeDirectory } from "./home-directory.ts";
import { handleMcpRequest } from "./mcp.ts";
import {
  askedRights,
  goodRedirect,
  handleOAuthRequest,
  OAuthServer,
  pkceMatches,
  redirectMatches,
} from "./oauth.ts";
import type { PersonInfo } from "./persons.ts";

const CLAUDE = "https://claude.ai/api/mcp/auth_callback";

function person(over: Partial<PersonInfo> = {}): PersonInfo {
  return {
    id: "p1",
    name: "Alex",
    role: "setup",
    created: "2026-01-01T00:00:00.000Z",
    password: true,
    totp: true,
    recoveryLeft: 10,
    passkeys: [],
    ...over,
  };
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

describe("OAuth helpers", () => {
  it("accepts https, loopback and app schemes, never javascript or plain http", () => {
    expect(goodRedirect(CLAUDE)).toBe(true);
    expect(goodRedirect("http://localhost:3118/callback")).toBe(true);
    expect(goodRedirect("http://127.0.0.1/callback")).toBe(true);
    expect(goodRedirect("cursor://anysphere.cursor-mcp/oauth")).toBe(true);
    expect(goodRedirect("http://evil.example/cb")).toBe(false);
    expect(goodRedirect("javascript:alert(1)")).toBe(false);
    expect(goodRedirect("https://a.example/cb#x")).toBe(false);
  });

  it("matches a loopback on any port, everything else exactly", () => {
    expect(redirectMatches("http://localhost/callback", "http://localhost:51234/callback")).toBe(
      true,
    );
    expect(redirectMatches("http://127.0.0.1/callback", "http://127.0.0.1:8/callback")).toBe(true);
    expect(redirectMatches("http://localhost/callback", "http://localhost:1/other")).toBe(false);
    expect(redirectMatches(CLAUDE, `${CLAUDE}x`)).toBe(false);
    expect(redirectMatches("https://a.example/cb", "https://a.example:444/cb")).toBe(false);
  });

  it("checks PKCE S256", () => {
    const { verifier, challenge } = pkce();
    expect(pkceMatches(verifier, challenge)).toBe(true);
    expect(pkceMatches(`${verifier}x`, challenge)).toBe(false);
    expect(pkceMatches("short", challenge)).toBe(false);
  });

  it("reads the rights a scope asks for", () => {
    expect(askedRights("mcp:read")).toEqual(["read"]);
    expect(askedRights("mcp:read mcp:suggest offline_access")).toEqual(["read", "suggest"]);
    expect(askedRights(undefined)).toEqual(["read", "suggest"]);
  });
});

describe("OAuth for the MCP server", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.close();
    server = undefined;
  });

  async function start(options: { who?: PersonInfo | undefined; role?: "view" | "setup" } = {}) {
    let who: PersonInfo | undefined = options.who ?? person();
    let now = Date.parse("2026-12-01T10:00:00Z");
    const oauth = new OAuthServer({
      personOf: (id) => (who?.id === id ? who : undefined),
      now: () => now,
    });
    const directory = new JsonHomeDirectory();
    await directory.put("h1", "Home one");
    await directory.put("h2", "Home two");
    const stores = new Map<string, MemoryLayerStore>();
    const mcp = {
      keys: new AiKeyRegistry(),
      oauth,
      storeFor: (id: string) => {
        let store = stores.get(id);
        if (!store) stores.set(id, (store = new MemoryLayerStore()));
        return store;
      },
      directory,
      elements: () => Promise.resolve([]),
      version: "test",
    };
    let signedIn = true;
    server = createServer((req, res) => {
      const requester: Requester =
        signedIn && who
          ? {
              open: false,
              role: options.role ?? who.role,
              person: who,
              principal: { kind: "person", id: who.id },
            }
          : { open: false, role: undefined };
      void (async () => {
        if (await handleOAuthRequest(req, res, oauth, requester)) return;
        if (await handleMcpRequest(req, res, mcp)) return;
        res.writeHead(404).end();
      })();
    });
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    return {
      base,
      oauth,
      setWho: (p: PersonInfo | undefined) => {
        who = p;
      },
      signOut: () => {
        signedIn = false;
      },
      later: (ms: number) => {
        now += ms;
      },
    };
  }

  async function register(base: string, body: Record<string, unknown> = {}) {
    const r = await fetch(`${base}/oauth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Claude",
        redirect_uris: [CLAUDE],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        ...body,
      }),
    });
    return { status: r.status, body: (await r.json()) as Record<string, string> };
  }

  async function authorize(base: string, clientId: string, challenge: string, extra = {}) {
    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CLAUDE,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "xyz",
      scope: "mcp:read mcp:suggest",
      resource: `${base}/mcp`,
      ...extra,
    });
    return fetch(`${base}/oauth/authorize?${params.toString()}`, { redirect: "manual" });
  }

  /** Runs the whole flow and returns the token answer. */
  async function connect(
    base: string,
    right: "read" | "suggest" = "read",
    share: readonly string[] = [],
  ) {
    const client = await register(base);
    const { verifier, challenge } = pkce();
    const start = await authorize(base, client.body.client_id ?? "", challenge);
    const id = /#request=(.+)$/u.exec(start.headers.get("location") ?? "")?.[1] ?? "";
    const decided = await fetch(`${base}/api/auth/oauth/requests/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allow: true, right, share }),
    });
    const back = new URL(((await decided.json()) as { redirect: string }).redirect);
    const code = back.searchParams.get("code") ?? "";
    const r = await fetch(`${base}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: CLAUDE,
        client_id: client.body.client_id ?? "",
        code_verifier: verifier,
        resource: `${base}/mcp`,
      }).toString(),
    });
    return {
      status: r.status,
      body: (await r.json()) as Record<string, string>,
      back,
      code,
      verifier,
      clientId: client.body.client_id ?? "",
    };
  }

  const rpc = (base: string, token: string, method: string, params = {}) =>
    fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });

  it("points an app without a token to the metadata, as Claude needs it", async () => {
    const { base } = await start();
    const r = await fetch(`${base}/mcp`, { method: "POST", body: "{}" });
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toContain(
      `resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
    );
    const prm = (await (
      await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)
    ).json()) as Record<string, unknown>;
    expect(prm.resource).toBe(`${base}/mcp`);
    expect(prm.authorization_servers).toEqual([base]);
    const as = (await (
      await fetch(`${base}/.well-known/oauth-authorization-server`)
    ).json()) as Record<string, unknown>;
    expect(as.issuer).toBe(base);
    expect(as.registration_endpoint).toBe(`${base}/oauth/register`);
    expect(as.code_challenge_methods_supported).toEqual(["S256"]);
    expect(as.token_endpoint_auth_methods_supported).toContain("none");
  });

  it("registers an app, lets the person allow it and gives a token that works at /mcp", async () => {
    const { base, oauth } = await start();
    const done = await connect(base, "suggest");
    expect(done.back.origin + done.back.pathname).toBe(CLAUDE);
    expect(done.back.searchParams.get("state")).toBe("xyz");
    expect(done.back.searchParams.get("iss")).toBe(base);
    expect(done.status).toBe(200);
    expect(done.body.token_type).toBe("Bearer");
    expect(done.body.scope).toBe("mcp:read mcp:suggest");
    const tools = (await (await rpc(base, done.body.access_token ?? "", "tools/list")).json()) as {
      result: { tools: { name: string }[] };
    };
    expect(tools.result.tools.map((t) => t.name)).toContain("suggest_place");
    expect(oauth.connections()).toMatchObject([
      { app: "Claude", personName: "Alex", right: "suggest" },
    ]);
  });

  it("refuses a code twice and ends the connection made with it", async () => {
    const { base } = await start();
    const done = await connect(base);
    const again = await fetch(`${base}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: done.code,
        client_id: done.clientId,
        code_verifier: done.verifier,
      }).toString(),
    });
    expect(again.status).toBe(400);
    expect(((await again.json()) as { error: string }).error).toBe("invalid_grant");
    expect((await rpc(base, done.body.access_token ?? "", "ping")).status).toBe(401);
  });

  it("refuses a wrong code_verifier", async () => {
    const { base } = await start();
    const client = await register(base);
    const { challenge } = pkce();
    const r = await authorize(base, client.body.client_id ?? "", challenge);
    const id = /#request=(.+)$/u.exec(r.headers.get("location") ?? "")?.[1] ?? "";
    const decided = await fetch(`${base}/api/auth/oauth/requests/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allow: true, right: "read" }),
    });
    const code =
      new URL(((await decided.json()) as { redirect: string }).redirect).searchParams.get("code") ??
      "";
    const token = await fetch(`${base}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: client.body.client_id ?? "",
        code_verifier: pkce().verifier,
      }).toString(),
    });
    expect(token.status).toBe(400);
  });

  it("replaces the refresh token on every use and refuses the old one", async () => {
    const { base } = await start();
    const done = await connect(base);
    const refresh = (value: string) =>
      fetch(`${base}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: value,
          client_id: done.clientId,
        }).toString(),
      });
    const first = await refresh(done.body.refresh_token ?? "");
    expect(first.status).toBe(200);
    const next = (await first.json()) as Record<string, string>;
    expect(next.refresh_token).not.toBe(done.body.refresh_token);
    const old = await refresh(done.body.refresh_token ?? "");
    expect(old.status).toBe(400);
    expect(((await old.json()) as { error: string }).error).toBe("invalid_grant");
    expect((await rpc(base, done.body.access_token ?? "", "ping")).status).toBe(401);
    expect((await rpc(base, next.access_token ?? "", "ping")).status).toBe(200);
  });

  it("ends the token after an hour", async () => {
    const { base, later } = await start();
    const done = await connect(base);
    later(3600_001);
    expect((await rpc(base, done.body.access_token ?? "", "ping")).status).toBe(401);
  });

  it("gives a person who does not set up only reading, and keeps them in their home", async () => {
    const viewer = person({ role: "view", home: "h1" });
    const { base } = await start({ who: viewer });
    const client = await register(base);
    const { challenge } = pkce();
    const r = await authorize(base, client.body.client_id ?? "", challenge);
    const id = /#request=(.+)$/u.exec(r.headers.get("location") ?? "")?.[1] ?? "";
    const info = (await (await fetch(`${base}/api/auth/oauth/requests/${id}`)).json()) as {
      request: { rights: string[]; host: string };
    };
    expect(info.request.rights).toEqual(["read"]);
    expect(info.request).toMatchObject({ canShare: [] });
    expect(info.request.host).toBe("claude.ai");
    const done = await connect(base, "read");
    const homes = (await (
      await rpc(base, done.body.access_token ?? "", "tools/call", { name: "list_homes" })
    ).json()) as { result: { structuredContent: { homes: { id: string }[] } } };
    expect(homes.result.structuredContent.homes.map((h) => h.id)).toEqual(["h1"]);
  });

  it("shares the fuse box only when a person who sets up chose it", async () => {
    const { base, oauth } = await start();
    const toolsOf = async (token: string) =>
      (
        (await (await rpc(base, token, "tools/list")).json()) as {
          result: { tools: { name: string }[] };
        }
      ).result.tools.map((t) => t.name);
    const plain = await connect(base, "suggest");
    expect(await toolsOf(plain.body.access_token ?? "")).not.toContain("describe_fuse_box");
    const shared = await connect(base, "suggest", ["electrical", "network"]);
    expect(await toolsOf(shared.body.access_token ?? "")).toContain("describe_fuse_box");
    expect(oauth.connections().map((c) => c.share)).toEqual([[], ["electrical"]]);
  });

  it("never shares the fuse box from a person who does not set up", async () => {
    const { base } = await start({ who: person({ role: "view", home: "h1" }) });
    const done = await connect(base, "read", ["electrical"]);
    const tools = (await (await rpc(base, done.body.access_token ?? "", "tools/list")).json()) as {
      result: { tools: { name: string }[] };
    };
    expect(tools.result.tools.map((t) => t.name)).not.toContain("describe_fuse_box");
  });

  it("refuses suggestions to a person who does not set up", async () => {
    const { base } = await start({ who: person({ role: "view", home: "h1" }) });
    const done = await connect(base, "suggest");
    expect(done.back.searchParams.get("error")).toBe("access_denied");
  });

  it("stops the token when the person is removed or signed out in the Workbench", async () => {
    const t = await start();
    const done = await connect(t.base);
    const [connection] = t.oauth.connections();
    const removed = await fetch(`${t.base}/api/ai-keys/connections/${connection?.id ?? ""}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(204);
    expect((await rpc(t.base, done.body.access_token ?? "", "ping")).status).toBe(401);

    const second = await connect(t.base);
    t.setWho(undefined);
    expect((await rpc(t.base, second.body.access_token ?? "", "ping")).status).toBe(401);
  });

  it("asks a signed-out browser to sign in and never redirects to an unknown address", async () => {
    const t = await start();
    const client = await register(t.base);
    const { challenge } = pkce();
    const bad = await authorize(t.base, client.body.client_id ?? "", challenge, {
      redirect_uri: "https://evil.example/cb",
    });
    expect(bad.status).toBe(400);
    expect(bad.headers.get("location")).toBeNull();
    const noPkce = await authorize(t.base, client.body.client_id ?? "", challenge, {
      code_challenge_method: "plain",
    });
    expect(new URL(noPkce.headers.get("location") ?? "").searchParams.get("error")).toBe(
      "invalid_request",
    );
    const ok = await authorize(t.base, client.body.client_id ?? "", challenge);
    const id = /#request=(.+)$/u.exec(ok.headers.get("location") ?? "")?.[1] ?? "";
    t.signOut();
    expect((await fetch(`${t.base}/api/auth/oauth/requests/${id}`)).status).toBe(401);
  });

  it("refuses registrations with plain http addresses", async () => {
    const { base } = await start();
    const r = await register(base, { redirect_uris: ["http://evil.example/cb"] });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("invalid_redirect_uri");
  });

  it("checks the secret of an app that registered with one", async () => {
    const { base } = await start();
    const client = await register(base, { token_endpoint_auth_method: "client_secret_post" });
    expect(client.body.client_secret).toMatch(/^dvxcs_/u);
    const r = await fetch(`${base}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: "x",
        client_id: client.body.client_id ?? "",
        client_secret: "wrong",
      }).toString(),
    });
    expect(r.status).toBe(401);
  });
});
