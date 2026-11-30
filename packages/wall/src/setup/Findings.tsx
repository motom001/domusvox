import { checkPlausibility, localize, type House } from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";

/**
 * Hints when the rooms do not fit the outside of the house (#63), in plain
 * words with the numbers. Shows nothing while everything fits or no rooms
 * exist yet.
 */
export function Findings({
  t,
  language,
  house,
}: {
  t: Translate;
  language: Language;
  house: House;
}) {
  const findings = checkPlausibility(house);
  if (findings.length === 0) return null;
  const number = (n: number) => n.toLocaleString(language, { maximumFractionDigits: 1 });
  return (
    <section class="setup__findings" aria-labelledby="setup-findings">
      <h3 id="setup-findings">{t("setup.findingsHeading")}</h3>
      <ul>
        {findings.map((f, i) => {
          const floor = house.building.floors.find((x) => x.id === f.floorId);
          const room = house.apartment.rooms.find((r) => r.id === f.roomId);
          return (
            <li key={i}>
              {t(`setup.finding.${f.code}` as MessageKey, {
                floor: floor ? localize(floor.name, language) : f.floorId,
                room: room ? localize(room.name, language) : "",
                rooms: number(f.rooms),
                house: number(f.house),
                facing: f.facing ? t(`compass.${f.facing}` as MessageKey) : "",
              })}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
