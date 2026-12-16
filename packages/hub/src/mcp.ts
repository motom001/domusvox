/**
 * The MCP server of DomusVox (#497, D68): an AI of the person's choice reads
 * the house and suggests changes, in everyday words.
 *
 *   POST /mcp   JSON-RPC 2.0 (Model Context Protocol, Streamable HTTP, plain JSON answers)
 *
 * Every request needs an AI key from the Workbench (Authorization: Bearer
 * dvxai_…). A key may "read" or "suggest". A suggestion is kept on a branch
 * of its own ("suggestion-1", D57) and never touches main: only a person
 * accepts it in DomusVox. Positions come from the core (placeElement), not
 * from the AI. Tools return no address, no site, no house memory, no network
 * and no camera addresses; the fuse box only to a key the person shared it
 * with. The AI checks the house with the same rules as the Workbench
 * (check_house, list_rules). Switching devices stays with the smart
 * home system (Homey and Home Assistant have MCP servers of their own).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  assistantChecks,
  CHECK_TOPICS,
  describeFuseBox,
  describeRoom,
  electricalInRoom,
  ELECTRICAL_RULE_GROUPS,
  findRooms,
  houseOverview,
  houseState,
  houseToIfcx,
  ifcxToHouse,
  localize,
  MAIN_BRANCH,
  newFindings,
  suggestCircuit,
  suggestPart,
  SUGGESTED_PARTS,
  placeElement,
  removeItem,
  searchElements,
  suggestionChanges,
  type AssistantElement,
  type AssistantFinding,
  type CheckTopic,
  type DeviceStates,
  type House,
  type HouseLayers,
  type LayerStore,
  type PlaceRequest,
} from "@domusvox/core";
import type { HomeDirectory } from "./home-directory.ts";
import {
  aiAllows,
  type AiKeyInfo,
  type AiKeyRegistry,
  type AiRight,
  type AiShared,
} from "./ai-keys.ts";
import { fencedDirectory } from "./home-fence.ts";
import { resourceMetadataUrl, SCOPES, type OAuthServer } from "./oauth.ts";
import { sendJson } from "./server.ts";

export const MCP_PATH = "/mcp";
/** Protocol versions this server speaks, newest first. */
export const MCP_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
/** A tool call with its arguments stays far below this. */
const BODY_LIMIT = 64 * 1024;
/** Branches that hold suggestions start with this. */
export const SUGGESTION_PREFIX = "suggestion-";

/** The layers in stack order, as the apps save them. */
const LAYER_ORDER: readonly (keyof HouseLayers)[] = [
  "built",
  "furnishing",
  "smartHome",
  "memory",
  "electrical",
  "network",
  "domusvox",
];

export interface McpDeps {
  readonly keys: AiKeyRegistry;
  /** Apps signed in by a person with OAuth (Claude connectors); missing: keys only. */
  readonly oauth?: OAuthServer | undefined;
  readonly storeFor: (homeId: string) => LayerStore;
  readonly directory: HomeDirectory;
  /** The element types of the installed official packages. */
  readonly elements: () => Promise<readonly AssistantElement[]>;
  /** The live state of the devices, if a smart home system is connected. */
  readonly states?: () => DeviceStates;
  /** The texts of the checks in a language, as the Workbench shows them; missing: codes only. */
  readonly checkTexts?: (language: string) => Promise<Readonly<Record<string, string>>>;
  readonly version: string;
}

const INSTRUCTIONS = `DomusVox is a digital twin of a home. Use it to help a person describe their home in everyday words.
- Answer in the person's language and pass it as "language" ("de" or "en").
- Read first: house_overview, then describe_room. Ask back when a room, wall or window is unclear; the tools list the choices.
- Never invent elements: search_catalogue first and use the element it returns.
- You cannot change the house. suggest_place and suggest_remove only make a suggestion. Say what you suggested in plain words (room, wall, size) and tell the person to look at it and accept it in DomusVox under Workbench → AI assistants.
- Sizes a person describes are estimates; say so if they ask how exact the plan is.
- DomusVox checks the plan, the lines and (if shared) the fuse box with fixed rules. Read list_rules before suggesting electrical work, call check_house to see what is open, and tell the person about findings in plain words. A finding is a question for a qualified electrician, not a verdict; a person may accept it as meant in DomusVox.
- Sockets, switches and lights are counted per kind along the walls in describe_room ("socket 2"); use those names when you ask back.
- When the fuse box is shared and the person tells you which breaker feeds what, write it down with suggest_part (breakers, RCDs) and suggest_circuit (what a breaker feeds). Each answer lists the findings the suggestion brings in: name them and fix them with the person, or say they need an electrician's look. Never invent a breaker, rating or cable the person did not name; ask.
- You cannot switch devices here; that is done in the smart home system.`;

