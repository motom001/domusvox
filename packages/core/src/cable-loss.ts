/**
 * A rough check of a cable's voltage drop and power loss (#496): copper,
 * resistive load, the cable's length one way. A guide value for planning,
 * not the dimensioning a qualified electrician does (DIN VDE 0100-520 also
 * weighs installation method, temperature and protection).
 */
import { CROSS_SECTIONS, type Cable } from "./electrical.ts";

/** Copper's resistivity in Ω·mm²/m at 20 °C. */
export const COPPER_RESISTIVITY = 0.0178;
/** The usual limit for the voltage drop of a final circuit, in percent. */
export const USUAL_DROP_LIMIT = 3;
/** Nominal voltages: phase to neutral and between phases. */
const VOLTAGE = { 1: 230, 3: 400 } as const;

export type Phases = 1 | 3;

export interface CableLoss {
  readonly phases: Phases;
  /** Amperes in each phase conductor. */
  readonly current: number;
  readonly dropVolts: number;
  readonly dropPercent: number;
  /** Watts turned into heat in the cable. */
  readonly lossWatts: number;
}

/** Three-phase where the cable has five cores (L1, L2, L3, N, PE), else single-phase. */
export const phasesOf = (cable: Pick<Cable, "cores">): Phases => (cable.cores >= 5 ? 3 : 1);

/** The loss of `power` watts through `length` metres of `crossSection` mm² copper. */
export function cableLoss(
  crossSection: number,
  length: number,
  power: number,
  phases: Phases,
): CableLoss {
  const voltage = VOLTAGE[phases];
  const resistance = (COPPER_RESISTIVITY * length) / crossSection; // one conductor
  if (phases === 3) {
    const current = power / (Math.sqrt(3) * voltage);
    const dropVolts = Math.sqrt(3) * current * resistance;
    return {
      phases,
      current,
      dropVolts,
      dropPercent: (dropVolts / voltage) * 100,
      lossWatts: 3 * current ** 2 * resistance,
    };
  }
  const current = power / voltage;
  const dropVolts = 2 * current * resistance; // there and back
  return {
    phases,
    current,
    dropVolts,
    dropPercent: (dropVolts / voltage) * 100,
    lossWatts: 2 * current ** 2 * resistance,
  };
}

export interface CableAdvice {
  readonly loss: CableLoss;
  /** Whether the drop stays within the usual limit. */
  readonly fine: boolean;
  /** The next cross-section that would keep within it, if this one does not. */
  readonly better?: { readonly crossSection: number; readonly loss: CableLoss };
}

/**
 * The rough check for a circuit's cable and load, or undefined while length
 * or load is not known.
 */
export function cableAdvice(
  cable: Cable | undefined,
  power: number | undefined,
): CableAdvice | undefined {
  if (!cable?.length || !power || power <= 0) return undefined;
  const phases = phasesOf(cable);
  const loss = cableLoss(cable.crossSection, cable.length, power, phases);
  const fine = loss.dropPercent <= USUAL_DROP_LIMIT;
  if (fine) return { loss, fine };
  const size = CROSS_SECTIONS.find(
    (s) =>
      s > cable.crossSection &&
      cableLoss(s, cable.length ?? 0, power, phases).dropPercent <= USUAL_DROP_LIMIT,
  );
  return size
    ? {
        loss,
        fine,
        better: { crossSection: size, loss: cableLoss(size, cable.length, power, phases) },
      }
    : { loss, fine };
}
