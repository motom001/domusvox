import type { ComponentChildren } from "preact";

/** The four tones of a result, as in Ablago (#272). */
export type ResultTone = "good" | "info" | "warn" | "bad";

/**
 * What a button did or is doing, as a soft row right below it (Ablago's
 * "Ergebnis"). It is a polite live region and stays in the page when empty,
 * so screen readers hear each new result.
 */
export function Result({
  tone,
  children,
}: {
  readonly tone: ResultTone;
  readonly children?: ComponentChildren;
}) {
  return (
    <p role="status" aria-live="polite" class={`result result--${tone}`}>
      {children}
    </p>
  );
}