const language = {
  type: "string",
  enum: ["de", "en"],
  description: "Language of names in the answer",
};
const home = {
  type: "string",
  description: "The home's id from list_homes; may be left out when there is only one",
};
const suggestion = {
  type: "string",
  description: "Add to this open suggestion (e.g. suggestion-1) instead of starting a new one",
};

interface Tool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly right: AiRight;
  readonly inputSchema: Record<string, unknown>;
  readonly annotations: Record<string, boolean>;
}

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const SUGGEST = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

export const TOOLS: readonly Tool[] = [
  {
    name: "list_homes",
    title: "Homes",
    description: "The homes kept in this DomusVox, with id and name.",
    right: "read",
    inputSchema: { type: "object", properties: { language } },
    annotations: READ,
  },
  {
    name: "house_overview",
    title: "House overview",
    description: "Floors and rooms of a home with area, number of windows, furniture and devices.",
    right: "read",
    inputSchema: { type: "object", properties: { home, language } },
    annotations: READ,
  },
  {
    name: "describe_room",
    title: "Describe a room",
    description:
      "One room: size, every wall seen from inside (number, compass direction, length, doors and windows with their distance from the wall's left end), furniture and devices.",
    right: "read",
    inputSchema: {
      type: "object",
      properties: {
        home,
        language,
        room: { type: "string", description: "Room id, name or use, e.g. 'Bad' or 'kitchen'" },
      },
      required: ["room"],
    },
    annotations: READ,
  },
  {
    name: "search_catalogue",
    title: "Search the catalogue",
    description:
      "Element types from the installed packages that fit the words (e.g. 'Heizkörper', 'sofa'), with default size, allowed size range and how they are placed.",
    right: "read",
    inputSchema: {
      type: "object",
      properties: { words: { type: "string" }, language },
      required: ["words"],
    },
    annotations: READ,
  },
  {
    name: "house_state",
    title: "State of the house",
    description:
      "What is open right now (windows, doors, gates), which lights are on, temperatures, devices that do not answer. Read only.",
    right: "read",
    inputSchema: { type: "object", properties: { home, language } },
    annotations: { ...READ, idempotentHint: false },
  },
  {
    name: "check_house",
    title: "Check the house",
    description:
      "The findings of DomusVox's checks, the same as in the Workbench: the floor plan (doors at wall corners, narrow hallways, smoke alarms, too few sockets, rooms without heating, lines across doors or windows or without a wall, ceiling or floor to hold them) and, if shared, the fuse box (RCD for sockets and bathrooms, cable for the breaker, selectivity …). Each with rule, level, place, numbers and a sentence. Accepted findings are marked.",
    right: "read",
    inputSchema: {
      type: "object",
      properties: {
        home,
        language,
        topics: {
          type: "array",
          items: { type: "string", enum: [...CHECK_TOPICS] },
          description: "What to check; all when left out",
        },
      },
    },
    annotations: READ,
  },
  {
    name: "list_rules",
    title: "Rules DomusVox checks",
    description:
      "What DomusVox checks and how, with the standards it follows (DIN VDE 0100, DIN 18015, ASR …). Read it before suggesting sockets, circuits or lines, so the suggestion keeps to them.",
    right: "read",
    inputSchema: { type: "object", properties: { language } },
    annotations: READ,
  },
  {
    name: "describe_fuse_box",
    title: "Describe the fuse box",
    description:
      "Boards with their breakers, RCDs and other parts (label as on the sticker, rated current, curve, RCD type and mA, what is in front), circuits with breaker, RCD, cable and what they feed, and the sockets, switches and lights no circuit feeds yet.",
    right: "read",
    inputSchema: { type: "object", properties: { home, language } },
    annotations: READ,
  },
  {
    name: "suggest_place",
    title: "Suggest placing an element",
    description:
      "Suggests putting an element from the catalogue into a room: under a window, or at a wall (by number or compass direction) on the left, in the middle or on the right, seen from inside. DomusVox works out the exact position. Nothing changes in the house until a person accepts the suggestion in DomusVox. Give 'replaces' to move or resize a piece instead.",
    right: "suggest",
    inputSchema: {
      type: "object",
      properties: {
        home,
        language,
        suggestion,
        element: { type: "string", description: "'package:key' from search_catalogue" },
        room: { type: "string" },
        width: { type: "number", description: "Metres" },
        depth: { type: "number", description: "Metres" },
        height: { type: "number", description: "Metres" },
        underWindow: { type: "string", description: "Window id from describe_room" },
        wall: {
          type: "string",
          description: "Wall number from describe_room, or a compass direction (N, NE, E …)",
        },
        along: { type: "string", enum: ["left", "middle", "right"] },
        fromLeft: { type: "number", description: "Metres from the wall's left end" },
        replaces: { type: "string", description: "Id of the piece to move or resize" },
      },
      required: ["element", "room"],
    },
    annotations: SUGGEST,
  },
  {
    name: "suggest_part",
    title: "Suggest a breaker or RCD",
    description:
      "Suggests putting a breaker (mcb), RCD, RCBO, arc fault detector (afdd) or fuse into the fuse box, or changing one ('replaces'), e.g. moving a breaker behind an RCD. DomusVox finds the free place on the board. Answers with the label it gets and the findings the suggestion brings in. Nothing changes until a person accepts it.",
    right: "suggest",
    inputSchema: {
      type: "object",
      properties: {
        home,
        language,
        suggestion,
        kind: { type: "string", enum: [...SUGGESTED_PARTS] },
        board: { type: "string", description: "Board id or name; only when there are several" },
        ratedAmperes: { type: "number" },
        characteristic: { type: "string", enum: ["B", "C", "D", "K", "Z"] },
        poles: { type: "number", enum: [1, 2, 3, 4] },
        residualMilliamperes: { type: "number", description: "RCDs: usually 30" },
        rcdType: { type: "string", enum: ["AC", "A", "F", "B"] },
        behind: { type: "string", description: "The part in front of it: label (F2), name or id" },
        label: { type: "string", description: "The label on the sticker, if the person said it" },
        name: { type: "string", description: "What it is for, e.g. 'Kitchen sockets'" },
        replaces: { type: "string", description: "Change this part (label, name or id)" },
      },
      required: ["kind"],
    },
    annotations: SUGGEST,
  },
  {
    name: "suggest_circuit",
    title: "Suggest a circuit",
    description:
      "Suggests a circuit or a change to one: which breaker protects it, its cable and what it feeds (socket, switch and light ids from describe_room, or a room's name for the whole room). Use 'addFeeds'/'removeFeeds' to move single sockets. Answers with notes (e.g. a socket that already hangs on another circuit) and the findings the suggestion brings in. Nothing changes until a person accepts it.",
    right: "suggest",
    inputSchema: {
      type: "object",
      properties: {
        home,
        language,
        suggestion,
        circuit: { type: "string", description: "Change this circuit (id or name)" },
        name: { type: "string", description: "Needed for a new circuit" },
        breaker: { type: "string", description: "Label (F3), name or id of the breaker" },
        cores: { type: "number" },
        crossSection: { type: "number", description: "mm², e.g. 1.5 or 2.5" },
        installation: { type: "string", enum: ["A1", "B2", "C", "E"] },
        use: {
          type: "string",
          enum: [
            "sockets",
            "lights",
            "cooker",
            "water_heater",
            "heat_pump",
            "wallbox",
            "pv_inverter",
            "battery",
            "other",
          ],
        },
        outdoor: { type: "boolean" },
        loadWatts: { type: "number" },
        feeds: { type: "array", items: { type: "string" }, description: "Replaces what it feeds" },
        addFeeds: { type: "array", items: { type: "string" } },
        removeFeeds: { type: "array", items: { type: "string" } },
      },
    },
    annotations: SUGGEST,
  },
  {
    name: "suggest_remove",
    title: "Suggest removing a piece",
    description:
      "Suggests taking a piece of furniture out. Nothing changes until a person accepts it in DomusVox.",
    right: "suggest",
    inputSchema: {
      type: "object",
      properties: {
        home,
        suggestion,
        item: { type: "string", description: "Furniture id from describe_room" },
      },
      required: ["item"],
    },
    annotations: SUGGEST,
  },
  {
    name: "list_suggestions",
    title: "Open suggestions",
    description: "Suggestions that wait for a person, with what each adds, changes or removes.",
    right: "suggest",
    inputSchema: { type: "object", properties: { home, language } },
    annotations: READ,
  },
  {
    name: "discard_suggestion",
    title: "Discard a suggestion",
    description: "Drops an open suggestion, e.g. when the person says it was wrong.",
    right: "suggest",
    inputSchema: {
      type: "object",
      properties: { home, suggestion: { type: "string" } },
      required: ["suggestion"],
    },
    annotations: { ...SUGGEST, destructiveHint: true },
  },
];

