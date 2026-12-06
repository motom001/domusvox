import type { House } from "@domusvox/core";
import { planFromPlaces, takeOverPlaces } from "@domusvox/homey";
import type { HubStatus } from "@domusvox/hub";
import { useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";

/**
 * Smart home first (#366): the floors and rooms a connected system already
 * knows, offered to take over. Rooms get a typical size and stand in a row;
 * the floor plan puts them in place. Nothing changes without the tap.
 */
export function TakeOverPlaces({
  status,
  house,
  t,
  onTakeOver,
}: {
  readonly status: HubStatus;
  readonly house: House;
  readonly t: Translate;
  readonly onTakeOver: (house: House) => void;
}) {
  const [done, setDone] = useState<number | undefined>();
  const source = status.sources.find(
    (s) => s.connected && status.places?.some((p) => p.source === s.id),
  );
  if (done !== undefined) {
    return (
      <p role="status" class="note">
        {t("smart.places.done", { count: done })}{" "}
        <a href="./plan-editor.html">{t("smart.places.toPlan")}</a>
      </p>
    );
  }
  if (!source) return null;
  const places = (status.places ?? []).filter((p) => p.source === source.id);
  const plan = planFromPlaces(places, t("smart.places.ground"));
  const result = takeOverPlaces(house, plan);
  if (result.added === 0) return null;
  const rooms = plan.floors.reduce((n, f) => n + f.rooms.length, 0);
  return (
    <section class="smart-home__places" aria-labelledby="smart-places">
      <h2 id="smart-places">{t("smart.places.title", { source: source.name })}</h2>
      <p>{t("smart.places.found", { source: source.name, floors: plan.floors.length, rooms })}</p>
      <ul>
        {plan.floors.map((floor) => (
          <li key={floor.level}>
            <strong>{floor.name}</strong>: {floor.rooms.map((r) => r.name).join(", ")}
          </li>
        ))}
      </ul>
      {plan.outside.length > 0 && (
        <p class="note">{t("smart.places.outside", { names: plan.outside.join(", ") })}</p>
      )}
      <p class="note">{t("smart.places.sizes")}</p>
      <div class="smart-home__actions">
        <button
          type="button"
          class="toggle"
          onClick={() => {
            onTakeOver(result.house);
            setDone(result.added);
          }}
        >
          {t("smart.places.take", { count: result.added })}
        </button>
      </div>
    </section>
  );
}
