import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  addOpeningToWall,
  addRoom,
  HOUSE_SCHEMA,
  houseToIfcx,
  ifcxToHouse,
  MAIN_BRANCH,
  MemoryLayerStore,
  type AssistantElement,
  type House,
} from "@domusvox/core";
import { AiKeyRegistry, handleAiKeyRequest, type AiRight } from "./ai-keys.ts";
import { JsonHomeDirectory } from "./home-directory.ts";
import { handleMcpRequest, MCP_PATH } from "./mcp.ts";

const radiator: AssistantElement = {
  packageId: "building_services",
  key: "panel_radiator",
  category: "heating",
  names: { en: "Panel radiator", de: "Flachheizkörper" },
  spoken: { en: "Panel radiator under the window", de: "Flachheizkörper unter dem Fenster" },
  size: { width: 1, depth: 0.12, height: 0.6 },
  resize: { width: [0.4, 3], height: [0.3, 0.9] },
  placement: { rule: "at-wall", gap: 0.04 },
};

/** A bathroom 3 × 2.5 with one window in the north wall. */
function bathroom(): { house: House; window: string } {
  const empty: House = {
    schema: HOUSE_SCHEMA,
    building: { name: "Test", floors: [{ id: "eg", level: 0, name: { en: "Ground floor" } }] },
    apartment: { rooms: [], walls: [], openings: [] },
    household: { devices: [] },
  };
  const room = addRoom(
    empty,
    "eg",
    { x: 0, y: 0, width: 3, depth: 2.5 },
    { name: { en: "Bathroom", de: "Bad" }, use: "bathroom" },
    () => ({ en: "Room" }),
  );
  const north = room.house.apartment.walls?.find((w) => w.start.y === 0 && w.end.y === 0);
  const done = addOpeningToWall(room.house, north?.id ?? "", "window", { at: 1.5, width: 1 });
  const roomId = done.house.apartment.rooms[0]?.id ?? "";
  const house: House = {
    ...done.house,
    apartment: {
      ...done.house.apartment,
      furniture: [
        {
          id: "socket-a",
          roomId,
          category: "socket",
          element: "electrical:socket",
          footprint: [
            { x: 0.4, y: 0.05 },
            { x: 0.48, y: 0.05 },
            { x: 0.48, y: 0.1 },
            { x: 0.4, y: 0.1 },
          ],
          height: 0.08,
        },
      ],
    },
    electrical: {
      boards: [
        {
          id: "board",
          name: { en: "Board" },
          rows: [{ modules: 12 }],
          labels: { scheme: "continuous" },
        },
      ],
      modules: [
        {
          id: "breaker",
          boardId: "board",
          row: 0,
          slot: 0,
          width: 1,
          kind: "mcb",
          ratedCurrent: 16,
        },
      ],
      circuits: [
        {
          id: "circuit-bath",
          name: { en: "Bathroom" },
          protectedBy: "breaker",
          feeds: ["socket-a"],
        },
      ],
    },
  };
  return {
    house,
    window: done.house.apartment.openings?.find((o) => o.kind === "window")?.id ?? "",
  };
}

/* Answers are checked field by field below; a loose shape keeps the tests short. */
interface Content {
  readonly [field: string]: unknown;
  readonly problem?: string;
  readonly choices?: readonly string[];
  readonly suggestion?: string;
  readonly item?: string;
  readonly name?: string;
  readonly walls?: unknown;
  readonly elements?: readonly { readonly element: string }[];
  readonly suggestions?: unknown;
}
interface Answer {
  readonly result: {
    readonly [field: string]: unknown;
    readonly instructions?: string;
    readonly tools?: readonly { readonly name: string }[];
  };
}

const ORDER = [
  "built",
  "furnishing",
  "smartHome",
  "memory",
  "electrical",
  "network",
  "domusvox",
] as const;

