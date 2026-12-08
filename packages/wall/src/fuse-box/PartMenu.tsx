import { useEffect, useRef } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";

export type PartAction = "edit" | "move" | "duplicate" | "assign" | "outage" | "remove";

/**
 * The menu of a part, right where it was opened (#617 review): a right click,
 * a long press or the menu key on a part. Arrow keys move, Escape closes, a
 * tap outside closes. Only what fits the part is offered.
 */
export function PartMenu({
  at,
  title,
  actions,
  t,
  onAction,
  onClose,
}: {
  readonly at: { readonly x: number; readonly y: number };
  readonly title: string;
  readonly actions: readonly PartAction[];
  readonly t: Translate;
  readonly onAction: (action: PartAction) => void;
  readonly onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    menu.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
    };
  }, [onClose]);

  // Keep the menu on the screen near the right and bottom edges.
  const left = Math.max(8, Math.min(at.x, window.innerWidth - 220));
  const top = Math.max(8, Math.min(at.y, window.innerHeight - 48 * actions.length - 48));

  return (
    <div
      ref={menu}
      class="part-menu"
      role="menu"
      tabIndex={-1}
      aria-label={title}
      style={{ left: `${String(left)}px`, top: `${String(top)}px` }}
      onKeyDown={(event) => {
        const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          items[(at + step + items.length) % items.length]?.focus();
        } else if (event.key === "Tab") {
          onClose();
        }
      }}
    >
      <p class="part-menu__title" aria-hidden="true">
        {title}
      </p>
      {actions.map((action) => (
        <button
          key={action}
          type="button"
          role="menuitem"
          class={
            action === "remove" ? "part-menu__item part-menu__item--remove" : "part-menu__item"
          }
          onClick={() => {
            onAction(action);
          }}
        >
          {t(`fuse.menu.${action}`)}
        </button>
      ))}
    </div>
  );
}
