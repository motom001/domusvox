/**
 * The fuse box and its circuits (#440, builds on #202).
 *
 * A distribution board is drawn as it hangs on the wall: rows of DIN rail,
 * each a number of module widths ("Teilungseinheiten", 18 mm each). Modules
 * (residual current devices, circuit breakers, meters, relays …) sit in a row
 * at a slot and take one or more widths. A circuit names the breaker that
 * protects it, the cable that runs from the box and the parts it feeds:
 * sockets, lights and switches placed in the plan, whole rooms, devices from
 * a smart home system. A switch says which lights it switches.
 *
 * Words follow IFC (IfcElectricDistributionBoard, IfcProtectiveDevice,
 * IfcSwitchingDevice, IfcDistributionCircuit); the links follow Brick and
 * ASHRAE 223P ("feeds": board → module → circuit → part; "controls":
 * switch → light). Nothing is guessed: what nobody entered stays empty.
 */
import type { House, LocalizedName } from "./model.ts";

/** What sits on the rail. */
export const MODULE_KINDS = [
  "main_switch",
  "rcd",
  "mcb",
  "rcbo",
  "afdd",
  "surge",
  "fuse",
  "impulse_relay",
  "staircase_timer",
  "contactor",
  "transformer",
  "meter",
  "actuator",
  "other",
  "terminals",
  "busbar",
  "blank",
  // Added with #671, after the kinds of common panel maps.
  "voltage_monitor",
  "time_switch",
  "dimmer",
  "din_socket",
  "power_supply",
  "transfer_switch",
  "ups",
  "bus_power_supply",
  "bus_gateway",
  "input_module",
  // The main line tap terminal (Hauptleitungsabzweigklemme, HLAK): spreads the
  // main line over the RCDs and breakers, one block per pole.
  "distribution_block",
] as const;
export type ModuleKind = (typeof MODULE_KINDS)[number];

/**
 * How the labels on the sticker are counted: one after the other (F1, F2 …),
 * per row (1.1, 1.2 …), per residual current device (#455: the RCD is F1, the
 * breakers behind it F1.1, F1.2 … counted from the RCD outwards) or not at all.
 */
export const LABEL_SCHEMES = ["continuous", "row", "rcd", "free"] as const;
export type LabelScheme = (typeof LABEL_SCHEMES)[number];

export const CHARACTERISTICS = ["B", "C", "D", "K", "Z"] as const;
export type Characteristic = (typeof CHARACTERISTICS)[number];

export const RCD_TYPES = ["AC", "A", "F", "B"] as const;
export type RcdType = (typeof RCD_TYPES)[number];

/**
 * How a cable is laid, after the reference installation methods of
 * DIN VDE 0298-4 / IEC 60364-5-52: A1 in a thermally insulated wall, B2 in a
 * conduit or duct on the wall, C straight on or in the wall (the usual case
 * in a house), E free in air on a tray.
 */
export const INSTALLATIONS = ["A1", "B2", "C", "E"] as const;
export type Installation = (typeof INSTALLATIONS)[number];

/** What a circuit supplies, for the checks (fixed appliances need no RCD for laypeople, a wallbox one of its own). */
export const CIRCUIT_USES = [
  "sockets",
  "lights",
  "cooker",
  "water_heater",
  "heat_pump",
  "wallbox",
  "pv_inverter",
  "battery",
  "other",
] as const;
export type CircuitUse = (typeof CIRCUIT_USES)[number];

/** The phase a single-phase part hangs on, or all three. */
export const PHASES = ["L1", "L2", "L3", "L123", "L1L2", "L2L3", "L1L3"] as const;
export type Phase = (typeof PHASES)[number];

/** Bus systems of smart home parts on the rail. */
export const BUS_SYSTEMS = ["knx", "dali", "modbus", "zigbee", "zwave", "matter", "other"] as const;
export type BusSystem = (typeof BUS_SYSTEMS)[number];

/** What one channel of a bus part does. */
export const CHANNEL_FUNCTIONS = ["switch", "dim", "blind", "heating", "climate", "input"] as const;
export type ChannelFunction = (typeof CHANNEL_FUNCTIONS)[number];

/** Kinds that talk on a bus and so may have a bus address and channels. */
export const BUS_KINDS: ReadonlySet<string> = new Set([
  "actuator",
  "bus_power_supply",
  "bus_gateway",
  "input_module",
]);

/** One channel of a bus part, e.g. output A of a switch actuator. */
export interface BusChannel {
  readonly function: ChannelFunction;
  /** E.g. "A", "1", "K3". */
  readonly name?: string;
  /** KNX group address or the like, e.g. "1/2/3". */
  readonly groupAddress?: string;
  /** What it switches or reads: ids of furniture (lights, sockets, switches) or devices. */
  readonly feeds?: readonly string[];
}

/** A dated note on a part, e.g. "2026-03-01: tripped twice in the storm". */
export interface PartNote {
  /** ISO 8601 date, e.g. "2026-03-01". */
  readonly date: string;
  readonly text: string;
}

/**
 * What one terminal of a terminal strip carries, by its colour: grey for a
 * phase (L1, L2, L3, or L when unknown), blue for neutral, green-yellow for
 * protective earth.
 */
export const TERMINAL_CONDUCTORS = ["L1", "L2", "L3", "L", "N", "PE"] as const;
export type TerminalConductor = (typeof TERMINAL_CONDUCTORS)[number];

/** Usual cross-sections in mm² for cables in a house. */
export const CROSS_SECTIONS = [0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35] as const;

/** A row of DIN rail and how many module widths fit on it. */
export interface BoardRow {
  readonly modules: number;
  /**
   * The field (column of rails) it is in, from 0 at the left (#455). Larger
   * cabinets have two or three fields side by side; missing means 0.
   */
  readonly field?: number;
  /**
   * A three-phase comb busbar (Phasenschiene) along the row and the phase of
   * its first pin at the left: the breakers on it take L1, L2, L3 in turn.
   */
  readonly phaseBusbar?: "L1" | "L2" | "L3";
}

export interface DistributionBoard {
  readonly id: string;
  /** E.g. "Hallway board", "Meter cabinet". */
  readonly name: LocalizedName;
  /** The room it hangs in, if known. */
  readonly roomId?: string;
  /** The fuse box placed in the plan (furniture, e.g. building_services:fuse_box). */
  readonly attachedTo?: string;
  readonly rows: readonly BoardRow[];
  readonly labels: {
    readonly scheme: LabelScheme;
    /** Before the number in the continuous scheme; "F" when missing. */
    readonly prefix?: string;
  };
  /** The module in another board that feeds this one, e.g. the breaker in the meter cabinet. */
  readonly fedBy?: string;
  /**
   * The house connection in front of this board (only for the first board,
   * fed by no module): the main fuse in ampere and the phases, e.g. 3 × 35 A.
   */
  readonly supply?: { readonly mainFuse: number; readonly phases: 1 | 3 };
}

