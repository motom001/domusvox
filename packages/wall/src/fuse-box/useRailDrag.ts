import { fits, type House } from "@domusvox/core";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Armed } from "./BoardView.tsx";
import { grabOffset, movedEnough, slotAt } from "./drop.ts";

/** Where a dragged module would land, shown on its rail while dragging. */
export interface DragPreview {
  readonly what: Armed;
  readonly width: number;
  readonly x: number;
  readonly y: number;
  readonly target?: { readonly row: number; readonly slot: number; readonly ok: boolean };
}

interface Pending {
  readonly what: Armed;
  readonly width: number;
  readonly grab: number;
  readonly startX: number;
  readonly startY: number;
  readonly pointerId: number;
  dragging: boolean;
}

/**
 * Dragging modules onto the rails with a finger, a pen or a mouse (#440).
 * Pointer events work the same on the wall tablet, the phone and a desktop.
 * A short tap is left to the button's click (select, or arm for placing).
 * The rails are found by their `data-rail` (row) and `data-modules` attributes.
 */
export function useRailDrag(
  house: House | undefined,
  boardId: string | undefined,
  drop: (target: { row: number; slot: number }, what: Armed) => void,
) {
  const [preview, setPreview] = useState<DragPreview | undefined>();
  const pending = useRef<Pending | undefined>(undefined);
  const latest = useRef({ house, boardId, drop });
  latest.current = { house, boardId, drop };
  // A drag ends in a click on whatever is under the finger; that click is swallowed.
  const swallowClick = useRef(false);

  useEffect(() => {
    const targetAt = (x: number, y: number, p: Pending) => {
      const { house: h, boardId: b } = latest.current;
      if (!h || !b) return undefined;
      const rail = document
        .elementsFromPoint(x, y)
        .find(
          (el): el is HTMLElement => el instanceof HTMLElement && el.dataset.rail !== undefined,
        );
      if (!rail) return undefined;
      const row = Number(rail.dataset.rail);
      const modules = Number(rail.dataset.modules);
      const box = rail.getBoundingClientRect();
      const slot = slotAt(x, box.left, box.width, modules, p.width, p.grab);
      const ignore = p.what.type === "move" ? p.what.moduleId : undefined;
      return { row, slot, ok: fits(h, b, { row, slot, width: p.width }, ignore) };
    };
    const move = (event: PointerEvent) => {
      const p = pending.current;
      if (p?.pointerId !== event.pointerId) return;
      if (!p.dragging) {
        if (!movedEnough(event.clientX - p.startX, event.clientY - p.startY)) return;
        p.dragging = true;
      }
      event.preventDefault();
      const target = targetAt(event.clientX, event.clientY, p);
      setPreview({
        what: p.what,
        width: p.width,
        x: event.clientX,
        y: event.clientY,
        ...(target && { target }),
      });
    };
    const up = (event: PointerEvent) => {
      const p = pending.current;
      if (p?.pointerId !== event.pointerId) return;
      pending.current = undefined;
      if (!p.dragging) return;
      swallowClick.current = true;
      setTimeout(() => {
        swallowClick.current = false;
      }, 0);
      const target = targetAt(event.clientX, event.clientY, p);
      setPreview(undefined);
      if (target) latest.current.drop({ row: target.row, slot: target.slot }, p.what);
    };
    const cancel = () => {
      pending.current = undefined;
      setPreview(undefined);
    };
    const click = (event: MouseEvent) => {
      if (swallowClick.current) {
        event.stopPropagation();
        event.preventDefault();
      }
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("click", click, true);
    };
  }, []);

  /** Starts a possible drag; it becomes one once the pointer moved a little. */
  const start = (event: PointerEvent, what: Armed, width: number) => {
    if (event.button !== 0) return;
    const el = event.currentTarget as HTMLElement | null;
    const box = el?.getBoundingClientRect();
    // Taken from the palette: hold it at its left edge; on the rail: where the finger is.
    const grab =
      what.type === "move" && box ? grabOffset(event.clientX, box.left, box.width, width) : 0;
    pending.current = {
      what,
      width,
      grab,
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
      dragging: false,
    };
  };

  return { preview, start };
}
