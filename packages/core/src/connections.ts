/**
 * Connections: stage 1 of every installation (#464, D63).
 *
 * A connection says "A is connected to B", whatever way the cable or pipe
 * takes; where it runs is stage 2, the route (the service line drawn in the
 * editor). Trades that already keep their links are not stored twice: this
 * module only reads them, so the fuse box (D62) stays the one place where
 * electrical links are edited.
 *
 * Kinds follow Brick / ASHRAE 223P: `feeds` (supplies), `controls`
 * (switches), `connectsTo` (a plain link such as a network cable). In IFC a
 * connection is an IfcRelConnectsPorts between two IfcDistributionPorts.
 */
import { electricalOf, type Cable } from "./electrical.ts";
import type { House } from "./model.ts";
import { networkOf } from "./network.ts";
import { PIPE_TRADES, pipesOf } from "./pipes.ts";
import { heatingOf } from "./heating.ts";

/** Groups of installations; the word shown to people is still open (trade, topic). */
export const TRADES = [
  "electrical",
  "water",
  "heating",
  "gas",
  "ventilation",
  "network",
  "other",
] as const;
export type Trade = (typeof TRADES)[number];

export const CONNECTION_KINDS = ["feeds", "controls", "connectsTo"] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];

/** One end: an element of the house, optionally a port or terminal on it (switch port 3, terminal X1). */
export interface ConnectionEnd {
  readonly id: string;
  readonly port?: string;
}

/** Where a connection is kept, so a view can open the right editor. */
export interface ConnectionSource {
  /** The part of the house model that holds it, e.g. "electrical". */
  readonly layer: "electrical" | "network" | "heating" | "water" | "gas";
  /** The record there: a circuit, a switch, a module, a board or a network link. */
  readonly id: string;
}

export interface Connection {
  /**
   * Stable as long as its source and target stay: the source record's id and
   * the target's id, e.g. "circuit-kitchen>kitchen". A route refers to it.
   */
  readonly id: string;
  readonly trade: Trade;
  readonly kind: ConnectionKind;
  readonly from: ConnectionEnd;
  readonly to: ConnectionEnd;
  /** The cable or pipe, if known. */
  readonly cable?: Cable;
  readonly source: ConnectionSource;
}

/** The id of a connection from a source record to a target. */
export const connectionId = (sourceId: string, targetId: string): string =>
  `${sourceId}>${targetId}`;

/** The connections the fuse box knows: board → modules → circuits → parts, switches → lights. */
function electricalConnections(house: House): Connection[] {
  const e = electricalOf(house);
  const out: Connection[] = [];
  const add = (c: Omit<Connection, "trade">) => out.push({ trade: "electrical", ...c });
  for (const board of e.boards) {
    if (board.fedBy)
      add({
        id: connectionId(board.fedBy, board.id),
        kind: "feeds",
        from: { id: board.fedBy },
        to: { id: board.id },
        source: { layer: "electrical", id: board.id },
      });
  }
  for (const module of e.modules) {
    if (module.fedBy)
      add({
        id: connectionId(module.fedBy, module.id),
        kind: "feeds",
        from: { id: module.fedBy },
        to: { id: module.id },
        source: { layer: "electrical", id: module.id },
      });
  }
  for (const circuit of e.circuits) {
    for (const target of new Set(circuit.feeds))
      add({
        id: connectionId(circuit.id, target),
        kind: "feeds",
        // Without a breaker the circuit itself is the start, so nothing is guessed.
        from: { id: circuit.protectedBy ?? circuit.id },
        to: { id: target },
        ...(circuit.cable && { cable: circuit.cable }),
        source: { layer: "electrical", id: circuit.id },
      });
  }
  for (const link of e.controls ?? []) {
    for (const light of new Set(link.lights))
      add({
        id: connectionId(link.switchId, light),
        kind: "controls",
        from: { id: link.switchId },
        to: { id: light },
        ...(link.cable && { cable: link.cable }),
        source: { layer: "electrical", id: link.switchId },
      });
  }
  return out;
}

/** The links of the home network (#468): device port → device port, named after the link. */
function networkConnections(house: House): Connection[] {
  return networkOf(house).links.map((link) => ({
    id: link.id,
    trade: "network",
    kind: "connectsTo",
    from: { id: link.from.deviceId, ...(link.from.port && { port: link.from.port }) },
    to: { id: link.to.deviceId, ...(link.to.port && { port: link.to.port }) },
    source: { layer: "network", id: link.id },
  }));
}

/** Water and gas pipes (#557): each pipe feeds its far end, named after the pipe. */
function pipeConnections(house: House): Connection[] {
  return PIPE_TRADES.flatMap((trade) =>
    pipesOf(house, trade).pipes.map((pipe): Connection => ({
      id: pipe.id,
      trade,
      kind: "feeds",
      from: { id: pipe.from },
      to: { id: pipe.to },
      source: { layer: trade, id: pipe.id },
    })),
  );
}

/**
 * The heating (#478): heat source → circuit → manifold → loop target, a
 * circuit straight to its radiators, a stove's water jacket to the heat
 * source it feeds. A loop's outlet number is the port on the manifold.
 */
function heatingConnections(house: House): Connection[] {
  const h = heatingOf(house);
  const out: Connection[] = [];
  const add = (c: Omit<Connection, "trade" | "kind">) =>
    out.push({ trade: "heating", kind: "feeds", ...c });
  for (const s of h.heatSources)
    if (s.feeds && s.waterJacket)
      add({
        id: connectionId(s.id, s.feeds),
        from: { id: s.id },
        to: { id: s.feeds },
        source: { layer: "heating", id: s.id },
      });
  for (const c of h.circuits) {
    if (c.heatSourceId)
      add({
        id: connectionId(c.heatSourceId, c.id),
        from: { id: c.heatSourceId },
        to: { id: c.id },
        source: { layer: "heating", id: c.id },
      });
    for (const target of new Set(c.feeds ?? []))
      add({
        id: connectionId(c.id, target),
        from: { id: c.id },
        to: { id: target },
        source: { layer: "heating", id: c.id },
      });
  }
  for (const m of h.manifolds) {
    if (m.circuitId)
      add({
        id: connectionId(m.circuitId, m.id),
        from: { id: m.circuitId },
        to: { id: m.id },
        source: { layer: "heating", id: m.id },
      });
    for (const o of m.outlets)
      if (o.feeds)
        add({
          id: connectionId(`${m.id}:${String(o.number)}`, o.feeds),
          from: { id: m.id, port: String(o.number) },
          to: { id: o.feeds },
          source: { layer: "heating", id: m.id },
        });
  }
  return out;
}

/** All connections of the house, optionally of one trade. */
export function connectionsOf(house: House, trade?: Trade): Connection[] {
  const all = [
    ...electricalConnections(house),
    ...networkConnections(house),
    ...pipeConnections(house),
    ...heatingConnections(house),
  ];
  return trade ? all.filter((c) => c.trade === trade) : all;
}

/** The connections that start or end at an element (a socket, a switch, a breaker …). */
export function connectionsAt(house: House, elementId: string, trade?: Trade): Connection[] {
  return connectionsOf(house, trade).filter(
    (c) => c.from.id === elementId || c.to.id === elementId,
  );
}

/** One connection by its id, if it is still there. */
export function connectionById(house: House, id: string): Connection | undefined {
  return connectionsOf(house).find((c) => c.id === id);
}