/** Tools that need the fuse box shared. */
const ELECTRICAL_TOOLS: ReadonlySet<string> = new Set([
  "describe_fuse_box",
  "suggest_part",
  "suggest_circuit",
]);

/** True if the person shared this part with the key, e.g. the fuse box. */
export function shares(key: AiKeyInfo, part: AiShared): boolean {
  return (key.share ?? []).includes(part);
}

/** The tools a key may see: what its right allows, without the hidden parts. */
export function toolsFor(key: AiKeyInfo): Tool[] {
  return TOOLS.filter(
    (t) =>
      aiAllows(key.right, t.right) &&
      !(t.name === "house_state" && key.hide.includes("state")) &&
      !(ELECTRICAL_TOOLS.has(t.name) && !shares(key, "electrical")),
  );
}

/** Fills {names} in a text; what is left unknown becomes "…". */
function fill(text: string, values: Readonly<Record<string, unknown>>): string {
  return text.replace(/\{(\w+)\}/gu, (_, name: string) => {
    const v = values[name];
    return typeof v === "string" || typeof v === "number" ? String(v) : "…";
  });
}

/** A finding with its sentence, as the Workbench says it. */
function withText(
  f: AssistantFinding,
  texts: Readonly<Record<string, string>>,
): AssistantFinding & { readonly text?: string } {
  const values = { floor: f.floor, room: f.rooms?.[0], rooms: f.rooms?.join(", "), ...f.values };
  const template =
    f.topic === "electrical"
      ? texts[`checks.${f.rule}.text`]
      : ((f.profile ? texts[`check.${f.rule}.${f.profile}`] : undefined) ??
        texts[`check.${f.rule}`]);
  const title = f.topic === "electrical" ? texts[`checks.${f.rule}.title`] : undefined;
  const sentence = template ? fill(template, values) : undefined;
  const text = [title, sentence].filter(Boolean).join(": ");
  return text ? { ...f, text } : f;
}

