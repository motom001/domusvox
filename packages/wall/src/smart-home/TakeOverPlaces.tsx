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
  const names = plan.floors.flatMap((f) => f.rooms.map((r) => r.name));
  return (
    <section class="smart-home__step smart-home__places" aria-labelledby="smart-places">
      <div>
        <h2 id="smart-places">{t("smart.places.title", { source: source.name })}</h2>
        <p>{t("smart.places.found", { source: source.name, floors: plan.floors.length, rooms })}</p>
        <p class="form-hint">
          {names.join(", ")}
          {plan.outside.length > 0
            ? ` · ${t("smart.places.outside", { names: plan.outside.join(", ") })}`
            : ""}{" "}
          {t("smart.places.sizes")}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          onTakeOver(result.house);
          setDone(result.added);
        }}
      >
        {t("smart.places.take", { count: result.added })}
      </button>
    </section>
  );
}
