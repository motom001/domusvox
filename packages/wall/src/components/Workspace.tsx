import type { ComponentChildren } from "preact";

export interface WorkspaceProps {
  /** The left column: the page title, the views of the area, and what belongs next to them. */
  readonly side: ComponentChildren;
  readonly children: ComponentChildren;
}

/**
 * The same frame on every page (D49): on a landscape tablet the title and the
 * views stand in a column on the left and the work area fills the right, so
 * the views never jump when someone switches between them. On narrow screens
 * the column comes first, above the work area.
 */
export function Workspace({ side, children }: WorkspaceProps) {
  return (
    <main class="workspace">
      <div class="workspace__side">{side}</div>
      <div class="workspace__main">{children}</div>
    </main>
  );
}
