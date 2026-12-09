import { useEffect } from "preact/hooks";
import {
  electricalOf,
  heatingOf,
  localize,
  networkOf,
  PIPE_TRADES,
  pipesOf,
  type House,
} from "@domusvox/core";
import type { MessageKey, Translate } from "../i18n/index.ts";

/**
 * Equipment that stands for something drawn in the floor plan (`attachedTo`):
 * the fuse box, a network device, a heat source or manifold, a stopcock. From
 * its page the plan shows where it is, and from the drawn piece in the plan
 * its page opens again.
 */
export interface PlanEquipment {
  /** The piece of the plan it is tied to. */
  readonly partId: string;
  /** Its page and its own id there, as `<area>:<id>`; what openPlan3D hands back on a tap. */
  readonly key: string;
  /** E.g. "Fuse box: Hallway board". */
  readonly label: string;
  /** Its page, opened on it. */
  readonly href: string;
}

/** The anchor of an equipment row on its page, so a link can open the page on it. */
export const equipmentAnchor = (id: string) => `equipment-${id}`;

/** The floor plan editor, opened on this piece of the plan. */
export const planHref = (partId: string) => `./plan-editor.html?show=${encodeURIComponent(partId)}`;

/** The piece of the plan the editor should show, from `?show=`. */
export function shownPart(search = typeof window === "undefined" ? "" : window.location.search) {
  return new URLSearchParams(search).get("show") ?? undefined;
}

/** All equipment tied to a piece of the plan, page by page. */
export function planEquipment(house: House, language: string, t: Translate): PlanEquipment[] {
  const out: PlanEquipment[] = [];
  const add = (
    area: string,
    title: MessageKey,
    item: { id: string; attachedTo?: string; name: Parameters<typeof localize>[0] },
    href: string,
  ) => {
    if (!item.attachedTo) return;
    out.push({
      partId: item.attachedTo,
      key: `${area}:${item.id}`,
      label: `${t(title)}: ${localize(item.name, language)}`,
      href,
    });
  };
  const anchor = (id: string) => `#${encodeURIComponent(equipmentAnchor(id))}`;
  for (const b of electricalOf(house).boards)
    add("fuse-box", "view.fuseBox", b, `./fuse-box.html?board=${encodeURIComponent(b.id)}`);
  for (const d of networkOf(house).devices)
    add("network", "view.network", d, `./network.html${anchor(d.id)}`);
  const heating = heatingOf(house);
  for (const s of heating.heatSources)
    add("heating", "view.heating", s, `./heating.html${anchor(s.id)}`);
  for (const m of heating.manifolds)
    add("heating", "view.heating", m, `./heating.html${anchor(m.id)}`);
  for (const trade of PIPE_TRADES)
    for (const f of pipesOf(house, trade).fittings)
      add(
        trade,
        trade === "gas" ? "view.gas" : "view.water",
        f,
        `./pipes.html${trade === "gas" ? "?gas" : ""}${anchor(f.id)}`,
      );
  return out;
}

/**
 * Opens a page on the row its link names (`#equipment-…`): the page is drawn
 * after loading, so the browser cannot scroll to it by itself. The row is
 * marked with `:target` in the styles.
 */
export function useEquipmentTarget(ready: boolean): void {
  useEffect(() => {
    if (!ready || !window.location.hash.startsWith("#equipment-")) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    document.getElementById(id)?.scrollIntoView({ block: "center" });
  }, [ready]);
}
