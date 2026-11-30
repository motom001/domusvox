import type { Point, RoomPlanImport } from "@domusvox/roomplan";
import type { Language, Translate } from "../i18n/index.ts";

const MARGIN = 0.4;
/** Room types that RoomPlan recognises (CapturedRoom.Section.Label), plus Polycam's office. */
const LABELS = ["bathroom", "bedroom", "diningRoom", "kitchen", "livingRoom", "office"] as const;
const isKnownLabel = (label: string): label is (typeof LABELS)[number] =>
  (LABELS as readonly string[]).includes(label);
const pts = (points: readonly Point[]) => points.map((p) => `${p.x},${p.y}`).join(" ");

/**
 * Floor plan preview of an imported scan. Shown only on this device. The text
 * below the drawing gives the same information for screen readers.
 */
export function ScanPlan({
  scan,
  t,
  language,
}: {
  scan: RoomPlanImport;
  t: Translate;
  language: Language;
}) {
  const number = (value: number) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(value);
  return (
    <section class="scan__plan" aria-labelledby="scan-plan">
      <h2 id="scan-plan">{t("scan.planHeading")}</h2>
      <svg
        viewBox={`${-MARGIN} ${-MARGIN} ${scan.width + 2 * MARGIN} ${scan.depth + 2 * MARGIN}`}
        aria-hidden="true"
        class="scan__svg"
      >
        {scan.rooms.map((room) => (
          <g key={room.id}>
            <polygon points={pts(room.outline)} class="scan__room" />
            {room.objects.map((o) => (
              <polygon key={o.id} points={pts(o.footprint)} class="scan__object" />
            ))}
            {room.walls.map((w) => (
              <line
                key={w.id}
                x1={w.start.x}
                y1={w.start.y}
                x2={w.end.x}
                y2={w.end.y}
                class="scan__wall"
              />
            ))}
            {room.openings.map((o) => (
              <line
                key={o.id}
                x1={o.start.x}
                y1={o.start.y}
                x2={o.end.x}
                y2={o.end.y}
                class={`scan__opening scan__opening--${o.kind}`}
              />
            ))}
          </g>
        ))}
      </svg>
      <p class="scan__legend">{t("scan.legend")}</p>
      <ul>
        {scan.rooms.map((room) => (
          <li key={room.id}>
            {room.label && isKnownLabel(room.label) && `${t(`scan.label.${room.label}`)}: `}
            {t("scan.roomSummary", {
              area: number(room.area),
              height: number(room.height),
              corners: room.outline.length,
            })}
            {!room.outlineClosed && ` ${t("scan.outlineEstimated")}`}
          </li>
        ))}
      </ul>
    </section>
  );
}
