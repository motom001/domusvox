import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";

export interface Choice {
  readonly value: string;
  readonly label: ComponentChildren;
}

/**
 * A choice list that folds away (see docs/concept/10-interaction): closed, it
 * shows what is chosen; opened, it lists every option as a radio button (one
 * choice) or a checkbox (several choices). Built on details/summary and a
 * fieldset, so keyboard and screen readers work without any script.
 */
export function ChoiceList({
  label,
  summary,
  choices,
  selected,
  multiple = false,
  name,
  onChange,
}: {
  /** The question, e.g. "Is this your house?". */
  label: string;
  /** What is chosen, in words, shown while the list is closed. */
  summary: string;
  choices: readonly Choice[];
  selected: readonly string[];
  multiple?: boolean;
  /** Name of the radio group; needed for one choice. */
  name: string;
  onChange: (selected: string[]) => void;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  return (
    <div class="choice-list">
      <span class="choice-list__label" aria-hidden="true">
        {label}
      </span>
      <details class="choice-list__box" ref={box}>
        <summary>
          <span class="visually-hidden">{label}: </span>
          <span class="choice-list__summary">{summary}</span>
        </summary>
        <fieldset class="choice-list__options">
          <legend class="visually-hidden">{label}</legend>
          {choices.map((choice) => {
            const checked = selected.includes(choice.value);
            return (
              <label key={choice.value} class="choice-list__option">
                <input
                  type={multiple ? "checkbox" : "radio"}
                  name={name}
                  checked={checked}
                  onChange={(event) => {
                    if (multiple) {
                      onChange(
                        event.currentTarget.checked
                          ? [...selected, choice.value]
                          : selected.filter((v) => v !== choice.value),
                      );
                    } else {
                      onChange([choice.value]);
                      // One choice made: fold the list away again, like a drop-down list.
                      if (box.current) box.current.open = false;
                      box.current?.querySelector("summary")?.focus();
                    }
                  }}
                />
                <span>{choice.label}</span>
              </label>
            );
          })}
        </fieldset>
      </details>
    </div>
  );
}
