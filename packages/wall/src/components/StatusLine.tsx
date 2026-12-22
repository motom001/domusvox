import type { StatusSummary } from "@domusvox/core";
import { statusLook, type StatusText } from "../status-text.ts";
import { Icon } from "./Icon.tsx";

/** A mark beside the words, so the state is never told by colour alone. */
export const LOOK_ICONS = { ok: "check", attention: "warning", unknown: "info" } as const;

/**
 * The status line: the state of the home in one glance (use case A1).
 * It is a live region, so screen readers announce changes (use case Z1).
 */
export function StatusLine(props: { summary: StatusSummary; text: StatusText; heading: string }) {
  const { summary, text, heading } = props;
  const look = statusLook(summary);
  return (
    <section class={`status status--${look}`} aria-labelledby="status-heading">
      <h2 id="status-heading" class="visually-hidden">
        {heading}
      </h2>
      <div role="status" class="status__body">
        <Icon name={LOOK_ICONS[look]} />
        <div>
          <p class="status__headline">{text.headline}</p>
          {text.lines.length > 0 && (
            <ul class="status__lines">
              {text.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
