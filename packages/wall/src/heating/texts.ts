import {
  heatOfRoom,
  heatingOf,
  localize,
  type House,
  type HeatSourceKind,
  type RoomHeat,
  type SurfaceKind,
} from "@domusvox/core";
import type { Language, Translate } from "../i18n/index.ts";

/** Elements in the plan that give off heat on a circuit: radiators, towel radiators, infrared panels. */
const EMITTER = /radiator|infrared_panel|convector/u;

export function isEmitter(what: string): boolean {
  return EMITTER.test(what.toLowerCase());
}

export const sourceKindName = (kind: HeatSourceKind, t: Translate) => t(`heating.kind.${kind}`);

export const surfaceKindName = (kind: SurfaceKind, t: Translate) => t(`heating.surface.${kind}`);

/** What a loop or a circuit can heat, with words people know: rooms, surfaces, radiators. */
export interface HeatTarget {
  readonly id: string;
  readonly label: string;
  readonly roomId: string;
}

export function heatTargets(house: House, language: Language, t: Translate): HeatTarget[] {
  const h = heatingOf(house);
  const out: HeatTarget[] = [];
  for (const room of house.apartment.rooms) {
    const roomName = localize(room.name, language);
    const surfaces = h.surfaces.filter((s) => s.roomId === room.id);
    for (const s of surfaces)
      out.push({
        id: s.id,
        roomId: room.id,
        label: `${surfaceKindName(s.kind, t)} · ${roomName}`,
      });
    let n = 0;
    for (const f of house.apartment.furniture ?? []) {
      if (f.roomId !== room.id || !isEmitter(f.element ?? f.category)) continue;
      n += 1;
      out.push({
        id: f.id,
        roomId: room.id,
        label: t("heating.radiatorIn", { number: n, room: roomName }),
      });
    }
  }
  return out;
}

/** The name of any part a heating link may point to. */
export function heatPartName(house: House, id: string, language: Language, t: Translate): string {
  const h = heatingOf(house);
  const named = [...h.heatSources, ...h.circuits, ...h.manifolds, ...(h.chimneys ?? [])].find(
    (x) => x.id === id,
  );
  if (named) return localize(named.name, language);
  const room = house.apartment.rooms.find((r) => r.id === id);
  if (room) return localize(room.name, language);
  return heatTargets(house, language, t).find((x) => x.id === id)?.label ?? id;
}

/** One line on how a room gets warm, e.g. "Underfloor heating (Manifold ground floor, loops 1 and 2)". */
export function roomHeatText(
  house: House,
  heat: RoomHeat,
  language: Language,
  t: Translate,
): string {
  const what =
    heat.what === "surface"
      ? surfaceKindName(heat.surfaceKind ?? "floor", t)
      : heat.what === "source"
        ? heatPartName(house, heat.id, language, t)
        : heatPartName(house, heat.id, language, t).split(" · ")[0];
  const via = heat.manifold
    ? t("heating.viaManifold", {
        manifold: localize(heat.manifold.name, language),
        count: heat.outlets?.length ?? 1,
        loops: (heat.outlets ?? []).join(", "),
      })
    : heat.circuit
      ? localize(heat.circuit.name, language)
      : heat.what === "source"
        ? sourceKindName(
            heatingOf(house).heatSources.find((s) => s.id === heat.id)?.kind ?? "other",
            t,
          )
        : undefined;
  return via && via !== what ? `${what ?? ""} (${via})` : (what ?? "");
}

/** How every room gets warm, room by room, for the room list and the room panel. */
export function roomsHeat(
  house: House,
  language: Language,
  t: Translate,
): { roomId: string; name: string; lines: string[] }[] {
  return house.apartment.rooms.map((room) => ({
    roomId: room.id,
    name: localize(room.name, language),
    lines: heatOfRoom(house, room.id).map((heat) => roomHeatText(house, heat, language, t)),
  }));
}
