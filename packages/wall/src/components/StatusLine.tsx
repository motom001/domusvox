import type { StatusSummary } from "@domusvox/core";
import type { StatusText } from "../status-text.ts";
import { Icon } from "./Icon.tsx";

/**
 * The status line: the state of the home in one glance (use case A1).
 * It is a live region, so screen readers announce changes (use case Z1).
 */
export function StatusLine(props: {
  summary: StatusSummary;
  text: StatusText;
  heading: string;
}) {
  const { summary, text, heading } = props;
  return (
    <section
      class={`status status--${summary.level}`}
      aria-labelledby="status-heading"
    >
      <h2 id="status-heading" class="visually-hidden">
        {heading}
      </h2>
      <div role="status" class="status__body">
        <Icon name={summary.level === "ok" ? "check" : "warning"} />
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
