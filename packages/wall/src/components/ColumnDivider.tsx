import { useLayoutEffect, useRef, useState } from "preact/hooks";

/** Bounds of a column width in rem. */
export interface ColumnBounds {
  readonly initial: number;
  readonly min: number;
  readonly max: number;
}

function clampTo(bounds: ColumnBounds, rem: number): number {
  return Math.min(bounds.max, Math.max(bounds.min, Math.round(rem)));
}

function remInPx(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

/**
 * The width of a list column in rem, remembered on this device under `key`.
 * The list sits between the views and the chosen item (three columns, as in
 * Ablago's "bereiche.tsx" #23): its right edge moves, so the list and the
 * chosen item share the room between them.
 */
export function useColumnWidth(
  key: string,
  bounds: ColumnBounds,
): readonly [number, (rem: number) => void] {
  const [width, setWidth] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      const n = Number(raw);
      return raw !== null && Number.isFinite(n) ? clampTo(bounds, n) : bounds.initial;
    } catch {
      return bounds.initial;
    }
  });
  useLayoutEffect(() => {
    try {
      localStorage.setItem(key, String(width));
    } catch {
      // Not kept; the width holds for this visit.
    }
  }, [key, width]);
  return [
    width,
    (rem: number) => {
      setWidth(clampTo(bounds, rem));
    },
  ];
}

export interface ColumnDividerProps {
  /** What the divider sizes, e.g. "Width of the list". */
  readonly label: string;
  /** "{width} of {max}" for screen readers. */
  readonly valueText: string;
  readonly hint: string;
  readonly width: number;
  readonly bounds: ColumnBounds;
  readonly onWidth: (rem: number) => void;
}

/**
 * The divider between the list and the chosen item: the same line and grip as
 * the one beside the views (Workspace), moved by dragging or with the arrow
 * keys (WAI-ARIA window splitter). Home and End go to the narrowest and the
 * widest list; Enter returns to the usual width. Hidden on narrow screens,
 * where the columns stand one below the other.
 */
export function ColumnDivider({
  label,
  valueText,
  hint,
  width,
  bounds,
  onWidth,
}: ColumnDividerProps) {
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  // A focusable separator is the WAI-ARIA window splitter, an interactive widget.
  /* eslint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */
  return (
    <div
      class="workspace__divider column-divider"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={bounds.min}
      aria-valuemax={bounds.max}
      aria-valuetext={valueText}
      tabIndex={0}
      title={hint}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") onWidth(width - 1);
        else if (event.key === "ArrowRight") onWidth(width + 1);
        else if (event.key === "Home") onWidth(bounds.min);
        else if (event.key === "End") onWidth(bounds.max);
        else if (event.key === "Enter" || event.key === " ") onWidth(bounds.initial);
        else return;
        event.preventDefault();
      }}
      onPointerDown={(event) => {
        drag.current = { startX: event.clientX, startWidth: width };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start) return;
        onWidth(start.startWidth + (event.clientX - start.startX) / remInPx());
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <span class="workspace__grip" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="16" height="16" focusable="false">
          <path
            d="M5.5 4v8M10.5 4v8"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
          />
        </svg>
      </span>
    </div>
  );
  /* eslint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */
}
