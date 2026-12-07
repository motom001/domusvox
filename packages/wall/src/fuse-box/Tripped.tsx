import type { MessageKey, Translate } from "../i18n/index.ts";

const STEPS: readonly MessageKey[] = [
  "fuse.tripped.step.find",
  "fuse.tripped.step.unplug",
  "fuse.tripped.step.on",
  "fuse.tripped.step.again",
  "fuse.tripped.step.back",
];

const CALL: readonly MessageKey[] = [
  "fuse.tripped.call.again",
  "fuse.tripped.call.smell",
  "fuse.tripped.call.water",
  "fuse.tripped.call.all",
];

/**
 * "No power in a room?" (#461): a calm help, one step after the other, for
 * when a breaker or the RCD has tripped: find the lever that is down, unplug,
 * switch back on, and when to call an electrician instead. Folded away until
 * asked for; open in Home, where people come when the power is gone.
 */
export function Tripped({ t, open = false }: { readonly t: Translate; readonly open?: boolean }) {
  return (
    <details class="fuse-box__recognize fuse-box__tripped" open={open}>
      <summary>{t("fuse.tripped.title")}</summary>
      <p>{t("fuse.tripped.intro")}</p>
      <ol class="fuse-box__tripped-steps">
        {STEPS.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
      <h3>{t("fuse.tripped.callTitle")}</h3>
      <ul>
        {CALL.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ul>
      <p class="note">{t("fuse.recognize.safety")}</p>
    </details>
  );
}