class ToolError extends Error {
  constructor(
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const NO_HOUSE = {
  en: {
    noHome: "No house saved yet; please create one in DomusVox.",
    noVersion: "This home has no saved house yet; please open it in DomusVox once.",
  },
  de: {
    noHome: "Noch kein Haus gespeichert, bitte in DomusVox anlegen.",
    noVersion: "Dieses Zuhause hat noch kein gespeichertes Haus, bitte einmal in DomusVox öffnen.",
  },
} as const;

/**
 * No house to read yet: no home on this server, or a home without a saved
 * version. The reading tools answer with an empty result and this note
 * instead of an error, so an AI tells the person what to do.
 */
class NoHouse extends ToolError {
  constructor(readonly reason: "noHome" | "noVersion") {
    super(NO_HOUSE.en[reason]);
  }
}

/** What a reading tool answers when there is no house yet. */
const EMPTY_WITHOUT_HOUSE: Readonly<Record<string, Record<string, unknown>>> = {
  house_overview: { floors: [] },
  describe_room: { rooms: [] },
  house_state: {
    openWindows: [],
    tiltedWindows: [],
    openDoors: [],
    openGates: [],
    lightsOn: [],
    notAnswering: [],
    temperatures: [],
  },
  check_house: { open: [], accepted: [] },
  list_suggestions: { suggestions: [] },
};

interface ToolAnswer {
  readonly result: Record<string, unknown>;
  /** One line for the log. */
  readonly summary?: string;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;
const lang = (v: unknown) => (v === "de" || v === "en" ? v : "en");

async function pickHome(deps: McpDeps, given: unknown): Promise<string> {
  const homes = await deps.directory.list();
  const wanted = str(given);
  if (wanted) {
    if (!homes.some((h) => h.id === wanted)) {
      throw new ToolError(`No home "${wanted}"`, {
        choices: homes.map((h) => `${h.id}: ${h.name}`),
      });
    }
    return wanted;
  }
  const only = homes[0];
  if (homes.length === 1 && only) return only.id;
  if (homes.length === 0) {
    throw new NoHouse("noHome");
  }
  throw new ToolError("Several homes; ask which one", {
    choices: homes.map((h) => `${h.id}: ${h.name}`),
  });
}

async function houseAt(store: LayerStore, versionId: string): Promise<House> {
  const layers = await store.layers(versionId);
  return ifcxToHouse(layers.map((l) => l.file));
}

async function mainHouse(store: LayerStore): Promise<{ house: House; head: string }> {
  const main = (await store.branches()).find((b) => b.name === MAIN_BRANCH);
  if (!main) throw new NoHouse("noVersion");
  return { house: await houseAt(store, main.head), head: main.head };
}

/** The house of an open suggestion, or a new suggestion branch from main. */
async function suggestionBase(
  store: LayerStore,
  given: unknown,
): Promise<{ branch: string; house: House; isNew: boolean }> {
  const branches = await store.branches();
  const name = str(given);
  if (name) {
    const branch = branches.find((b) => b.name === name && name.startsWith(SUGGESTION_PREFIX));
    if (!branch) throw new ToolError(`No open suggestion "${name}"`);
    return { branch: name, house: await houseAt(store, branch.head), isNew: false };
  }
  const { house } = await mainHouse(store);
  const numbers = branches
    .filter((b) => b.name.startsWith(SUGGESTION_PREFIX))
    .map((b) => Number(b.name.slice(SUGGESTION_PREFIX.length)))
    .filter(Number.isInteger);
  const next = `${SUGGESTION_PREFIX}${String(Math.max(0, ...numbers) + 1)}`;
  return { branch: next, house, isNew: true };
}

async function keepSuggestion(
  store: LayerStore,
  homeId: string,
  base: { branch: string; isNew: boolean },
  house: House,
  key: AiKeyInfo,
  message: string,
): Promise<void> {
  if (base.isNew) {
    const main = (await store.branches()).find((b) => b.name === MAIN_BRANCH);
    if (!main) throw new ToolError("This home has no saved version yet");
    await store.createBranch(base.branch, main.head);
  }
  const layers = houseToIfcx(house, { id: homeId });
  await store.commit(base.branch, {
    origin: `ai: ${key.name}`,
    message,
    layers: LAYER_ORDER.map((name) => ({ name, file: layers[name] })),
  });
}

/** The findings a suggested house brings in compared with main, in the Workbench's words. */
async function broughtIn(
  deps: McpDeps,
  key: AiKeyInfo,
  main: House,
  suggested: House,
  language: "de" | "en",
) {
  const topics: CheckTopic[] = shares(key, "electrical") ? ["plan", "electrical"] : ["plan"];
  const texts = (await deps.checkTexts?.(language)) ?? {};
  return newFindings(
    assistantChecks(main, { topics, language }),
    assistantChecks(suggested, { topics, language }),
  ).map((f) => withText(f, texts));
}

const ACCEPT_HINT =
  "Nothing has changed yet. The person looks at it and accepts it in DomusVox: Workbench → AI assistants.";

/**
 * Runs one tool for a key; throws ToolError with words for the AI. A reading
 * tool without a house answers empty, with a note for the person.
 */
export async function callTool(
  deps: McpDeps,
  key: AiKeyInfo,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolAnswer> {
  try {
    return await runTool(deps, key, name, args);
  } catch (error) {
    const empty = EMPTY_WITHOUT_HOUSE[name];
    if (!(error instanceof NoHouse) || !empty) throw error;
    const note = NO_HOUSE[lang(args.language)][error.reason];
    return { result: { ...empty, note }, summary: error.reason };
  }
}

async function runTool(
  deps: McpDeps,
  key: AiKeyInfo,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolAnswer> {
  const tool = toolsFor(key).find((t) => t.name === name);
  if (!tool) throw new ToolError(`No tool "${name}" for this key`);
  const language = lang(args.language);
  switch (name) {
    case "list_homes": {
      const homes = await deps.directory.list();
      return {
        result: {
          homes: homes.map((h) => ({ id: h.id, name: h.name })),
          ...(homes.length === 0 && { note: NO_HOUSE[language].noHome }),
        },
      };
    }
    case "house_overview": {
      const homeId = await pickHome(deps, args.home);
      const { house } = await mainHouse(deps.storeFor(homeId));
      return { result: { home: homeId, ...houseOverview(house, language) }, summary: homeId };
    }
    case "describe_room": {
      const homeId = await pickHome(deps, args.home);
      const { house } = await mainHouse(deps.storeFor(homeId));
      const rooms = findRooms(house, str(args.room) ?? "");
      const room = rooms.length === 1 ? rooms[0] : undefined;
      if (!room) {
        throw new ToolError(rooms.length ? "Several rooms fit; ask which one" : "No room fits", {
          choices: (rooms.length ? rooms : house.apartment.rooms).map(
            (r) => `${r.id}: ${localize(r.name, language)}`,
          ),
        });
      }
      const elements = await deps.elements();
      const described = describeRoom(house, room, elements, language, {
        devices: !key.hide.includes("devices"),
      });
      const electrical = electricalInRoom(
        house,
        room,
        (item) =>
          item.name ??
          elements.find((e) => `${e.packageId}:${e.key}` === item.element)?.names[language] ??
          item.category,
        { circuits: shares(key, "electrical"), language },
      );
      return {
        result: { ...described, ...(electrical.length > 0 && { electrical }) },
        summary: localize(room.name, language),
      };
    }
    case "search_catalogue": {
      const words = str(args.words) ?? "";
      const found = searchElements(await deps.elements(), words, language);
      return { result: { elements: found }, summary: words };
    }
    case "house_state": {
      const homeId = await pickHome(deps, args.home);
      const { house } = await mainHouse(deps.storeFor(homeId));
      if (!deps.states) throw new ToolError("No smart home system is connected to DomusVox");
      return { result: houseState(house, deps.states(), language) };
    }
    case "check_house": {
      const homeId = await pickHome(deps, args.home);
      const { house } = await mainHouse(deps.storeFor(homeId));
      const asked = Array.isArray(args.topics)
        ? args.topics.filter((t): t is CheckTopic =>
            (CHECK_TOPICS as readonly unknown[]).includes(t),
          )
        : [...CHECK_TOPICS];
      const topics = asked.filter((t) => t !== "electrical" || shares(key, "electrical"));
      const texts = (await deps.checkTexts?.(language)) ?? {};
      const findings = assistantChecks(house, { topics, language }).map((f) => withText(f, texts));
      const open = findings.filter((f) => !f.accepted);
      return {
        result: {
          home: homeId,
          checked: topics,
          ...(asked.includes("electrical") &&
            !topics.includes("electrical") && {
              notShared:
                "The person has not shared the fuse box with this AI; it can be shared in DomusVox under Workbench → AI assistants.",
            }),
          open,
          accepted: findings.filter((f) => f.accepted),
        },
        summary: `${String(open.length)} open`,
      };
    }
    case "list_rules": {
      const texts = (await deps.checkTexts?.(language)) ?? {};
      // The plan rules' own texts are "check.<code>", the codes written with dashes.
      const plan = Object.entries(texts)
        .map(([k, text]) => ({ rule: k.slice("check.".length), text, key: k }))
        .filter((e) => e.key.startsWith("check.") && e.rule.includes("-") && !e.rule.includes("."))
        .map(({ rule, text }) => ({ rule, text }));
      return {
        result: {
          note: "Simplified rules of thumb; a finding is a question for a qualified electrician or planner, never a design, measurement or inspection.",
          plan,
          electrical: ELECTRICAL_RULE_GROUPS.map((g) => ({
            group: texts[`checks.group.${g.id}`] ?? g.id,
            how: texts[`checks.group.${g.id}.how`],
            rules: g.rules.map((rule) => ({ rule, title: texts[`checks.${rule}.title`] ?? rule })),
          })),
        },
      };
    }
    case "describe_fuse_box": {
      const homeId = await pickHome(deps, args.home);
      const { house } = await mainHouse(deps.storeFor(homeId));
      return { result: { home: homeId, ...describeFuseBox(house, language) }, summary: homeId };
    }
    case "suggest_place": {
      const homeId = await pickHome(deps, args.home);
      const store = deps.storeFor(homeId);
      const base = await suggestionBase(store, args.suggestion);
      const along = args.along;
      const request: PlaceRequest = {
        element: str(args.element) ?? "",
        room: str(args.room) ?? "",
        ...(num(args.width) !== undefined && { width: num(args.width) }),
        ...(num(args.depth) !== undefined && { depth: num(args.depth) }),
        ...(num(args.height) !== undefined && { height: num(args.height) }),
        ...(str(args.underWindow) && { underWindow: str(args.underWindow) }),
        ...((str(args.wall) ?? num(args.wall)) !== undefined && {
          wall: str(args.wall) ?? num(args.wall),
        }),
        ...((along === "left" || along === "middle" || along === "right") && { along }),
        ...(num(args.fromLeft) !== undefined && { fromLeft: num(args.fromLeft) }),
        ...(str(args.replaces) && { replaces: str(args.replaces) }),
        idPrefix: base.branch,
      };
      const placed = placeElement(base.house, request, await deps.elements(), language);
      if (!placed.ok) {
        throw new ToolError(placed.problem, placed.choices ? { choices: placed.choices } : {});
      }
      const element = (await deps.elements()).find(
        (e) => `${e.packageId}:${e.key}` === request.element,
      );
      const what = element ? element.names[language] : request.element;
      const message = `${what} → ${placed.placed.room}`;
      await keepSuggestion(store, homeId, base, placed.house, key, message);
      const { house: main } = await mainHouse(store);
      return {
        result: {
          suggestion: base.branch,
          item: placed.item.id,
          placed: placed.placed,
          notes: placed.notes,
          newFindings: await broughtIn(deps, key, main, placed.house, language),
          next: ACCEPT_HINT,
        },
        summary: `${message} (${base.branch})`,
      };
    }
    case "suggest_remove": {
      const homeId = await pickHome(deps, args.home);
      const store = deps.storeFor(homeId);
      const base = await suggestionBase(store, args.suggestion);
      const item = str(args.item) ?? "";
      const without = removeItem(base.house, item);
      if (!without) throw new ToolError(`No piece "${item}" in this home`);
      await keepSuggestion(store, homeId, base, without, key, `remove ${item}`);
      return {
        result: { suggestion: base.branch, removed: item, next: ACCEPT_HINT },
        summary: `remove ${item} (${base.branch})`,
      };
    }
    case "suggest_part": {
      const homeId = await pickHome(deps, args.home);
      const store = deps.storeFor(homeId);
      const base = await suggestionBase(store, args.suggestion);
      const answer = suggestPart(base.house, {
        kind: (str(args.kind) ?? "") as never,
        board: str(args.board),
        ratedAmperes: num(args.ratedAmperes),
        characteristic: str(args.characteristic),
        poles: num(args.poles),
        residualMilliamperes: num(args.residualMilliamperes),
        rcdType: str(args.rcdType),
        behind: str(args.behind),
        label: str(args.label),
        name: str(args.name),
        replaces: str(args.replaces),
        language,
      });
      if (!answer.ok) {
        throw new ToolError(answer.problem, answer.choices ? { choices: answer.choices } : {});
      }
      const message = `${str(args.kind) ?? ""} ${answer.made.label}`.trim();
      await keepSuggestion(store, homeId, base, answer.house, key, message);
      const { house: main } = await mainHouse(store);
      return {
        result: {
          suggestion: base.branch,
          part: answer.made,
          notes: answer.notes,
          newFindings: await broughtIn(deps, key, main, answer.house, language),
          next: ACCEPT_HINT,
        },
        summary: `${message} (${base.branch})`,
      };
    }
    case "suggest_circuit": {
      const homeId = await pickHome(deps, args.home);
      const store = deps.storeFor(homeId);
      const base = await suggestionBase(store, args.suggestion);
      const list = (v: unknown) =>
        Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined;
      const answer = suggestCircuit(base.house, {
        circuit: str(args.circuit),
        name: str(args.name),
        breaker: str(args.breaker),
        cores: num(args.cores),
        crossSection: num(args.crossSection),
        installation: str(args.installation),
        use: str(args.use),
        outdoor: typeof args.outdoor === "boolean" ? args.outdoor : undefined,
        loadWatts: num(args.loadWatts),
        feeds: list(args.feeds),
        addFeeds: list(args.addFeeds),
        removeFeeds: list(args.removeFeeds),
        language,
      });
      if (!answer.ok) {
        throw new ToolError(answer.problem, answer.choices ? { choices: answer.choices } : {});
      }
      const message = `circuit ${answer.made.name}`;
      await keepSuggestion(store, homeId, base, answer.house, key, message);
      const { house: main } = await mainHouse(store);
      return {
        result: {
          suggestion: base.branch,
          circuit: answer.made,
          notes: answer.notes,
          newFindings: await broughtIn(deps, key, main, answer.house, language),
          next: ACCEPT_HINT,
        },
        summary: `${message} (${base.branch})`,
      };
    }
    case "list_suggestions": {
      const homeId = await pickHome(deps, args.home);
      const store = deps.storeFor(homeId);
      const open = (await store.branches()).filter((b) => b.name.startsWith(SUGGESTION_PREFIX));
      const suggestions = await Promise.all(
        open.map(async (b) => {
          const head = await store.version(b.head);
          const changes = suggestionChanges(
            await houseAt(store, b.from ?? b.head),
            await houseAt(store, b.head),
          );
          return {
            suggestion: b.name,
            at: head?.at,
            by: head?.origin,
            added: changes.added.map((f) => f.id),
            changed: changes.changed.map((f) => f.id),
            removed: changes.removed,
            ...(changes.electrical && {
              fuseBox: {
                parts: changes.electrical.modules.put.map((m) => m.id),
                circuits: changes.electrical.circuits.put.map((c) => c.id),
                removed: [
                  ...changes.electrical.modules.removed,
                  ...changes.electrical.circuits.removed,
                ],
              },
            }),
          };
        }),
      );
      return { result: { suggestions } };
    }
    case "discard_suggestion": {
      const homeId = await pickHome(deps, args.home);
      const store = deps.storeFor(homeId);
      const name = str(args.suggestion) ?? "";
      const exists = (await store.branches()).some(
        (b) => b.name === name && name.startsWith(SUGGESTION_PREFIX),
      );
      if (!exists) throw new ToolError(`No open suggestion "${name}"`);
      await store.deleteBranch(name);
      return { result: { discarded: name }, summary: name };
    }
  }
  throw new ToolError(`No tool "${name}"`);
}

type JsonRpcId = string | number | null;
const rpcResult = (id: JsonRpcId, result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id: JsonRpcId, code: number, message: string) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});

/** The bearer key of a request, if any. */
function bearer(req: IncomingMessage): string | undefined {
  const auth = req.headers.authorization;
  return auth?.startsWith("Bearer ") ? auth.slice("Bearer ".length).trim() : undefined;
}

/** A browser page from another site may not talk to the server (DNS rebinding). */
function foreignPage(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    return new URL(origin).host !== req.headers.host;
  } catch {
    return true;
  }
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw new Error("too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

/** Answers POST /mcp. Returns false for every other path. */
export async function handleMcpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  deps: McpDeps,
  headers: Readonly<Record<string, string>> = {},
): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0];
  if (path !== MCP_PATH) return false;
  if (foreignPage(req)) {
    sendJson(res, 403, { error: "Not from another site." }, headers);
    return true;
  }
  const given = bearer(req);
  const aiKey = deps.keys.authenticate(given);
  const signedIn = aiKey ? undefined : deps.oauth?.authenticate(given);
  const key = aiKey ?? signedIn?.key;
  if (!key) {
    // The pointer lets an app such as Claude find where a person signs in (RFC 9728).
    const challenge = [
      'Bearer realm="DomusVox"',
      ...(given ? ['error="invalid_token"'] : []),
      ...(deps.oauth
        ? [
            `resource_metadata="${resourceMetadataUrl(req)}"`,
            `scope="${SCOPES.read} ${SCOPES.suggest}"`,
          ]
        : []),
    ].join(", ");
    res.writeHead(401, {
      ...headers,
      "Content-Type": "application/json; charset=utf-8",
      "WWW-Authenticate": challenge,
    });
    res.end(
      JSON.stringify({
        error:
          "This AI has no valid key. Connect it with your DomusVox account, or create a key in DomusVox: Workbench → AI assistants.",
      }),
    );
    return true;
  }
  // A person's app sees only that person's home.
  const reach: McpDeps =
    signedIn?.home === undefined
      ? deps
      : { ...deps, directory: fencedDirectory(deps.directory, signedIn.home) };
  if (req.method !== "POST") {
    // No stream from the server: every answer comes with its request.
    res.writeHead(405, { ...headers, Allow: "POST" }).end();
    return true;
  }
  let message: unknown;
  try {
    message = await readBody(req);
  } catch {
    sendJson(res, 400, rpcError(null, -32700, "Not JSON, or too large"), headers);
    return true;
  }
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    sendJson(res, 400, rpcError(null, -32600, "One JSON-RPC message per request"), headers);
    return true;
  }
  const m = message as { id?: unknown; method?: unknown; params?: unknown };
  const id: JsonRpcId = typeof m.id === "string" || typeof m.id === "number" ? m.id : null;
  // Notifications and answers to us need no answer.
  if (m.id === undefined || typeof m.method !== "string") {
    res.writeHead(202, headers).end();
    return true;
  }
  const params = (typeof m.params === "object" && m.params !== null ? m.params : {}) as Record<
    string,
    unknown
  >;
  const reply = (body: unknown) => {
    sendJson(res, 200, body, headers);
    return true;
  };
  switch (m.method) {
    case "initialize": {
      const asked = params.protocolVersion;
      const protocolVersion = (MCP_VERSIONS as readonly unknown[]).includes(asked)
        ? (asked as string)
        : MCP_VERSIONS[0];
      return reply(
        rpcResult(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "domusvox", title: "DomusVox", version: deps.version },
          instructions: INSTRUCTIONS,
        }),
      );
    }
    case "ping":
      return reply(rpcResult(id, {}));
    case "tools/list":
      return reply(
        rpcResult(id, {
          tools: toolsFor(key).map((t) => ({
            name: t.name,
            title: t.title,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: t.annotations,
          })),
        }),
      );
    case "tools/call": {
      const name = typeof params.name === "string" ? params.name : "";
      const args = (
        typeof params.arguments === "object" && params.arguments !== null ? params.arguments : {}
      ) as Record<string, unknown>;
      try {
        const answer = await callTool(reach, key, name, args);
        deps.keys.record({ key: key.name, tool: name, ok: true, summary: answer.summary });
        return reply(
          rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(answer.result) }],
            structuredContent: answer.result,
          }),
        );
      } catch (error) {
        if (!(error instanceof ToolError)) throw error;
        deps.keys.record({ key: key.name, tool: name, ok: false, summary: error.message });
        const body = { problem: error.message, ...error.details };
        return reply(
          rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(body) }],
            structuredContent: body,
            isError: true,
          }),
        );
      }
    }
    default:
      return reply(rpcError(id, -32601, `Unknown method ${m.method}`));
  }
}
