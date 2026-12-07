import { useId, useRef, useState } from "preact/hooks";

/** One suggestion; suggestions with the same `group` stand under one heading. */
export interface Choice {
  readonly id: string;
  readonly text: string;
  readonly group?: string;
}

export interface MultiSelectProps {
  /** The visible label above the search field. */
  readonly label: string;
  readonly placeholder: string;
  /** Everything that can be chosen; the chosen ones are left out of the list. */
  readonly choices: readonly Choice[];
  /** What is chosen, in this order. */
  readonly chosen: readonly Choice[];
  /** Said quietly when the search finds nothing. */
  readonly noMatch: string;
  /** Said quietly under the field when nothing is chosen yet. */
  readonly nothingChosen?: string;
  /** Name of the ✕ button of a chosen entry, e.g. "Take off Socket 1". */
  readonly removeLabel: (text: string) => string;
  readonly onPick: (id: string) => void;
  readonly onRemove: (id: string) => void;
}

function matches(choice: Choice, words: readonly string[]): boolean {
  const text = `${choice.text} ${choice.group ?? ""}`.toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}

/** Suggestions by group, in the order each group first appears. */
function grouped(choices: readonly Choice[]): { name: string; items: Choice[] }[] {
  const groups = new Map<string, Choice[]>();
  for (const choice of choices) {
    const name = choice.group ?? "";
    groups.set(name, [...(groups.get(name) ?? []), choice]);
  }
  return [...groups].map(([name, items]) => ({ name, items }));
}

/**
 * Choose one or more entries from a list, as Ablago's "Mehrfachauswahl" does
 * (#454): a search field with a list of suggestions under it, grouped under
 * headings; the chosen entries stand below the field, each with a small ✕.
 *
 * - Tap or arrow down opens the list; arrow keys walk through it, Enter takes
 *   the active suggestion (else the first), Escape closes only the list.
 * - Focus stays in the field (`aria-activedescendant`); after ✕ it returns to
 *   the field without opening the list.
 */
export function MultiSelect(props: MultiSelectProps) {
  const id = useId();
  const listId = `${id}-list`;
  const field = useRef<HTMLInputElement>(null);
  const quiet = useRef(false);
  const [input, setInput] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const taken = new Set(props.chosen.map((c) => c.id));
  const words = input.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const shown = props.choices.filter((c) => !taken.has(c.id) && matches(c, words));
  const groups = grouped(shown);
  const order = groups.flatMap((g) => g.items);
  const current = active >= 0 && active < order.length ? active : -1;
  const optionId = (i: number) => `${id}-o${String(i)}`;

  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const pick = (choice: Choice) => {
    props.onPick(choice.id);
    setInput("");
    setActive(-1);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (order.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next =
        current < 0
          ? step > 0
            ? 0
            : order.length - 1
          : (current + step + order.length) % order.length;
      setActive(next);
      document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      const choice = order[current] ?? order[0];
      if (open && choice) {
        event.preventDefault();
        pick(choice);
      }
    }
  };

  let index = 0;
  return (
    <div class="multi-select">
      <label class="multi-select__label" for={`${id}-field`}>
        {props.label}
      </label>
      <div
        class="multi-select__box"
        onFocusOut={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close();
        }}
      >
        <svg class="multi-select__lens" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <circle cx="7" cy="7" r="4.5" />
          <line x1="10.5" y1="10.5" x2="14" y2="14" />
        </svg>
        <input
          ref={field}
          id={`${id}-field`}
          class="multi-select__field"
          type="search"
          role="combobox"
          list={undefined}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && current >= 0 ? optionId(current) : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder={props.placeholder}
          value={input}
          onFocus={() => {
            if (!quiet.current) setOpen(true);
          }}
          onClick={() => {
            setOpen(true);
          }}
          onInput={(event) => {
            setInput(event.currentTarget.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={onKey}
        />
        {open && (
          <div id={listId} class="multi-select__list" role="listbox" aria-label={props.label}>
            {order.length === 0 && <p class="note">{props.noMatch}</p>}
            {groups.map((group) => {
              const options = group.items.map((choice) => {
                const i = index++;
                return (
                  <button
                    type="button"
                    tabIndex={-1}
                    key={choice.id}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === current}
                    class={
                      i === current ? "multi-select__option is-active" : "multi-select__option"
                    }
                    onMouseDown={(event) => {
                      event.preventDefault();
                    }}
                    onClick={() => {
                      pick(choice);
                    }}
                  >
                    {choice.text}
                  </button>
                );
              });
              return group.name ? (
                <div
                  key={group.name}
                  role="group"
                  aria-label={group.name}
                  class="multi-select__group"
                >
                  <p class="multi-select__group-title" aria-hidden="true">
                    {group.name}
                  </p>
                  {options}
                </div>
              ) : (
                options
              );
            })}
          </div>
        )}
      </div>
      {props.chosen.length > 0 ? (
        <ul class="multi-select__chosen" aria-label={props.label}>
          {props.chosen.map((choice) => (
            <li key={choice.id}>
              <span>{choice.text}</span>
              <button
                type="button"
                class="multi-select__remove"
                aria-label={props.removeLabel(choice.text)}
                title={props.removeLabel(choice.text)}
                onClick={() => {
                  props.onRemove(choice.id);
                  quiet.current = true;
                  field.current?.focus();
                  quiet.current = false;
                }}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                  <line x1="4" y1="4" x2="12" y2="12" />
                  <line x1="12" y1="4" x2="4" y2="12" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        props.nothingChosen && <p class="note">{props.nothingChosen}</p>
      )}
    </div>
  );
}
