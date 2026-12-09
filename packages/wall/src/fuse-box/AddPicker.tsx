import { usualWidth, type ModuleKind } from "@domusvox/core";
import { useEffect, useRef } from "preact/hooks";
import type { MessageKey, Translate } from "../i18n/index.ts";
import { kindGroup } from "./group.ts";
import { kindName } from "./texts.ts";

/** The parts to choose from at a "+", in four groups as one thinks of them in front of the box. */
export const PICK_GROUPS: readonly {
  readonly id: "protect" | "control" | "supply" | "bus";
  readonly kinds: readonly ModuleKind[];
}[] = [
  { id: "protect", kinds: ["mcb", "rcd", "rcbo", "afdd", "fuse", "surge", "voltage_monitor"] },
  {
    id: "control",
    kinds: [
      "main_switch",
      "distribution_block",
      "meter",
      "contactor",
      "impulse_relay",
      "staircase_timer",
      "time_switch",
      "dimmer",
    ],
  },
  {
    id: "supply",
    kinds: [
      "transformer",
      "power_supply",
      "din_socket",
      "transfer_switch",
      "ups",
      "terminals",
      "busbar",
      "other",
      "blank",
    ],
  },
  { id: "bus", kinds: ["actuator", "bus_power_supply", "bus_gateway", "input_module"] },
];

/**
 * "What goes here?" (#654): a tap on the "+" in the box, or on "Add to the
 * right" at a part, opens this choice. Each part says in a few words what it
 * does and how many places it takes; one that does not fit the free places is
 * shown but cannot be chosen.
 */
export function AddPicker({
  row,
  free,
  t,
  onPick,
  onClose,
}: {
  /** The row as a person counts it, from 1. */
  readonly row: number;
  /** Free places from here to the next part or the end of the row. */
  readonly free: number;
  readonly t: Translate;
  readonly onPick: (kind: ModuleKind) => void;
  readonly onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (box && typeof box.showModal === "function" && !box.open) box.showModal();
    box?.querySelector<HTMLButtonElement>(".add-picker__item:not(:disabled)")?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      class="add-picker"
      aria-labelledby="add-picker-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div class="add-picker__head">
        <div>
          <h2 id="add-picker-title">{t("fuse.pick.title")}</h2>
          <p>{t("fuse.pick.free", { row, count: free })}</p>
        </div>
        <button type="button" onClick={onClose}>
          {t("fuse.close")}
        </button>
      </div>
      {PICK_GROUPS.map((group) => (
        <section key={group.id} aria-labelledby={`add-picker-${group.id}`}>
          <h3 id={`add-picker-${group.id}`}>{t(`fuse.pick.${group.id}` as MessageKey)}</h3>
          <div class="add-picker__grid">
            {group.kinds.map((kind) => {
              const width = usualWidth(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  class="add-picker__item"
                  data-group={kindGroup(kind)}
                  disabled={width > free}
                  onClick={() => {
                    onPick(kind);
                  }}
                >
                  <span class="add-picker__name">
                    <span class="part-card__dot" aria-hidden="true" />
                    {kindName(kind, t)}
                    <span class="add-picker__width">{t("fuse.pick.width", { count: width })}</span>
                  </span>
                  <span class="add-picker__does">{t(`fuse.does.${kind}` as MessageKey)}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </dialog>
  );
}
