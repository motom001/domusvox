import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";

/** What a column is sorted by: a text or a number; empty values go last. */
export type SortValue = string | number | undefined;

export type SortDirection = "ascending" | "descending";

export interface TableSort<R> {
  readonly key: string | undefined;
  readonly direction: SortDirection;
  /** Sorts by this column; a second click turns the direction round. */
  readonly toggle: (key: string) => void;
  /** The rows in the chosen order; the original order while no column is chosen. */
  readonly apply: <T extends R>(rows: readonly T[]) => T[];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Compares two cell values: numbers by size, texts as people read them (2 before 10), empty last. */
export function compareValues(a: SortValue, b: SortValue): number {
  const emptyA = a === undefined || a === "";
  const emptyB = b === undefined || b === "";
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
}

/**
 * Sorting for any table (07-guidelines, "Tables"): give each sortable column
 * a function that reads its value from a row. The table keeps its own rows
 * and markup; it only asks `apply` for the order and puts a SortHeader in
 * each sortable column head.
 */
export function useTableSort<R>(
  columns: Readonly<Record<string, (row: R) => SortValue>>,
  initial?: { readonly key: string; readonly direction?: SortDirection },
): TableSort<R> {
  const [key, setKey] = useState<string | undefined>(initial?.key);
  const [direction, setDirection] = useState<SortDirection>(initial?.direction ?? "ascending");
  return {
    key,
    direction,
    toggle: (next) => {
      if (next === key) setDirection(direction === "ascending" ? "descending" : "ascending");
      else {
        setKey(next);
        setDirection("ascending");
      }
    },
    apply: <T extends R>(rows: readonly T[]): T[] => {
      const read = key ? columns[key] : undefined;
      if (!read) return [...rows];
      const sign = direction === "ascending" ? 1 : -1;
      return rows
        .map((row, index) => ({ row, index, value: read(row) }))
        .sort((a, b) => {
          const empty = (v: SortValue) => v === undefined || v === "";
          // Empty cells stay at the end in both directions.
          if (empty(a.value) !== empty(b.value)) return empty(a.value) ? 1 : -1;
          return sign * compareValues(a.value, b.value) || a.index - b.index;
        })
        .map((x) => x.row);
    },
  };
}

/** A column head that sorts its table: the whole head is the button, the arrow shows the direction. */
export function SortHeader<R>({
  sort,
  column,
  t,
  children,
}: {
  readonly sort: TableSort<R>;
  readonly column: string;
  readonly t: Translate;
  readonly children: ComponentChildren;
}) {
  const active = sort.key === column;
  return (
    <th scope="col" aria-sort={active ? sort.direction : undefined}>
      <button
        type="button"
        class="sort-header"
        title={t("table.sortBy")}
        onClick={() => {
          sort.toggle(column);
        }}
      >
        {children}
        <span
          class={active ? "sort-header__arrow sort-header__arrow--on" : "sort-header__arrow"}
          aria-hidden="true"
        >
          {active ? (sort.direction === "ascending" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );
}

/** Rows whose text contains every word typed, in any order and case. */
export function matchesFilter(text: string, filter: string): boolean {
  const words = filter.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const haystack = text.toLocaleLowerCase();
  return words.every((w) => haystack.includes(w));
}

/** Long tables get a filter above them; shorter ones do not need one. */
export const FILTER_FROM_ROWS = 10;

/** The filter field above a long table, with how many rows it shows right next to it. */
export function TableFilter({
  value,
  onInput,
  shown,
  total,
  t,
}: {
  readonly value: string;
  readonly onInput: (value: string) => void;
  readonly shown: number;
  readonly total: number;
  readonly t: Translate;
}) {
  return (
    <div class="table-filter">
      <input
        type="search"
        value={value}
        placeholder={t("table.filter")}
        aria-label={t("table.filter")}
        onInput={(e) => {
          onInput(e.currentTarget.value);
        }}
      />
      <span class="form-hint" role="status">
        {t("table.shown", { shown, total })}
      </span>
    </div>
  );
}