export interface BoardModule {
  readonly id: string;
  readonly boardId: string;
  /** Row from the top, from 0. */
  readonly row: number;
  /** First module width from the left, from 0. */
  readonly slot: number;
  /** Module widths (TE) it takes. */
  readonly width: number;
  readonly kind: ModuleKind;
  /** The label on the sticker, when it is not the counted one (or the scheme is free). */
  readonly label?: string;
  /** What it is for, e.g. "Kitchen sockets". */
  readonly name?: LocalizedName;
  /** Rated current in ampere. */
  readonly ratedCurrent?: number;
  /** Tripping curve of a breaker. */
  readonly characteristic?: Characteristic;
  readonly poles?: 1 | 2 | 3 | 4;
  /** Residual current devices: rated residual current in milliampere, e.g. 30. */
  readonly residualCurrent?: number;
  readonly rcdType?: RcdType;
  /** Residual current devices: selective (type S), so one behind it trips first. */
  readonly selective?: boolean;
  /** Distribution blocks: the largest cross-section in mm² its incoming clamp takes, e.g. 25. */
  readonly crossSection?: number;
  /** Distribution blocks: outgoing clamps per pole, e.g. 4. */
  readonly outlets?: number;
  /** Terminal strips: its terminals from left to right, e.g. L1 L2 L3 N PE for a three-phase outlet. */
  readonly clamps?: readonly TerminalConductor[];
  /** The module upstream in the same or another board, e.g. the RCD in front of a breaker. */
  readonly fedBy?: string;
  /** The phase it hangs on, in a three-phase house. */
  readonly phase?: Phase;
  /** As printed on it, e.g. "ABB", "S201-B16". */
  readonly manufacturer?: string;
  readonly model?: string;
  /** Where it sits when not in this box, e.g. "Meter cabinet in the cellar". */
  readonly location?: string;
  /** Words to find it by, e.g. "outside", "PV". */
  readonly tags?: readonly string[];
  readonly notes?: readonly PartNote[];
  /** Meters: the meter number. */
  readonly serial?: string;
  /** Bus parts: the bus, the part's own address and its channels. */
  readonly bus?: {
    readonly system: BusSystem;
    /** E.g. the KNX physical address "1.1.12". */
    readonly address?: string;
    readonly channels?: readonly BusChannel[];
  };
}

/** A cable as written on it: cores × cross-section, e.g. NYM-J 3 × 1.5 mm². */
export interface Cable {
  readonly cores: number;
  /** mm² */
  readonly crossSection: number;
  /** E.g. "NYM-J", "NYY-J", "H07V-K". */
  readonly type?: string;
  /** Metres, if known. */
  readonly length?: number;
  /** How it is laid; the checks assume C (in or on the wall) when missing. */
  readonly installation?: Installation;
}

export interface Circuit {
  readonly id: string;
  readonly name: LocalizedName;
  /** The breaker (or fuse) that protects it. */
  readonly protectedBy?: string;
  readonly cable?: Cable;
  /** The load at its end in watts, e.g. 11000 for a wallbox; for the rough cable check (#496). */
  readonly load?: number;
  /** What it supplies, if known. */
  readonly use?: CircuitUse;
  /** It leads outside (garden, terrace, carport): sockets there need an RCD of 30 mA. */
  readonly outdoor?: boolean;
  /** A wallbox: it detects DC fault currents of 6 mA itself, so an RCD type A is enough in front. */
  readonly dcDetection6mA?: boolean;
  /** A wallbox the grid operator has been told about, or has agreed to (NAV § 19). */
  readonly gridNotified?: boolean;
  /**
   * A wallbox under a load management with the other wallboxes: together they
   * draw no more than the largest of them alone.
   */
  readonly loadManaged?: boolean;
  /** What it feeds: ids of rooms, furniture (sockets, lights, switches, appliances) or devices. */
  readonly feeds: readonly string[];
  /**
   * Where its wire from the breaker lands inside the box: a terminal strip and
   * its terminals, counted from 1, e.g. X5 terminals 1 to 3 ("X5:1-3").
   */
  readonly terminals?: TerminalRange;
}

/** Terminals on a strip, from `from` to `to` (or just `from`), counted from 1 on the left. */
export interface TerminalRange {
  /** The terminal strip (a module of kind "terminals"). */
  readonly strip: string;
  readonly from: number;
  readonly to?: number;
}

/** "1-3" or "4" as a range of terminals; undefined when it is not one. */
export function parseTerminalRange(text: string): { from: number; to?: number } | undefined {
  const parts = text.split(/[-–]/).map((p) => p.trim());
  if (parts.length > 2 || !parts.every((p) => /^\d{1,2}$/.test(p))) return undefined;
  const from = Number(parts[0]);
  const to = parts.length === 2 ? Number(parts[1]) : undefined;
  if (from < 1 || (to !== undefined && to < from)) return undefined;
  return to === undefined || to === from ? { from } : { from, to };
}

/** "1-3" or "4". */
export function terminalRangeText(range: { readonly from: number; readonly to?: number }): string {
  return range.to === undefined ? String(range.from) : `${String(range.from)}-${String(range.to)}`;
}

/** A switch and the lights it switches. */
export interface SwitchLink {
  /** The switch: a piece of furniture (electrical:light_switch) or a device. */
  readonly switchId: string;
  readonly lights: readonly string[];
  /** The cable from the switch to its lights, e.g. 3 × 1.5 mm². */
  readonly cable?: Cable;
}

