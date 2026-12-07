import { describe, expect, it } from "vitest";
import mesh from "./fixtures/mesh.json" with { type: "json" };
import {
  digestAuthorization,
  digestChallenge,
  fetchMeshList,
  FritzBoxError,
  type FritzBoxAccess,
} from "./tr064.ts";

const access: FritzBoxAccess = { url: "http://fritz.box:49000", user: "ben", password: "secret" };
const CHALLENGE = 'Digest realm="F!Box SOAP-Auth", nonce="6B1E4A38", algorithm=MD5, qop="auth"';

describe("TR-064 digest login (#522)", () => {
  it("answers the RFC 2617 example", () => {
    const challenge = digestChallenge(
      'Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"',
    );
    const header = digestAuthorization(
      challenge,
      "GET",
      "/dir/index.html",
      "Mufasa",
      "Circle Of Life",
      "0a4f113b",
    );
    expect(header).toContain('response="6629fae49393a05397450978507c4ef1"');
    expect(header).toContain('opaque="5ccc069c403ebaf9f0171e9517f40e41"');
  });
});

describe("fetching the mesh list", () => {
  const box = (password: string): typeof fetch => {
    const fake = (input: string | URL | Request, init?: RequestInit): Response => {
      const url = new URL(input instanceof Request ? input.url : input);
      const auth = new Headers(init?.headers).get("authorization");
      if (url.pathname === "/upnp/control/hosts") {
        if (!auth?.includes('username="ben"') || password !== "secret") {
          return new Response("", { status: 401, headers: { "www-authenticate": CHALLENGE } });
        }
        return new Response(
          "<s:Envelope><s:Body><u:X_AVM-DE_GetMeshListPathResponse>" +
            "<NewX_AVM-DE_MeshListPath>/meshlist.lua?sid=abc&amp;x=1</NewX_AVM-DE_MeshListPath>" +
            "</u:X_AVM-DE_GetMeshListPathResponse></s:Body></s:Envelope>",
        );
      }
      if (url.pathname === "/meshlist.lua" && url.search === "?sid=abc&x=1") {
        return new Response(JSON.stringify(mesh));
      }
      return new Response("", { status: 404 });
    };
    return ((input: string | URL | Request, init?: RequestInit) =>
      Promise.resolve(fake(input, init)));
  };

  it("logs in with digest and reads the list", async () => {
    const list = await fetchMeshList(access, box("secret"));
    expect(list.nodes?.length).toBe(6);
  });

  it("says when the login is refused or the box is not there", async () => {
    await expect(fetchMeshList(access, box("wrong"))).rejects.toMatchObject({ reason: "login" });
    const gone = (() => Promise.reject(new Error("ECONNREFUSED"))) as unknown as typeof fetch;
    await expect(fetchMeshList(access, gone)).rejects.toBeInstanceOf(FritzBoxError);
  });
});