describe("the MCP server for an AI of the person's choice (#497)", () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  async function serve(options: { homes?: boolean; versions?: boolean } = {}) {
    const { house, window } = bathroom();
    const store = new MemoryLayerStore();
    const layers = houseToIfcx(house, { id: "home" });
    if (options.versions !== false) {
      await store.commit(MAIN_BRANCH, {
        origin: "setup",
        layers: ORDER.map((name) => ({ name, file: layers[name] })),
      });
    }
    const directory = new JsonHomeDirectory();
    if (options.homes !== false) await directory.put("home", "Mein Haus");
    const keys = new AiKeyRegistry();
    const deps = {
      keys,
      storeFor: () => store,
      directory,
      elements: () => Promise.resolve([radiator]),
      states: () => new Map(),
      checkTexts: (language: string) =>
        Promise.resolve(
          language === "de"
            ? {
                "checks.rcdBathroom.title": "Bad ohne FI mit 30 mA",
                "checks.rcdBathroom.text": "Alle Stromkreise im Bad brauchen einen FI.",
                "checks.group.wet": "Bad und Dusche",
                "checks.group.wet.how":
                  "Alle Stromkreise, die ein Bad versorgen, brauchen einen FI.",
                "check.route-over-opening": "{floor}: Eine Leitung kreuzt {opening}.",
              }
            : {},
        ),
      version: "0.0.0-test",
    };
    const created = createServer((req, res) => {
      void (async () => {
        if (await handleAiKeyRequest(req, res, keys)) return;
        if (await handleMcpRequest(req, res, deps)) return;
        res.writeHead(404).end();
      })();
    });
    server = created;
    await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${String((created.address() as AddressInfo).port)}`;
    return { base, store, keys, window };
  }

  async function keyFor(base: string, right: AiRight, share: string[] = []): Promise<string> {
    const answer = await fetch(`${base}/api/ai-keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: `Claude ${right}`, right, share }),
    });
    expect(answer.status).toBe(201);
    return ((await answer.json()) as { key: string }).key;
  }

  let next = 1;
  const rpc = async (base: string, key: string | undefined, method: string, params = {}) => {
    const answer = await fetch(`${base}${MCP_PATH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(key && { Authorization: `Bearer ${key}` }),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: next++, method, params }),
    });
    return { status: answer.status, body: (await answer.json()) as Answer };
  };
  const call = async (base: string, key: string, name: string, args: Record<string, unknown>) =>
    (await rpc(base, key, "tools/call", { name, arguments: args })).body.result as {
      structuredContent: Content;
      isError?: boolean;
    };

  it("answers empty with a note instead of an error while no house is saved", async () => {
    const { base } = await serve({ homes: false, versions: false });
    const key = await keyFor(base, "suggest");
    const homes = await call(base, key, "list_homes", { language: "de" });
    expect(homes.isError).toBeUndefined();
    expect(homes.structuredContent).toEqual({
      homes: [],
      note: "Noch kein Haus gespeichert, bitte in DomusVox anlegen.",
    });
    for (const [tool, args] of [
      ["house_overview", {}],
      ["house_state", {}],
      ["list_suggestions", {}],
      ["describe_room", { room: "Bad" }],
      ["check_house", {}],
    ] as const) {
      const answer = await call(base, key, tool, { ...args, language: "de" });
      expect(answer.isError, tool).toBeUndefined();
      expect(answer.structuredContent.note, tool).toBe(
        "Noch kein Haus gespeichert, bitte in DomusVox anlegen.",
      );
    }
    const overview = await call(base, key, "house_overview", {});
    expect(overview.structuredContent).toEqual({
      floors: [],
      note: "No house saved yet; please create one in DomusVox.",
    });
    // Suggesting still needs a house.
    const place = await call(base, key, "suggest_place", { element: "x", room: "Bad" });
    expect(place.isError).toBe(true);
  });

  it("answers empty with a note for a home without a saved house", async () => {
    const { base } = await serve({ versions: false });
    const key = await keyFor(base, "read");
    const overview = await call(base, key, "house_overview", { language: "de" });
    expect(overview.isError).toBeUndefined();
    expect(overview.structuredContent).toEqual({
      floors: [],
      note: "Dieses Zuhause hat noch kein gespeichertes Haus, bitte einmal in DomusVox öffnen.",
    });
  });

  it("lets no AI in without a key from the Workbench", async () => {
    const { base } = await serve();
    const answer = await fetch(`${base}${MCP_PATH}`, { method: "POST", body: "{}" });
    expect(answer.status).toBe(401);
    expect(answer.headers.get("www-authenticate")).toContain("Bearer");
    const forged = await rpc(base, "dvxai_not-a-key", "ping");
    expect(forged.status).toBe(401);
  });

  it("refuses pages of other sites", async () => {
    const { base } = await serve();
    const key = await keyFor(base, "read");
    const answer = await fetch(`${base}${MCP_PATH}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, Origin: "https://evil.example" },
      body: "{}",
    });
    expect(answer.status).toBe(403);
  });

  it("introduces itself and offers only reading to a read key", async () => {
    const { base } = await serve();
    const key = await keyFor(base, "read");
    const init = await rpc(base, key, "initialize", { protocolVersion: "2025-06-18" });
    expect(init.body.result).toMatchObject({
      protocolVersion: "2025-06-18",
      serverInfo: { name: "domusvox" },
    });
    expect(init.body.result.instructions).toContain("suggestion");
    const tools = (await rpc(base, key, "tools/list")).body.result.tools ?? [];
    expect(tools.map((t) => t.name)).toEqual([
      "list_homes",
      "house_overview",
      "describe_room",
      "search_catalogue",
      "house_state",
      "check_house",
      "list_rules",
    ]);
    const refused = await call(base, key, "suggest_place", { element: "x", room: "Bad" });
    expect(refused.isError).toBe(true);
  });

  it("describes the bathroom and finds the radiator in the catalogue", async () => {
    const { base, window } = await serve();
    const key = await keyFor(base, "read");
    const room = await call(base, key, "describe_room", { room: "Bad", language: "de" });
    expect(room.structuredContent.name).toBe("Bad");
    expect(JSON.stringify(room.structuredContent.walls)).toContain(window);
    const found = await call(base, key, "search_catalogue", {
      words: "Heizkörper",
      language: "de",
    });
    expect(found.structuredContent.elements?.[0]?.element).toBe("building_services:panel_radiator");
  });

  it("keeps a suggestion on a branch of its own and leaves main alone", async () => {
    const { base, store, keys, window } = await serve();
    const key = await keyFor(base, "suggest");
    const mainBefore = (await store.branches()).find((b) => b.name === MAIN_BRANCH)?.head;
    const placed = await call(base, key, "suggest_place", {
      element: "building_services:panel_radiator",
      room: "Bad",
      underWindow: window,
      width: 0.6,
      height: 0.5,
      language: "de",
    });
    expect(placed.isError).toBeUndefined();
    expect(placed.structuredContent).toMatchObject({
      suggestion: "suggestion-1",
      placed: { room: "Bad", facing: "N", widthMetres: 0.6 },
    });
    const branches = await store.branches();
    expect(branches.find((b) => b.name === MAIN_BRANCH)?.head).toBe(mainBefore);
    const branch = branches.find((b) => b.name === "suggestion-1");
    expect(branch?.from).toBe(mainBefore);
    const version = await store.version(branch?.head ?? "");
    expect(version?.origin).toBe("ai: Claude suggest");
    const suggested = ifcxToHouse((await store.layers(branch?.head ?? "")).map((l) => l.file));
    expect(suggested.apartment.furniture?.map((f) => f.element)).toEqual([
      "electrical:socket",
      "building_services:panel_radiator",
    ]);

    // A second step adds to the same suggestion.
    const moved = await call(base, key, "suggest_place", {
      element: "building_services:panel_radiator",
      room: "Bad",
      wall: "N",
      along: "left",
      replaces: placed.structuredContent.item,
      suggestion: "suggestion-1",
    });
    expect(moved.structuredContent.suggestion).toBe("suggestion-1");
    const list = await call(base, key, "list_suggestions", {});
    expect(list.structuredContent.suggestions).toEqual([
      expect.objectContaining({
        suggestion: "suggestion-1",
        added: [placed.structuredContent.item],
      }),
    ]);
    expect(keys.entries().map((e) => e.tool)).toEqual([
      "list_suggestions",
      "suggest_place",
      "suggest_place",
    ]);
    expect(keys.entries()[2]?.summary).toContain("Flachheizkörper");

    const dropped = await call(base, key, "discard_suggestion", { suggestion: "suggestion-1" });
    expect(dropped.isError).toBeUndefined();
    expect((await store.branches()).map((b) => b.name)).toEqual([MAIN_BRANCH]);
  });

  it("asks back with the choices instead of guessing", async () => {
    const { base } = await serve();
    const key = await keyFor(base, "suggest");
    const answer = await call(base, key, "suggest_place", {
      element: "building_services:panel_radiator",
      room: "Bad",
    });
    expect(answer.isError).toBe(true);
    expect(answer.structuredContent.problem).toContain("which wall");
    expect(answer.structuredContent.choices).toHaveLength(4);
  });

  it("stops a removed key at once", async () => {
    const { base, keys } = await serve();
    const key = await keyFor(base, "read");
    expect((await rpc(base, key, "ping")).status).toBe(200);
    const id = keys.list()[0]?.id ?? "";
    expect((await fetch(`${base}/api/ai-keys/${id}`, { method: "DELETE" })).status).toBe(204);
    expect((await rpc(base, key, "ping")).status).toBe(401);
  });

  it("keeps the fuse box from an AI unless the person shared it", async () => {
    const { base } = await serve();
    const key = await keyFor(base, "read");
    const tools = (await rpc(base, key, "tools/list")).body.result.tools ?? [];
    expect(tools.map((t) => t.name)).not.toContain("describe_fuse_box");
    const box = await call(base, key, "describe_fuse_box", {});
    expect(box.isError).toBe(true);
    const room = await call(base, key, "describe_room", { room: "Bad", language: "de" });
    const parts = room.structuredContent.electrical as { id: string; circuits?: unknown }[];
    expect(parts.map((p) => p.id)).toEqual(["socket-a"]);
    expect(parts[0]).not.toHaveProperty("circuits");
    const checked = await call(base, key, "check_house", { language: "de" });
    expect(checked.structuredContent.checked).toEqual(["plan"]);
    expect(checked.structuredContent.notShared).toContain("Workbench");
    expect(JSON.stringify(checked.structuredContent)).not.toContain("rcdBathroom");
  });

  it("checks the fuse box with the Workbench's rules once it is shared", async () => {
    const { base } = await serve();
    const key = await keyFor(base, "read", ["electrical"]);
    const tools = (await rpc(base, key, "tools/list")).body.result.tools ?? [];
    expect(tools.map((t) => t.name)).toContain("describe_fuse_box");
    const box = await call(base, key, "describe_fuse_box", { language: "de" });
    expect(box.structuredContent.circuits).toMatchObject([
      { name: "Bathroom", breaker: "F1", feeds: [{ id: "socket-a" }] },
    ]);
    const room = await call(base, key, "describe_room", { room: "Bad", language: "de" });
    expect(room.structuredContent.electrical).toMatchObject([
      { id: "socket-a", circuits: [{ breaker: "F1" }] },
    ]);
    const checked = await call(base, key, "check_house", {
      language: "de",
      topics: ["electrical"],
    });
    const open = checked.structuredContent.open as { rule: string; text?: string }[];
    expect(open.find((f) => f.rule === "rcdBathroom")?.text).toBe(
      "Bad ohne FI mit 30 mA: Alle Stromkreise im Bad brauchen einen FI.",
    );
    const rules = await call(base, key, "list_rules", { language: "de" });
    expect(rules.structuredContent.plan).toEqual([
      { rule: "route-over-opening", text: "{floor}: Eine Leitung kreuzt {opening}." },
    ]);
    expect(JSON.stringify(rules.structuredContent.electrical)).toContain("Bad und Dusche");
  });

  it("lets an AI write down breakers and circuits as a suggestion, with what they bring in", async () => {
    const { base, store } = await serve();
    const plain = await keyFor(base, "suggest");
    const plainTools = (await rpc(base, plain, "tools/list")).body.result.tools ?? [];
    expect(plainTools.map((t) => t.name)).not.toContain("suggest_circuit");

    const key = await keyFor(base, "suggest", ["electrical"]);
    const mainBefore = (await store.branches()).find((b) => b.name === MAIN_BRANCH)?.head;
    const asked = await call(base, key, "suggest_part", { kind: "mcb", behind: "F9" });
    expect(asked.isError).toBe(true);
    expect(asked.structuredContent.choices?.[0]).toContain("F1");

    const breaker = await call(base, key, "suggest_part", {
      kind: "mcb",
      ratedAmperes: 16,
      characteristic: "B",
      language: "de",
    });
    expect(breaker.structuredContent).toMatchObject({
      suggestion: "suggestion-1",
      part: { label: "F2" },
    });
    const circuit = await call(base, key, "suggest_circuit", {
      name: "Bad Steckdose",
      breaker: "F2",
      cores: 3,
      crossSection: 1.5,
      use: "sockets",
      feeds: ["socket-a"],
      suggestion: "suggestion-1",
      language: "de",
    });
    expect(circuit.isError).toBeUndefined();
    const brought = circuit.structuredContent.newFindings as { rule: string; text?: string }[];
    expect(brought.map((f) => f.rule)).toContain("rcdBathroom");
    expect((circuit.structuredContent.notes as string[]).join(" ")).toContain("already hangs on");

    const branches = await store.branches();
    expect(branches.find((b) => b.name === MAIN_BRANCH)?.head).toBe(mainBefore);
    const list = await call(base, key, "list_suggestions", {});
    expect(list.structuredContent.suggestions).toMatchObject([
      { suggestion: "suggestion-1", fuseBox: { parts: [expect.any(String)] } },
    ]);
  });

  it("does not let a key that expired in", async () => {
    let now = Date.parse("2026-12-07T08:00:00Z");
    const keys = new AiKeyRegistry({ now: () => now });
    const { key } = await keys.create({ name: "Test", right: "read", days: 1 });
    expect(keys.authenticate(key)?.name).toBe("Test");
    now += 2 * 86_400_000;
    expect(keys.authenticate(key)).toBeUndefined();
  });
});
