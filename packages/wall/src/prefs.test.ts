import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileDocStore } from "@domusvox/hub/docs";

function storage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => {
      items.clear();
    },
    getItem: (key) => items.get(key) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

/** The server, keeping one person's own settings. */
const docs = new FileDocStore();
const place = { name: "prefs" as const, owner: "0".repeat(32) };
vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
  if (!init?.method) {
    const doc = await docs.get(place);
    return doc ? Response.json(doc) : Response.json({ rev: 0 }, { status: 404 });
  }
  const body = JSON.parse(init.body as string) as { value: unknown; base: number };
  const saved = await docs.put(place, body.value, body.base, "2026-12-09T19:00:00Z");
  return saved.ok ? Response.json(saved.doc) : Response.json({ kept: saved.kept }, { status: 409 });
});

async function device(store = storage()) {
  vi.resetModules();
  vi.stubGlobal("localStorage", store);
  return { store, ...(await import("./prefs.ts")) };
}

describe("own settings follow the person (#685)", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it("brings the language and favourites of the laptop to the phone", async () => {
    const laptop = await device();
    laptop.store.setItem("domusvox.language", "de");
    laptop.store.setItem("domusvox.favourites", JSON.stringify({ home: ["lamp"] }));
    // Kept before there was a server copy: sent the first time.
    await laptop.syncPrefs();
    expect((await docs.get(place))?.value).toMatchObject({ "domusvox.language": "de" });

    const phone = await device();
    phone.store.setItem("domusvox.language", "en");
    await phone.syncPrefs();
    // The person's settings win over what the phone had.
    expect(phone.store.getItem("domusvox.language")).toBe("de");
    expect(phone.store.getItem("domusvox.favourites")).toBe(JSON.stringify({ home: ["lamp"] }));
  });

  it("sends a setting changed later, once it is quiet", async () => {
    const phone = await device();
    await phone.syncPrefs();
    vi.useFakeTimers();
    phone.store.setItem("domusvox.house3d.look", "contrast");
    phone.notePrefs();
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    await phone.prefsDoc.sync();
    expect((await docs.get(place))?.value).toMatchObject({ "domusvox.house3d.look": "contrast" });
  });
});
