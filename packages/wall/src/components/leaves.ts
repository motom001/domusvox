import {
  leafTip,
  leavesOf,
  openness,
  partById,
  type DeviceStates,
  type House,
  type Point,
} from "@domusvox/core";

/** One leaf drawn on the plan: the leaf itself and, when it swung, the arc it swept. */
export interface PlanLeaf {
  readonly key: string;
  readonly state: "open" | "tilted";
  /** SVG path of the leaf in plan metres. */
  readonly leaf: string;
  /** SVG path of the swept arc (open leaves only). */
  readonly arc?: string;
}

/** How far a tilted sash stands off its frame on the plan, at most. */
const TILT = 0.3;

const at = (p: Point) => `${String(p.x)} ${String(p.y)}`;

/**
 * The windows, doors and gates on this floor that a sensor reports open or
 * tilted, as leaves to draw (#211). Closed ones and parts without a sensor
 * stay as the plan shows them; the state is always written on the device too.
 */
export function planLeaves(house: House, floorId: string, states: DeviceStates): PlanLeaf[] {
  const result: PlanLeaf[] = [];
  for (const device of house.household.devices) {
    if (!device.attachedTo) continue;
    const state = states.get(device.id);
    if (state?.kind !== "contact") continue;
    const how = openness(state);
    if (how === "closed") continue;
    const part = partById(house, device.attachedTo);
    if (!part) continue;
    const partFloor =
      part.type === "opening"
        ? part.opening.floorId
        : house.apartment.rooms.find((r) => r.id === part.furniture.roomId)?.floorId;
    if (partFloor !== floorId) continue;

    // Without a saved swing side, windows and doors open into their room.
    const roomId = part.type === "opening" ? part.opening.roomIds[0] : undefined;
    const room = house.apartment.rooms.find((r) => r.id === roomId);
    const inside = room && {
      x: room.area.x + room.area.width / 2,
      y: room.area.y + room.area.depth / 2,
    };
    leavesOf(part, inside).forEach((leaf, i) => {
      const key = `${device.id}-${String(i)}`;
      const length = Math.hypot(leaf.tip.x - leaf.hinge.x, leaf.tip.y - leaf.hinge.y);
      if (how === "tilted") {
        const off = Math.min(TILT, length * 0.3);
        const shift = (p: Point) => ({
          x: p.x + leaf.towards.x * off,
          y: p.y + leaf.towards.y * off,
        });
        result.push({
          key,
          state: "tilted",
          leaf: `M ${at(leaf.hinge)} L ${at(shift(leaf.hinge))} L ${at(shift(leaf.tip))} L ${at(leaf.tip)}`,
        });
        return;
      }
      // Gates may report how far they are open; everything else is drawn square to the wall.
      const degrees = state.position === undefined ? 90 : (state.position / 100) * 90;
      const tip = leafTip(leaf, degrees);
      const ux = leaf.tip.x - leaf.hinge.x;
      const uy = leaf.tip.y - leaf.hinge.y;
      // Plan y points down, so turning towards a positive cross product is clockwise on screen.
      const sweep = ux * leaf.towards.y - uy * leaf.towards.x > 0 ? 1 : 0;
      const r = String(length);
      result.push({
        key,
        state: "open",
        leaf: `M ${at(leaf.hinge)} L ${at(tip)}`,
        arc: `M ${at(leaf.tip)} A ${r} ${r} 0 0 ${String(sweep)} ${at(tip)}`,
      });
    });
  }
  return result;
}
