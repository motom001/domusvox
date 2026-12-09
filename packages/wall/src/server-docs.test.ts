import { describe, expect, it, vi } from "vitest";
import { FileDocStore } from "@domusvox/hub/docs";
import { mergeContacts } from "./contacts/store.ts";
import { SyncedDoc, type DocStorage } from "./server-docs.ts";

/** localStorage of one device. */
function device(): DocStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

/** The DomusVox server as the pages see it, keeping documents like the real one. */
function server() {
  const store = new FileDocStore();
  let online = true;
  const call = async (url: string, init?: RequestInit): Promise<Response> => {
    if (!online) throw new TypeError("Failed to fetch");
    const name = /docs\/([^/]+)$/u.exec(url)?.[1] as "contacts";
    if (!init?.method) {
      const doc = await store.get({ name });
      return doc
        ? Response.json(doc)
        : Response.json({ error: "Nothing kept yet.", rev: 0 }, { status: 404 });
    }
    const body = JSON.parse(init.body as string) as { value: unknown; base: number };
    const saved = await store.put({ name }, body.value, body.base, "2026-12-09T18:00:00Z");
    return saved.ok
      ? Response.json(saved.doc)
      : Response.json({ kept: saved.kept ?? null }, { status: 409 });
  };
  return {
    store,
    fetch: () => call,
    offline: (off: boolean) => {
      online = !off;
    },
  };
}

const parse = (raw: unknown) => (Array.isArray(raw) ? (raw as string[]) : []);
const doc = (storage: DocStorage, srv: ReturnType<typeof server>, merge = false) =>
  new SyncedDoc<string[]>(
    {
      name: "contacts",
      key: "test.list",
      parse,
      empty: [],
      merge: merge ? (a, b) => [...new Set([...a, ...b])] : undefined,
    },
    () => storage,
    srv.fetch,
  );

describe("documents kept on the DomusVox server (#685)", () => {
  it("shows on a second device what the first one saved", async () => {
    const srv = server();
    const tablet = doc(device(), srv);
    const phone = doc(device(), srv);
    expect(await tablet.save(["plumber"])).toBe("sent");

    const heard: string[][] = [];
    phone.onChange((v) => heard.push(v));
    expect(phone.load()).toEqual([]);
    expect(await phone.sync()).toBe("took");
    expect(phone.load()).toEqual(["plumber"]);
    expect(heard).toEqual([["plumber"]]);
    expect(await phone.sync()).toBe("same");
  });

  it("sends what a browser kept before there was a server, once", async () => {
    const srv = server();
    const old = device();
    old.setItem("test.list", JSON.stringify(["grid operator"]));
    expect(await doc(old, srv).sync()).toBe("sent");
    expect(await srv.store.get({ name: "contacts" })).toMatchObject({
      value: ["grid operator"],
      rev: 1,
    });
    expect(await doc(old, srv).sync()).toBe("same");
  });

  it("merges two browsers that both kept something before", async () => {
    const srv = server();
    const a = device();
    const b = device();
    a.setItem("test.list", JSON.stringify(["plumber"]));
    b.setItem("test.list", JSON.stringify(["electrician"]));
    await doc(a, srv, true).sync();
    expect(await doc(b, srv, true).sync()).toBe("merged");
    expect((await srv.store.get({ name: "contacts" }))?.value).toEqual(["plumber", "electrician"]);
  });

  it("keeps a change aside instead of losing it, where it cannot merge", async () => {
    const srv = server();
    const a = device();
    const b = device();
    const onA = doc(a, srv);
    const onB = doc(b, srv);
    await onA.save(["one"]);
    await onB.sync();
    await onA.save(["two"]);
    // B changes its copy, which is still revision 1.
    expect(await onB.save(["three"])).toBe("conflict");
    expect(onB.load()).toEqual(["two"]);
    expect(b.getItem("test.list.unsent")).toBe(JSON.stringify(["three"]));
  });

  it("sends a change made offline with the next sync", async () => {
    const srv = server();
    const on = doc(device(), srv);
    srv.offline(true);
    expect(await on.save(["offline"])).toBe("offline");
    expect(on.load()).toEqual(["offline"]);
    srv.offline(false);
    expect(await on.sync()).toBe("sent");
    expect((await srv.store.get({ name: "contacts" }))?.value).toEqual(["offline"]);
  });

  it("sends a burst of saves once it is quiet", async () => {
    const srv = server();
    const puts: string[] = [];
    const storage = device();
    const on = new SyncedDoc<string[]>(
      { name: "contacts", key: "test.list", parse, empty: [] },
      () => storage,
      () => (url, init) => {
        if (init?.method) puts.push(init.body as string);
        return srv.fetch()(url, init);
      },
    );
    vi.useFakeTimers();
    on.saveQuietly(["a"]);
    on.saveQuietly(["a", "b"]);
    expect(on.load()).toEqual(["a", "b"]);
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
    await on.sync();
    expect(puts).toHaveLength(1);
    expect((await srv.store.get({ name: "contacts" }))?.value).toEqual(["a", "b"]);
  });

  it("works as before without a server", async () => {
    const storage = device();
    const on = new SyncedDoc<string[]>(
      { name: "contacts", key: "test.list", parse, empty: [] },
      () => storage,
      () => () => Promise.resolve(new Response("<html>", { status: 404 })),
    );
    expect(await on.save(["demo"])).toBe("none");
    expect(on.load()).toEqual(["demo"]);
  });

  it("takes the server's again where this tablet may not save", async () => {
    const srv = server();
    await doc(device(), srv).save(["kept"]);
    const viewer = device();
    // A tablet that may only look shares the store but may not write.
    const shared = new SyncedDoc<string[]>(
      { name: "contacts", key: "test.list", parse, empty: [] },
      () => viewer,
      () => async (url, init) =>
        init?.method ? Response.json({}, { status: 403 }) : srv.fetch()(url, init),
    );
    expect(await shared.sync()).toBe("took");
    expect(await shared.save(["mine"])).toBe("conflict");
    expect(viewer.getItem("test.list.unsent")).toBe(JSON.stringify(["mine"]));
    expect(await shared.sync()).toBe("took");
    expect(shared.load()).toEqual(["kept"]);
  });
});

describe("the contact directory in two browsers", () => {
  it("keeps every contact of both, this browser's where both have one", () => {
    const a = { id: "a", kind: "company", name: "Netz" } as const;
    const b = { id: "b", kind: "person", name: "Elektriker" } as const;
    const a2 = { ...a, phone: "123" };
    expect(mergeContacts([a], [a2, b])).toEqual([a2, b]);
  });
});