/** Where power comes from besides the grid, and the grid itself (#658). */
export const SOURCE_KINDS = ["grid", "solar", "battery"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/**
 * The grid connection, a solar system or a home battery (#658). Each may name
 * the smart home device that measures its power; the single-line diagram then
 * shows which way the power flows right now. The signs DomusVox uses are those
 * of a household meter: grid positive when drawn from the grid, negative when
 * fed in; solar positive when it produces; battery positive when it
 * discharges into the house, negative when it charges. A device that counts
 * the other way round is marked `reversed`.
 */
export interface PowerSource {
  readonly id: string;
  readonly kind: SourceKind;
  /** E.g. "South roof", "Battery in the cellar". */
  readonly name?: LocalizedName;
  /**
   * The module it is connected through: for the grid the first part of the
   * board (meter or main switch), for solar and battery the breaker they
   * hang on.
   */
  readonly connectedTo?: string;
  /** Solar: peak power in watts peak (Wp). Missing: the solar modules placed in the plan add up. */
  readonly peakPower?: number;
  /** Battery: usable capacity in watt-hours. */
  readonly capacity?: number;
  /** Battery and inverter: the most power in watts it charges or discharges with. */
  readonly maxPower?: number;
  /** The smart home device (kind "power") that measures it. */
  readonly measuredBy?: string;
  /** Battery: the device (kind "power", its `percent`) that says how full it is, if not measuredBy. */
  readonly chargeBy?: string;
  /** The device counts the other way round than said above. */
  readonly reversed?: boolean;
}

export interface Electrical {
  readonly boards: readonly DistributionBoard[];
  readonly modules: readonly BoardModule[];
  readonly circuits: readonly Circuit[];
  readonly controls?: readonly SwitchLink[];
  /** The grid connection, solar systems and batteries (#658). */
  readonly sources?: readonly PowerSource[];
}

/** IFC class and predefined type per module kind (IFC 4.3). */
export const MODULE_IFC: Record<ModuleKind, { readonly code: string; readonly type?: string }> = {
  main_switch: { code: "IfcSwitchingDevice", type: "SWITCHDISCONNECTOR" },
  rcd: { code: "IfcProtectiveDevice", type: "RESIDUALCURRENTSWITCH" },
  mcb: { code: "IfcProtectiveDevice", type: "CIRCUITBREAKER" },
  rcbo: { code: "IfcProtectiveDevice", type: "RESIDUALCURRENTCIRCUITBREAKER" },
  afdd: { code: "IfcProtectiveDevice", type: "ANTI_ARCING_DEVICE" },
  surge: { code: "IfcProtectiveDevice", type: "VARISTOR" },
  fuse: { code: "IfcProtectiveDevice", type: "FUSEDISCONNECTOR" },
  impulse_relay: { code: "IfcSwitchingDevice", type: "USERDEFINED" },
  staircase_timer: { code: "IfcSwitchingDevice", type: "USERDEFINED" },
  contactor: { code: "IfcSwitchingDevice", type: "CONTACTOR" },
  transformer: { code: "IfcTransformer", type: "VOLTAGE" },
  meter: { code: "IfcFlowMeter", type: "ENERGYMETER" },
  actuator: { code: "IfcActuator", type: "ELECTRICACTUATOR" },
  other: { code: "IfcDistributionControlElement" },
  terminals: { code: "IfcDiscreteAccessory", type: "USERDEFINED" },
  busbar: { code: "IfcDiscreteAccessory", type: "USERDEFINED" },
  blank: { code: "IfcDiscreteAccessory" },
  voltage_monitor: { code: "IfcProtectiveDevice", type: "USERDEFINED" },
  time_switch: { code: "IfcElectricTimeControl", type: "TIMECLOCK" },
  dimmer: { code: "IfcSwitchingDevice", type: "DIMMERSWITCH" },
  din_socket: { code: "IfcOutlet", type: "POWEROUTLET" },
  power_supply: { code: "IfcTransformer", type: "USERDEFINED" },
  transfer_switch: { code: "IfcSwitchingDevice", type: "SELECTORSWITCH" },
  ups: { code: "IfcElectricFlowStorageDevice", type: "UPS" },
  bus_power_supply: { code: "IfcTransformer", type: "USERDEFINED" },
  bus_gateway: { code: "IfcCommunicationsAppliance", type: "GATEWAY" },
  input_module: { code: "IfcController", type: "USERDEFINED" },
  distribution_block: { code: "IfcDiscreteAccessory", type: "USERDEFINED" },
};

/** Kinds that protect a circuit, so a circuit may name them. */
export const PROTECTIVE_KINDS: ReadonlySet<ModuleKind> = new Set([
  "mcb",
  "rcbo",
  "fuse",
  "afdd",
  "main_switch",
]);
/** Kinds that have a rated residual current. */
export const RESIDUAL_KINDS: ReadonlySet<ModuleKind> = new Set(["rcd", "rcbo"]);
/** Kinds that have a tripping curve. */
export const CURVE_KINDS: ReadonlySet<ModuleKind> = new Set(["mcb", "rcbo", "afdd"]);
/** Kinds that get no F number on the sticker (terminal blocks are counted X1, X2 …). */
const UNCOUNTED: ReadonlySet<ModuleKind> = new Set(["blank", "terminals", "busbar"]);

/** Kinds that get no number on the sticker at all, though they are drawn in the single-line diagram. */
const UNLABELLED: ReadonlySet<ModuleKind> = new Set([...UNCOUNTED, "distribution_block"]);
/** The usual number of poles of a kind, when nobody entered one. */
function usualPoles(kind: ModuleKind): number {
  if (kind === "rcd" || kind === "main_switch") return 4;
  if (kind === "distribution_block") return 3;
  return 1;
}

/** The usual width of a module in module widths, from its kind and poles. */
export function usualWidth(kind: ModuleKind, poles?: number): number {
  const p = poles ?? usualPoles(kind);
  switch (kind) {
    case "rcd":
      return p <= 2 ? 2 : 4;
    case "main_switch":
      return Math.max(1, p);
    case "mcb":
    case "fuse":
      return Math.max(1, p);
    case "rcbo":
      return p <= 2 ? 2 : 4;
    case "afdd":
      return 2;
    case "surge":
      return 4;
    case "meter":
      return 4;
    case "transformer":
      return 2;
    case "terminals":
      return 6;
    case "busbar":
      return 4;
    case "distribution_block":
      // About one place (18 mm) per pole, as the common 25 mm² blocks.
      return Math.max(2, p);
    case "voltage_monitor":
      return p >= 3 ? 4 : 2;
    case "time_switch":
    case "dimmer":
    case "bus_gateway":
    case "input_module":
      return 2;
    case "din_socket":
      return 3;
    case "power_supply":
    case "transfer_switch":
    case "ups":
    case "bus_power_supply":
      return 4;
    default:
      return 1;
  }
}

export const DEFAULT_ROW_MODULES = 12;
export const MAX_ROW_MODULES = 24;
export const MAX_ROWS = 24;
/** Fields (columns of rails) side by side in one cabinet. */
export const MAX_FIELDS = 4;

export function electricalOf(house: House): Electrical {
  return house.electrical ?? { boards: [], modules: [], circuits: [] };
}

const withElectrical = (house: House, electrical: Electrical): House => ({ ...house, electrical });

/** The field a row is in (#455), 0 when the board has only one. */
export function fieldOf(board: DistributionBoard, row: number): number {
  return board.rows[row]?.field ?? 0;
}

/** The modules of a board in reading order: field by field, then row by row, left to right. */
export function modulesOn(house: House, boardId: string): BoardModule[] {
  const board = electricalOf(house).boards.find((b) => b.id === boardId);
  const field = (m: BoardModule) => (board ? fieldOf(board, m.row) : 0);
  return electricalOf(house)
    .modules.filter((m) => m.boardId === boardId)
    .sort((a, b) => field(a) - field(b) || a.row - b.row || a.slot - b.slot);
}

/**
 * The breakers behind a residual current device in the order of its sticker
 * (#455): from the RCD outwards along its own row first, then the other rows,
 * nearest first. Only modules on the same board that name it as `fedBy`.
 */
export function rcdGroup(house: House, rcd: BoardModule): BoardModule[] {
  const centre = (m: BoardModule) => m.slot + m.width / 2;
  return modulesOn(house, rcd.boardId)
    .filter((m) => m.fedBy === rcd.id && !UNCOUNTED.has(m.kind))
    .sort(
      (a, b) =>
        Math.abs(a.row - rcd.row) - Math.abs(b.row - rcd.row) ||
        a.row - b.row ||
        Math.abs(centre(a) - centre(rcd)) - Math.abs(centre(b) - centre(rcd)),
    );
}

/** The label on the sticker: the module's own, else counted after the board's scheme. */
export function moduleLabel(house: House, module: BoardModule): string {
  if (module.label) return module.label;
  const board = electricalOf(house).boards.find((b) => b.id === module.boardId);
  if (!board) return "";
  const all = modulesOn(house, board.id);
  if (module.kind === "terminals") {
    // Terminal blocks are counted on their own, as on the yellow tags: X1, X2 …
    const n = all.filter((m) => m.kind === "terminals").findIndex((m) => m.id === module.id) + 1;
    return board.labels.scheme === "free" ? "" : `X${String(n)}`;
  }
  if (UNLABELLED.has(module.kind)) return "";
  const counted = all.filter((m) => !UNLABELLED.has(m.kind));
  const prefix = board.labels.prefix ?? "F";
  if (board.labels.scheme === "continuous") {
    const n = counted.findIndex((m) => m.id === module.id) + 1;
    return `${prefix}${String(n)}`;
  }
  if (board.labels.scheme === "row") {
    const n = counted.filter((m) => m.row === module.row).findIndex((m) => m.id === module.id) + 1;
    return `${String(module.row + 1)}.${String(n)}`;
  }
  if (board.labels.scheme === "rcd") {
    // The RCDs and everything not behind one count F1, F2 …; behind an RCD F1.1, F1.2 …
    const rcds = new Map(counted.filter((m) => m.kind === "rcd").map((m) => [m.id, m]));
    const behind = (m: BoardModule) => m.fedBy !== undefined && rcds.has(m.fedBy);
    const top = counted.filter((m) => !behind(m));
    const rcd = module.fedBy === undefined ? undefined : rcds.get(module.fedBy);
    if (rcd) {
      const group = `${prefix}${String(top.findIndex((m) => m.id === rcd.id) + 1)}`;
      const n = rcdGroup(house, rcd).findIndex((m) => m.id === module.id) + 1;
      return `${group}.${String(n)}`;
    }
    return `${prefix}${String(top.findIndex((m) => m.id === module.id) + 1)}`;
  }
  return "";
}

/**
 * Whether a module of `width` fits at row/slot: inside the row and over no
 * other module (`ignore` is the one being moved).
 */
export function fits(
  house: House,
  boardId: string,
  place: { readonly row: number; readonly slot: number; readonly width: number },
  ignore?: string,
): boolean {
  const board = electricalOf(house).boards.find((b) => b.id === boardId);
  const row = board?.rows[place.row];
  if (!row || place.slot < 0 || place.width < 1) return false;
  if (place.slot + place.width > row.modules) return false;
  return modulesOn(house, boardId).every(
    (m) =>
      m.id === ignore ||
      m.row !== place.row ||
      m.slot + m.width <= place.slot ||
      place.slot + place.width <= m.slot,
  );
}

/** The first free place for a module of `width`, row by row; undefined if the board is full. */
export function firstFreeSlot(
  house: House,
  boardId: string,
  width: number,
): { row: number; slot: number } | undefined {
  const board = electricalOf(house).boards.find((b) => b.id === boardId);
  if (!board) return undefined;
  for (let row = 0; row < board.rows.length; row++) {
    for (let slot = 0; slot + width <= (board.rows[row]?.modules ?? 0); slot++) {
      if (fits(house, boardId, { row, slot, width })) return { row, slot };
    }
  }
  return undefined;
}

/** A new id with a prefix, unused in the house's electrical part. */
export function newElectricalId(
  house: House,
  prefix: "board" | "module" | "circuit" | "source",
  random: () => number = Math.random,
): string {
  const e = electricalOf(house);
  const used = new Set<string>([
    ...e.boards.map((b) => b.id),
    ...e.modules.map((m) => m.id),
    ...e.circuits.map((c) => c.id),
    ...(e.sources ?? []).map((p) => p.id),
  ]);
  for (;;) {
    const id = `${prefix}-${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0")}`;
    if (!used.has(id)) return id;
  }
}

const replace = <T extends { readonly id: string }>(items: readonly T[], item: T): T[] => {
  const at = items.findIndex((i) => i.id === item.id);
  return at < 0 ? [...items, item] : items.map((i, n) => (n === at ? item : i));
};

/** Adds a board or replaces the one with the same id; modules that no longer fit are taken off. */
export function putBoard(
  house: House,
  board: DistributionBoard,
  /**
   * Where each earlier row went (#455), when rows were added, removed or moved
   * to another field: earlier index → new index, undefined when it is gone.
   */
  rowMap?: readonly (number | undefined)[],
): House {
  const e = electricalOf(house);
  // Rows that are gone take their modules along (and the links to them).
  const gone = rowMap
    ? e.modules.filter((m) => m.boardId === board.id && rowMap[m.row] === undefined)
    : [];
  const start = gone.reduce((h, m) => removeModule(h, m.id), house);
  const e2 = electricalOf(start);
  const moved = rowMap
    ? e2.modules.map((m) => (m.boardId === board.id ? { ...m, row: rowMap[m.row] ?? m.row } : m))
    : e2.modules;
  const next = withElectrical(start, { ...e2, modules: moved, boards: replace(e2.boards, board) });
  const outside = modulesOn(next, board.id).filter((m) => {
    const row = board.rows[m.row];
    return !row || m.slot + m.width > row.modules;
  });
  return outside.reduce((h, m) => removeModule(h, m.id), next);
}

/** Removes a board with its modules; circuits keep their parts but lose their breaker. */
export function removeBoard(house: House, boardId: string): House {
  const start = modulesOn(house, boardId).reduce((h, m) => removeModule(h, m.id), house);
  const e = electricalOf(start);
  return withElectrical(start, {
    ...e,
    boards: e.boards
      .filter((b) => b.id !== boardId)
      .map((b) => (b.fedBy && !e.modules.some((m) => m.id === b.fedBy) ? dropKey(b, "fedBy") : b)),
  });
}

const dropKey = <T extends object, K extends keyof T>(item: T, key: K): Omit<T, K> => {
  return Object.fromEntries(Object.entries(item).filter(([k]) => k !== key)) as Omit<T, K>;
};

/**
 * Puts a module on its board (new or moved). Refuses, by returning the house
 * unchanged, when it does not fit; callers check `fits` first to say why.
 */
export function putModule(house: House, module: BoardModule): House {
  if (!fits(house, module.boardId, module, module.id)) return house;
  const e = electricalOf(house);
  return withElectrical(house, { ...e, modules: replace(e.modules, module) });
}

/** Takes a module off; what named it as upstream or protection forgets it. */
export function removeModule(house: House, moduleId: string): House {
  const e = electricalOf(house);
  return withElectrical(house, {
    ...e,
    modules: e.modules
      .filter((m) => m.id !== moduleId)
      .map((m) => (m.fedBy === moduleId ? (dropKey(m, "fedBy") as BoardModule) : m)),
    circuits: e.circuits.map((c) => {
      let next = c.protectedBy === moduleId ? (dropKey(c, "protectedBy") as Circuit) : c;
      if (next.terminals?.strip === moduleId) next = dropKey(next, "terminals");
      return next;
    }),
    boards: e.boards.map((b) =>
      b.fedBy === moduleId ? (dropKey(b, "fedBy") as DistributionBoard) : b,
    ),
    ...(e.sources && {
      sources: e.sources.map((p) =>
        p.connectedTo === moduleId ? (dropKey(p, "connectedTo") as PowerSource) : p,
      ),
    }),
  });
}

/** Adds a grid connection, solar system or battery, or replaces the one with the same id (#658). */
export function putSource(house: House, source: PowerSource): House {
  const e = electricalOf(house);
  return withElectrical(house, { ...e, sources: replace(e.sources ?? [], source) });
}

export function removeSource(house: House, sourceId: string): House {
  const e = electricalOf(house);
  const sources = (e.sources ?? []).filter((p) => p.id !== sourceId);
  if (sources.length > 0) return withElectrical(house, { ...e, sources });
  return withElectrical(house, dropKey(e, "sources"));
}

export function putCircuit(house: House, circuit: Circuit): House {
  const e = electricalOf(house);
  return withElectrical(house, { ...e, circuits: replace(e.circuits, circuit) });
}

export function removeCircuit(house: House, circuitId: string): House {
  const e = electricalOf(house);
  return withElectrical(house, { ...e, circuits: e.circuits.filter((c) => c.id !== circuitId) });
}

/**
 * Sets the lights a switch switches and the cable to them; an empty list
 * removes the link (and its cable). The order of the links is kept.
 */
export function setSwitchLights(
  house: House,
  switchId: string,
  lights: readonly string[],
  cable?: Cable,
): House {
  const e = electricalOf(house);
  const all = e.controls ?? [];
  const unique = [...new Set(lights)].filter((id) => id !== switchId);
  const link: SwitchLink = { switchId, lights: unique, ...(cable && { cable }) };
  const at = all.findIndex((c) => c.switchId === switchId);
  const controls =
    unique.length === 0
      ? all.filter((c) => c.switchId !== switchId)
      : at < 0
        ? [...all, link]
        : all.map((c, i) => (i === at ? link : c));
  return withElectrical(house, { ...e, controls });
}

/** The link of a switch, if it has one. */
export function switchLink(house: House, switchId: string): SwitchLink | undefined {
  return electricalOf(house).controls?.find((c) => c.switchId === switchId);
}

/** The circuits a breaker protects. */
export function circuitsOf(house: House, moduleId: string): Circuit[] {
  return electricalOf(house).circuits.filter((c) => c.protectedBy === moduleId);
}

/**
 * The circuits that feed a part: those that name it, else those that feed
 * the room it stands in ("all sockets in the kitchen").
 */
export function circuitsFeeding(house: House, partId: string): Circuit[] {
  const circuits = electricalOf(house).circuits;
  const direct = circuits.filter((c) => c.feeds.includes(partId));
  if (direct.length > 0) return direct;
  const roomOf =
    house.apartment.furniture?.find((f) => f.id === partId)?.roomId ??
    house.household.devices.find((d) => d.id === partId)?.roomId;
  return roomOf === undefined ? [] : circuits.filter((c) => c.feeds.includes(roomOf));
}

/**
 * The breakers to switch off before working on a part (#460): those of the
 * circuits that feed it, or for a light without its own circuit those that
 * feed its switch; for a room those of the room and of everything in it.
 * Only breakers that are entered; a smart switch never counts as off.
 */
export function breakersFor(house: House, partId: string): BoardModule[] {
  const e = electricalOf(house);
  let circuits: Circuit[];
  if (house.apartment.rooms.some((r) => r.id === partId)) {
    const inRoom = new Set<string>([partId]);
    for (const f of house.apartment.furniture ?? []) if (f.roomId === partId) inRoom.add(f.id);
    for (const d of house.household.devices) if (d.roomId === partId) inRoom.add(d.id);
    circuits = e.circuits.filter((c) => c.feeds.some((id) => inRoom.has(id)));
  } else {
    circuits = circuitsFeeding(house, partId);
    if (circuits.length === 0)
      circuits = (e.controls ?? [])
        .filter((c) => c.lights.includes(partId))
        .flatMap((c) => circuitsFeeding(house, c.switchId));
    // A smart lamp in a drawn fitting, a plug on a drawn socket: what feeds that part.
    const on = house.household.devices.find((d) => d.id === partId)?.attachedTo;
    if (circuits.length === 0 && on !== undefined && on !== partId) return breakersFor(house, on);
  }
  const ids = new Set(circuits.flatMap((c) => (c.protectedBy ? [c.protectedBy] : [])));
  return e.modules.filter((m) => ids.has(m.id));
}

/** Where a module sits, as someone in front of the open box counts, all from 1. */
export interface ModulePlace {
  /** The field from the left; `fields` says how many the board has. */
  readonly field: number;
  readonly fields: number;
  /** The row from the top within its field. */
  readonly row: number;
  /** The how-manyth part from the left in its row, cover plates left out. */
  readonly fromLeft: number;
}

export function placeOf(house: House, module: BoardModule): ModulePlace | undefined {
  const board = electricalOf(house).boards.find((b) => b.id === module.boardId);
  if (!board) return undefined;
  const field = fieldOf(board, module.row);
  const fields = new Set(board.rows.map((_, i) => fieldOf(board, i))).size;
  const row = board.rows.filter((_, i) => i <= module.row && fieldOf(board, i) === field).length;
  const fromLeft =
    modulesOn(house, board.id)
      .filter((m) => m.row === module.row && m.kind !== "blank")
      .findIndex((m) => m.id === module.id) + 1;
  return { field: field + 1, fields, row, fromLeft };
}

/** A part of the box in the single-line diagram (#568) with what hangs behind it. */
export interface LineNode {
  readonly module: BoardModule;
  readonly children: readonly LineNode[];
  /** The circuits it protects, in the order they were entered. */
  readonly circuits: readonly Circuit[];
}

/**
 * The single-line diagram of a board (#568), drawn only from what was entered
 * in the fuse box: the parts not fed by another part of this board at the
 * top, the parts that name them as `fedBy` below, and the circuits at the
 * end. Cover plates, terminal blocks and busbars are left out.
 */
export function singleLine(house: House, boardId: string): LineNode[] {
  const on = modulesOn(house, boardId).filter((m) => !UNCOUNTED.has(m.kind));
  const ids = new Set(on.map((m) => m.id));
  const seen = new Set<string>();
  const node = (module: BoardModule): LineNode => {
    seen.add(module.id);
    return {
      module,
      children: on.filter((m) => m.fedBy === module.id && !seen.has(m.id)).map(node),
      circuits: circuitsOf(house, module.id),
    };
  };
  const roots = on.filter((m) => m.fedBy === undefined || !ids.has(m.fedBy));
  const tree = roots.map(node);
  // Parts in a loop of fedBy (never by the editor, maybe by an import) still show.
  for (const m of on) if (!seen.has(m.id)) tree.push(node(m));
  return tree;
}

/** A breaker or RCD that may have tripped (#202), with the devices behind it. */
export interface TrippedHint {
  readonly module: BoardModule;
  readonly devices: readonly string[];
}

/**
 * Breakers that may have tripped (#202): every device known to hang behind
 * one (directly, or behind an RCD upstream) does not answer, and they are at
 * least two, so one quiet device is never blamed on a breaker. When an RCD
 * and its breakers fit, only the RCD is named. `offline` holds the devices
 * that do not answer while their system itself is reachable.
 */
export function trippedHints(house: House, offline: ReadonlySet<string>): TrippedHint[] {
  const behind = new Map<string, string[]>();
  for (const device of house.household.devices) {
    const chain = new Set<string>();
    for (const b of breakersFor(house, device.id)) {
      chain.add(b.id);
      for (const up of upstreamOf(house, b.id)) chain.add(up.id);
    }
    for (const id of chain) behind.set(id, [...(behind.get(id) ?? []), device.id]);
  }
  const e = electricalOf(house);
  const suspects = e.modules.filter((m) => {
    const devices = behind.get(m.id) ?? [];
    return devices.length >= 2 && devices.every((id) => offline.has(id));
  });
  const ids = new Set(suspects.map((m) => m.id));
  return suspects
    .filter((m) => !upstreamOf(house, m.id).some((up) => ids.has(up.id)))
    .map((module) => ({ module, devices: behind.get(module.id) ?? [] }));
}

/** The chain upstream of a module: its RCD, the board's feed, … nearest first. */
export function upstreamOf(house: House, moduleId: string): BoardModule[] {
  const e = electricalOf(house);
  const chain: BoardModule[] = [];
  const seen = new Set<string>([moduleId]);
  let current = e.modules.find((m) => m.id === moduleId);
  while (current) {
    const up = current.fedBy ?? e.boards.find((b) => b.id === current?.boardId && b.fedBy)?.fedBy;
    if (!up || seen.has(up)) break;
    seen.add(up);
    current = e.modules.find((m) => m.id === up);
    if (current) chain.push(current);
  }
  return chain;
}

/** The lights a switch switches. */
export function lightsOf(house: House, switchId: string): readonly string[] {
  return electricalOf(house).controls?.find((c) => c.switchId === switchId)?.lights ?? [];
}

/** A cable as people write it: "NYM-J 3 × 1.5 mm²"; decimals with the language's comma. */
export function cableText(cable: Cable, language = "en"): string {
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  const core = `${String(cable.cores)} × ${number.format(cable.crossSection)} mm²`;
  return cable.type ? `${cable.type} ${core}` : core;
}

/**
 * The ids an electrical part may name: rooms, furniture and devices (what a
 * circuit feeds, a switch and its lights).
 */
export function feedableIds(house: House): Set<string> {
  return new Set<string>([
    ...house.apartment.rooms.map((r) => r.id),
    ...(house.apartment.furniture ?? []).map((f) => f.id),
    ...house.household.devices.map((d) => d.id),
  ]);
}

/** Drops links to parts that are gone, e.g. after a socket was removed in the plan. */
export function pruneElectrical(house: House): House {
  if (!house.electrical) return house;
  const parts = feedableIds(house);
  const e = house.electrical;
  const circuits = e.circuits.map((c) => {
    const feeds = c.feeds.filter((id) => parts.has(id));
    return feeds.length === c.feeds.length ? c : { ...c, feeds };
  });
  const controls = (e.controls ?? [])
    .filter((c) => parts.has(c.switchId))
    .map((c) => ({ ...c, lights: c.lights.filter((id) => parts.has(id)) }))
    .filter((c) => c.lights.length > 0);
  const boards = e.boards.map((b) => {
    let next: DistributionBoard = b;
    if (b.roomId && !parts.has(b.roomId)) next = dropKey(next, "roomId");
    if (b.attachedTo && !parts.has(b.attachedTo)) next = dropKey(next, "attachedTo");
    return next;
  });
  const sources = e.sources?.map((p) => {
    let next: PowerSource = p;
    if (p.measuredBy && !parts.has(p.measuredBy)) next = dropKey(next, "measuredBy");
    if (p.chargeBy && !parts.has(p.chargeBy)) next = dropKey(next, "chargeBy");
    return next;
  });
  const same =
    circuits.every((c, i) => c === e.circuits[i]) &&
    boards.every((b, i) => b === e.boards[i]) &&
    (sources ?? []).every((p, i) => p === e.sources?.[i]) &&
    JSON.stringify(controls) === JSON.stringify(e.controls ?? []);
  if (same) return house;
  return withElectrical(house, {
    ...e,
    boards,
    circuits,
    ...(controls.length > 0 || e.controls ? { controls } : {}),
    ...(sources && { sources }),
  });
}

/**
 * Problems in the electrical part, as short English sentences; empty when it
 * is fine. Links inside the fuse box must hold; links to rooms, furniture and
 * devices may point to parts that are gone for now (a smart home read in
 * again gives devices new ids), so they only need to be ids; the views skip
 * them and pruneElectrical drops them. `parts` are the ids of rooms,
 * furniture and devices, which a board, module or circuit must not reuse.
 */
export function electricalProblems(input: unknown, parts: ReadonlySet<unknown>): string[] {
  const problems: string[] = [];
  const problem = (text: string) => problems.push(text);
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const isName = (v: unknown) =>
    (typeof v === "string" && v.trim() !== "") ||
    (isObj(v) &&
      Object.keys(v).length > 0 &&
      Object.values(v).every((x) => typeof x === "string" && x.trim() !== ""));
  const isInt = (v: unknown, min: number, max: number) =>
    Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
  const isPositive = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (!isObj(input)) return ["electrical must be an object"];
  const list = (key: string): Record<string, unknown>[] => {
    const value = input[key];
    if (value === undefined && (key === "controls" || key === "sources")) return [];
    if (!Array.isArray(value)) {
      problem(`electrical.${key} must be a list`);
      return [];
    }
    return value.map((v, i) => {
      if (!isObj(v)) problem(`electrical.${key}[${String(i)}] must be an object`);
      return isObj(v) ? v : {};
    });
  };
  const checkCable = (cable: unknown, path: string) => {
    if (!isObj(cable)) {
      problem(`${path} must be an object`);
      return;
    }
    if (!isInt(cable.cores, 1, 12)) problem(`${path}.cores must be 1 to 12`);
    if (!isPositive(cable.crossSection))
      problem(`${path}.crossSection must be a positive number of mm²`);
    if (cable.type !== undefined && typeof cable.type !== "string")
      problem(`${path}.type must be text`);
    if (cable.length !== undefined && !isPositive(cable.length))
      problem(`${path}.length must be a positive number of metres`);
    if (
      cable.installation !== undefined &&
      !(INSTALLATIONS as readonly unknown[]).includes(cable.installation)
    )
      problem(`${path}.installation must be one of ${INSTALLATIONS.join(", ")}`);
  };
  const boards = list("boards");
  const modules = list("modules");
  const circuits = list("circuits");
  const controls = list("controls");
  const sources = list("sources");
  const ids = new Set<unknown>();
  const checkId = (item: Record<string, unknown>, path: string) => {
    if (typeof item.id !== "string" || item.id === "") problem(`${path}.id is missing`);
    else if (ids.has(item.id) || parts.has(item.id))
      problem(`${path}.id "${item.id}" is used twice`);
    else ids.add(item.id);
  };
  boards.forEach((b, i) => {
    checkId(b, `electrical.boards[${String(i)}]`);
  });
  modules.forEach((m, i) => {
    checkId(m, `electrical.modules[${String(i)}]`);
  });
  circuits.forEach((c, i) => {
    checkId(c, `electrical.circuits[${String(i)}]`);
  });
  sources.forEach((p, i) => {
    checkId(p, `electrical.sources[${String(i)}]`);
  });
  const boardById = new Map(boards.map((b) => [b.id, b]));
  const moduleById = new Map(modules.map((m) => [m.id, m]));

  boards.forEach((b, i) => {
    const path = `electrical.boards[${String(i)}]`;
    if (!isName(b.name)) problem(`${path}.name is missing`);
    if (!Array.isArray(b.rows) || b.rows.length < 1 || b.rows.length > MAX_ROWS) {
      problem(`${path}.rows must hold 1 to ${String(MAX_ROWS)} rows`);
    } else {
      b.rows.forEach((r, j) => {
        if (!isObj(r) || !isInt(r.modules, 1, MAX_ROW_MODULES))
          problem(`${path}.rows[${String(j)}].modules must be 1 to ${String(MAX_ROW_MODULES)}`);
        if (
          isObj(r) &&
          r.phaseBusbar !== undefined &&
          !["L1", "L2", "L3"].includes(r.phaseBusbar as string)
        )
          problem(`${path}.rows[${String(j)}].phaseBusbar must be L1, L2 or L3`);
        if (isObj(r) && r.field !== undefined && !isInt(r.field, 0, MAX_FIELDS - 1))
          problem(`${path}.rows[${String(j)}].field must be 0 to ${String(MAX_FIELDS - 1)}`);
      });
    }
    const labels = b.labels;
    if (!isObj(labels) || !(LABEL_SCHEMES as readonly unknown[]).includes(labels.scheme)) {
      problem(`${path}.labels.scheme must be one of ${LABEL_SCHEMES.join(", ")}`);
    } else if (labels.prefix !== undefined && typeof labels.prefix !== "string") {
      problem(`${path}.labels.prefix must be text`);
    }
    if (b.roomId !== undefined && typeof b.roomId !== "string")
      problem(`${path}.roomId must be text`);
    if (b.attachedTo !== undefined && typeof b.attachedTo !== "string")
      problem(`${path}.attachedTo must be text`);
    if (b.fedBy !== undefined && !moduleById.has(b.fedBy)) problem(`${path}.fedBy is unknown`);
    if (
      b.supply !== undefined &&
      (!isObj(b.supply) ||
        !isPositive(b.supply.mainFuse) ||
        ![1, 3].includes(b.supply.phases as number))
    )
      problem(`${path}.supply needs a main fuse in ampere and 1 or 3 phases`);
  });

  const taken = new Map<string, string>();
  modules.forEach((m, i) => {
    const path = `electrical.modules[${String(i)}]`;
    const board = boardById.get(m.boardId);
    if (!board) {
      problem(`${path}.boardId is unknown`);
      return;
    }
    if (!(MODULE_KINDS as readonly unknown[]).includes(m.kind))
      problem(`${path}.kind must be one of ${MODULE_KINDS.join(", ")}`);
    const rows = Array.isArray(board.rows) ? board.rows : [];
    const row = isInt(m.row, 0, MAX_ROWS) ? (rows[m.row as number] as unknown) : undefined;
    const rowModules = isObj(row) && typeof row.modules === "number" ? row.modules : 0;
    if (!row) problem(`${path}.row is not on the board`);
    else if (!isInt(m.width, 1, MAX_ROW_MODULES) || !isInt(m.slot, 0, MAX_ROW_MODULES))
      problem(`${path}.slot and width must be whole numbers`);
    else if ((m.slot as number) + (m.width as number) > rowModules)
      problem(`${path} does not fit in its row`);
    else {
      for (let s = m.slot as number; s < (m.slot as number) + (m.width as number); s++) {
        const key = `${String(m.boardId)}/${String(m.row)}/${String(s)}`;
        const other = taken.get(key);
        if (other) problem(`${path} lies over ${other}`);
        taken.set(key, String(m.id));
      }
    }
    if (m.label !== undefined && typeof m.label !== "string") problem(`${path}.label must be text`);
    if (m.name !== undefined && !isName(m.name)) problem(`${path}.name must be text`);
    if (m.ratedCurrent !== undefined && !isPositive(m.ratedCurrent))
      problem(`${path}.ratedCurrent must be a positive number of ampere`);
    if (
      m.characteristic !== undefined &&
      !(CHARACTERISTICS as readonly unknown[]).includes(m.characteristic)
    )
      problem(`${path}.characteristic must be one of ${CHARACTERISTICS.join(", ")}`);
    if (m.poles !== undefined && !isInt(m.poles, 1, 4)) problem(`${path}.poles must be 1 to 4`);
    if (m.crossSection !== undefined && !isPositive(m.crossSection))
      problem(`${path}.crossSection must be a positive number of mm²`);
    if (m.outlets !== undefined && !isInt(m.outlets, 1, 24))
      problem(`${path}.outlets must be a whole number from 1 to 24`);
    if (
      m.clamps !== undefined &&
      (!Array.isArray(m.clamps) ||
        m.clamps.length > 48 ||
        !m.clamps.every((x) => (TERMINAL_CONDUCTORS as readonly unknown[]).includes(x)))
    )
      problem(`${path}.clamps must be a list of ${TERMINAL_CONDUCTORS.join(", ")}`);
    if (m.residualCurrent !== undefined && !isPositive(m.residualCurrent))
      problem(`${path}.residualCurrent must be a positive number of milliampere`);
    if (m.rcdType !== undefined && !(RCD_TYPES as readonly unknown[]).includes(m.rcdType))
      problem(`${path}.rcdType must be one of ${RCD_TYPES.join(", ")}`);
    if (m.selective !== undefined && typeof m.selective !== "boolean")
      problem(`${path}.selective must be true or false`);
    if (m.fedBy !== undefined && (!moduleById.has(m.fedBy) || m.fedBy === m.id))
      problem(`${path}.fedBy must name another module`);
    if (m.phase !== undefined && !(PHASES as readonly unknown[]).includes(m.phase))
      problem(`${path}.phase must be one of ${PHASES.join(", ")}`);
    for (const key of ["manufacturer", "model", "location", "serial"] as const)
      if (m[key] !== undefined && typeof m[key] !== "string")
        problem(`${path}.${key} must be text`);
    if (
      m.tags !== undefined &&
      (!Array.isArray(m.tags) || !m.tags.every((x) => typeof x === "string" && x.trim() !== ""))
    )
      problem(`${path}.tags must be a list of words`);
    if (m.notes !== undefined) {
      if (!Array.isArray(m.notes)) problem(`${path}.notes must be a list`);
      else
        m.notes.forEach((n: unknown, j) => {
          if (
            !isObj(n) ||
            typeof n.date !== "string" ||
            !/^\d{4}-\d{2}-\d{2}/.test(n.date) ||
            typeof n.text !== "string"
          )
            problem(`${path}.notes[${String(j)}] needs a date (YYYY-MM-DD) and a text`);
        });
    }
    if (m.bus !== undefined) {
      const bus = m.bus;
      if (!isObj(bus) || !(BUS_SYSTEMS as readonly unknown[]).includes(bus.system))
        problem(`${path}.bus.system must be one of ${BUS_SYSTEMS.join(", ")}`);
      else {
        if (bus.address !== undefined && typeof bus.address !== "string")
          problem(`${path}.bus.address must be text`);
        if (bus.channels !== undefined && !Array.isArray(bus.channels))
          problem(`${path}.bus.channels must be a list`);
        else
          (bus.channels ?? []).forEach((ch: unknown, j) => {
            const at = `${path}.bus.channels[${String(j)}]`;
            if (!isObj(ch) || !(CHANNEL_FUNCTIONS as readonly unknown[]).includes(ch.function)) {
              problem(`${at}.function must be one of ${CHANNEL_FUNCTIONS.join(", ")}`);
              return;
            }
            for (const key of ["name", "groupAddress"] as const)
              if (ch[key] !== undefined && typeof ch[key] !== "string")
                problem(`${at}.${key} must be text`);
            if (
              ch.feeds !== undefined &&
              (!Array.isArray(ch.feeds) || !ch.feeds.every((x) => typeof x === "string"))
            )
              problem(`${at}.feeds must be a list of ids`);
          });
      }
    }
  });

  circuits.forEach((c, i) => {
    const path = `electrical.circuits[${String(i)}]`;
    if (!isName(c.name)) problem(`${path}.name is missing`);
    if (c.protectedBy !== undefined && !moduleById.has(c.protectedBy))
      problem(`${path}.protectedBy is unknown`);
    if (!Array.isArray(c.feeds)) problem(`${path}.feeds must be a list`);
    else
      c.feeds.forEach((id, j) => {
        if (typeof id !== "string") problem(`${path}.feeds[${String(j)}] must be an id`);
      });
    if (c.cable !== undefined) checkCable(c.cable, `${path}.cable`);
    if (c.terminals !== undefined) {
      const r = c.terminals as unknown;
      if (
        !isObj(r) ||
        typeof r.strip !== "string" ||
        moduleById.get(r.strip)?.kind !== "terminals" ||
        !isInt(r.from, 1, 99) ||
        (r.to !== undefined && !isInt(r.to, r.from as number, 99))
      )
        problem(`${path}.terminals needs a terminal strip and terminals from 1, e.g. 1 to 3`);
    }
    if (c.load !== undefined && !isPositive(c.load))
      problem(`${path}.load must be a positive number of watts`);
    if (c.use !== undefined && !(CIRCUIT_USES as readonly unknown[]).includes(c.use))
      problem(`${path}.use must be one of ${CIRCUIT_USES.join(", ")}`);
    for (const key of ["outdoor", "dcDetection6mA", "gridNotified", "loadManaged"] as const)
      if (c[key] !== undefined && typeof c[key] !== "boolean")
        problem(`${path}.${key} must be true or false`);
  });

  sources.forEach((p, i) => {
    const path = `electrical.sources[${String(i)}]`;
    if (!(SOURCE_KINDS as readonly unknown[]).includes(p.kind))
      problem(`${path}.kind must be one of ${SOURCE_KINDS.join(", ")}`);
    if (p.name !== undefined && !isName(p.name)) problem(`${path}.name must be text`);
    if (p.connectedTo !== undefined && !moduleById.has(p.connectedTo))
      problem(`${path}.connectedTo is unknown`);
    for (const key of ["peakPower", "capacity", "maxPower"] as const)
      if (p[key] !== undefined && !isPositive(p[key]))
        problem(`${path}.${key} must be a positive number`);
    for (const key of ["measuredBy", "chargeBy"] as const)
      if (p[key] !== undefined && typeof p[key] !== "string")
        problem(`${path}.${key} must be an id`);
    if (p.reversed !== undefined && typeof p.reversed !== "boolean")
      problem(`${path}.reversed must be true or false`);
  });

  controls.forEach((c, i) => {
    const path = `electrical.controls[${String(i)}]`;
    if (c.cable !== undefined) checkCable(c.cable, `${path}.cable`);
    if (typeof c.switchId !== "string") problem(`${path}.switchId must be an id`);
    if (!Array.isArray(c.lights) || c.lights.length === 0)
      problem(`${path}.lights must name at least one light`);
    else
      c.lights.forEach((id, j) => {
        if (typeof id !== "string") problem(`${path}.lights[${String(j)}] must be an id`);
      });
  });
  return problems;
}
