import {
  BUSBAR_KINDS,
  LINE_PHASES,
  busbarPhases,
  electricalOf,
  phaseCount,
  type BoardModule,
  type BoardRow,
  type DistributionBoard,
  type House,
  type Phase,
} from "@domusvox/core";
import type { MessageKey, Translate } from "../i18n/index.ts";

/** The choices for one or two phases. */
const SINGLE: readonly Phase[] = ["L1", "L2", "L3"];
const DOUBLE: readonly Phase[] = ["L1L2", "L2L3", "L1L3"];

/** Whether the house has three phases, so phases are worth noting at all. */
export function isThreePhase(house: House): boolean {
  return electricalOf(house).boards.some((b) => b.supply?.phases === 3);
}

const phaseName = (p: Phase, t: Translate) => t(`fuse.more.phase.${p}` as MessageKey);

/**
 * The phase of a part, offered after its poles (#708 follow-up): one phase to
 * choose for one pole or 1 + N, two for a two-pole breaker, none for three or
 * four poles (they take L1, L2, L3). A breaker on the comb busbar of its row
 * takes its phase from there unless one is entered; the busbar itself is set
 * here as well, for the whole row.
 */
export function PhaseFields({
  house,
  module,
  t,
  onChange,
  onBoard,
}: {
  readonly house: House;
  readonly module: BoardModule;
  readonly t: Translate;
  readonly onChange: (phase: Phase | undefined) => void;
  readonly onBoard?: (board: DistributionBoard) => void;
}) {
  if (!isThreePhase(house) && module.phase === undefined) return null;
  const count = phaseCount(module);
  const board = electricalOf(house).boards.find((b) => b.id === module.boardId);
  const row = board?.rows[module.row];
  const onBusbar = BUSBAR_KINDS.has(module.kind);
  const auto = busbarPhases(house, module);
  const autoText = auto ? auto.join(", ") : "";
  const choices = count === 2 ? DOUBLE : SINGLE;
  // A value entered before that does not fit the poles stays choosable.
  const options =
    module.phase && !choices.includes(module.phase) ? [...choices, module.phase] : choices;
  const hintId = `${module.id}-phase-hint`;
  return (
    <>
      {count === 3 && module.phase === undefined ? (
        <p class="fuse-box__field">
          {t("fuse.more.phase")}
          <span class="fuse-box__phase-fixed">
            <PhaseTag phases={["L1", "L2", "L3"]} />
            <span class="form-hint">{t("fuse.phase.fromPoles")}</span>
          </span>
        </p>
      ) : (
        <label class="fuse-box__field">
          {t("fuse.more.phase")}
          <select
            value={module.phase ?? ""}
            onChange={(e) => {
              onChange((e.currentTarget.value || undefined) as Phase | undefined);
            }}
          >
            <option value="">
              {auto ? t("fuse.phase.auto", { phase: autoText }) : t("fuse.unknown")}
            </option>
            {options.map((p) => (
              <option key={p} value={p}>
                {phaseName(p, t)}
              </option>
            ))}
          </select>
        </label>
      )}
      {onBusbar && board && row && onBoard && (
        <label class="fuse-box__field fuse-box__field--wide">
          {t("fuse.phase.busbar", { row: module.row + 1 })}
          <select
            value={row.phaseBusbar ?? ""}
            aria-describedby={hintId}
            onChange={(e) => {
              const start = (e.currentTarget.value || undefined) as BoardRow["phaseBusbar"];
              const rows = board.rows.map((r, i) => {
                if (i !== module.row) return r;
                const rest = Object.fromEntries(
                  Object.entries(r).filter(([k]) => k !== "phaseBusbar"),
                ) as unknown as BoardRow;
                return start ? { ...rest, phaseBusbar: start } : rest;
              });
              onBoard({ ...board, rows });
            }}
          >
            <option value="">{t("fuse.phase.noBusbar")}</option>
            {LINE_PHASES.map((p) => (
              <option key={p} value={p}>
                {t("fuse.phase.busbarFrom", { phase: p })}
              </option>
            ))}
          </select>
          <span id={hintId} class="form-hint">
            {t("fuse.phase.autoHint")}
          </span>
        </label>
      )}
    </>
  );
}

/** L1, L2, L3 as small marks in the colours of the wires: brown, black, grey. */
export function PhaseTag({ phases }: { readonly phases: readonly string[] }) {
  return (
    <span class="fuse-box__phases">
      {phases.map((p) => (
        <span key={p} class={`fuse-box__phase fuse-box__phase--${p.toLowerCase()}`}>
          {p}
        </span>
      ))}
    </span>
  );
}
