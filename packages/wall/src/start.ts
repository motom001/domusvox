/**
 * Where a tablet opens (#415): its own home, floor, room and view, set in
 * Workbench → Tablets and kept on the server. An address with its own view
 * ("#glance/…", "#plan/…", "#list") wins, so links and Back keep working.
 */
import { activeHome, openHome, type House } from "@domusvox/core";
import type { TabletStart } from "@domusvox/hub";
import { loadHomes, saveHomes } from "./homes/store.ts";
import type { View } from "./settings.ts";

/**
 * Before the page loads its home: opens the tablet's home if it is another
 * one, and goes to the 3D page if the tablet starts in 3D. Returns false if
 * the page is left.
 */
export function openStartHome(start: TabletStart | undefined, hash: string): boolean {
  if (!start || hash !== "") return true;
  if (start.home) {
    const index = loadHomes();
    if (index.homes.some((h) => h.id === start.home) && activeHome(index)?.id !== start.home) {
      saveHomes(openHome(index, start.home));
    }
  }
  if (start.view === "3d") {
    window.location.replace(
      `./house-3d.html${start.floor ? `#floor=${encodeURIComponent(start.floor)}` : ""}`,
    );
    return false;
  }
  return true;
}

/**
 * The floor, room and view to show for this start, checked against the house.
 * Without a chosen view it is the usual one: `usual` (the glance view on the wall).
 */
export function startPlace(
  start: TabletStart | undefined,
  house: House,
  usual: View = "plan",
): { floor?: string; room?: string; view: View } | undefined {
  if (!start || (start.floor === undefined && start.room === undefined && !start.view)) {
    return undefined;
  }
  const room = house.apartment.rooms.find((r) => r.id === start.room);
  const floor = house.building.floors.find((f) => f.id === start.floor)?.id ?? room?.floorId;
  return {
    ...(floor !== undefined && { floor }),
    ...(room && { room: room.id }),
    view: start.view === undefined || start.view === "3d" ? usual : start.view,
  };
}

/** The address of a start place, as the views keep it. */
export function startHash(place: { floor?: string; view: View }): string {
  return place.view !== "list" && place.floor
    ? `#${place.view}/${encodeURIComponent(place.floor)}`
    : `#${place.view}`;
}
