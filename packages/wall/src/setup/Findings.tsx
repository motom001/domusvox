import { checkPlausibility, localize, type Finding, type House } from "@domusvox/core";
import type { Language, MessageKey, Translate } from "../i18n/index.ts";
import { roomNames } from "../room-words.ts";

/** One finding about the outside of the house (#63), as a plain sentence with the numbers. */
export function findingText(t: Translate, language: Language, house: House, f: Finding): string {
  // Rooms with the same name say which one is meant (#62).
  const roomName = roomNames(house, language, t);
  const number = (n: number) => n.toLocaleString(language, { maximumFractionDigits: 1 });
  const floor = house.building.floors.find((x) => x.id === f.floorId);
  return t(`setup.finding.${f.code}` as MessageKey, {
    floor: floor ? localize(floor.name, language) : f.floorId,
    room: roomName(f.roomId),
    rooms: number(f.rooms),
    house: number(f.house),
    facing: f.facing ? t(`compass.${f.facing}` as MessageKey) : "",
  });
}

/** What does not fit yet (#63), one plain sentence each with the numbers. */
export function findingTexts(t: Translate, language: Language, house: House): string[] {
  return checkPlausibility(house).map((f) => findingText(t, language, house, f));
}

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
  const findings = findingTexts(t, language, house);
  if (findings.length === 0) return null;
  return (
    <section class="setup__findings" aria-labelledby="setup-findings">
      <h3 id="setup-findings">{t("setup.findingsHeading")}</h3>
      <ul>
        {findings.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>
    </section>
  );
}
