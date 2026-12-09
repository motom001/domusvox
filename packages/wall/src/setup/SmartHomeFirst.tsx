import type { AddressMatch, GeoPoint } from "@domusvox/core";
import {
  findSmartHomes,
  smartHomeLocation,
  sourceSetups,
  type FoundSmartHome as Found,
  type SourceSetupView,
} from "@domusvox/hub";
import { useEffect, useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";

/** Where a found system answers, as the Smart home page takes it: host and port. */
export function foundAddress(found: Found): string {
  return `${found.host}:${found.port}`;
}

/** The id of a found system on the Smart home page. */
const SOURCE_ID: Record<Found["system"], string> = {
  homey: "homey",
  "home-assistant": "homeassistant",
};

/** The Smart home page, opened to connect a system; with its address filled in when it was found. */
export function connectLink(system: Found["system"], found?: Found): string {
  if (!found) return "./smart-home.html";
  const query = new URLSearchParams({ connect: SOURCE_ID[system], address: foundAddress(found) });
  return `./smart-home.html?${query.toString()}`;
}

type Suggestion =
  | { readonly state: "idle" | "asking" | "none" | "failed" }
  | { readonly state: "found"; readonly match: AddressMatch };

/**
 * Smart home first (#366). With a DomusVox server, the address step starts
 * with "Do you already have a smart home?": the server looks in the home
 * network, and a Homey or Home Assistant it finds is named with its address.
 * Once one is connected and knows where the house is, its location suggests
 * the address: looked up at OpenStreetMap only after the tap, and taken only
 * after a second one. Without a server part nothing shows and the address
 * comes first as before.
 */
export function SmartHomeFirst({
  t,
  lookUp,
  onChoose,
}: {
  readonly t: Translate;
  /** The address at a position (OpenStreetMap); undefined when there is none. */
  readonly lookUp: (location: GeoPoint) => Promise<AddressMatch | undefined>;
  /** The suggested address was confirmed. */
  readonly onChoose: (match: AddressMatch) => void;
}) {
  // undefined while asking, null without a server part.
  const [setups, setSetups] = useState<readonly SourceSetupView[] | null | undefined>(undefined);
  const [found, setFound] = useState<readonly Found[] | undefined>(undefined);
  const [later, setLater] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion>({ state: "idle" });
  useEffect(() => {
    let gone = false;
    void sourceSetups({ base: "." }).then((list) => {
      if (!gone) setSetups(list ?? null);
    });
    void findSmartHomes({ base: "." }).then((list) => {
      if (!gone) setFound(list);
    });
    return () => {
      gone = true;
    };
  }, []);
  if (later || setups === null) return null;
  if (setups === undefined) {
    return (
      <p class="setup__hint" role="status">
        {t("setup.found.searching")}
      </p>
    );
  }

  const known = smartHomeLocation(setups);
  if (known) {
    const ask = () => {
      setSuggestion({ state: "asking" });
      lookUp(known.location)
        .then((match) => {
          setSuggestion(match ? { state: "found", match } : { state: "none" });
        })
        .catch(() => {
          setSuggestion({ state: "failed" });
        });
    };
    return (
      <section class="setup__found" aria-labelledby="setup-place">
        <h3 id="setup-place">{t("setup.place.title", { name: known.name })}</h3>
        {suggestion.state === "found" ? (
          <>
            <p>{t("setup.place.found", { name: known.name, address: suggestion.match.label })}</p>
            <div class="setup__actions">
              <button
                type="button"
                class="primary"
                onClick={() => {
                  onChoose(suggestion.match);
                  setLater(true);
                }}
              >
                {t("setup.place.use")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLater(true);
                }}
              >
                {t("setup.place.own")}
              </button>
            </div>
          </>
        ) : (
          <>
            <p>{t("setup.place.intro", { name: known.name })}</p>
            <div class="setup__actions">
              <button
                type="button"
                class="primary"
                disabled={suggestion.state === "asking"}
                aria-busy={suggestion.state === "asking"}
                onClick={ask}
              >
                {t("setup.place.ask")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLater(true);
                }}
              >
                {t("setup.place.own")}
              </button>
            </div>
          </>
        )}
        <div role="status" class="setup__status setup__status--here">
          {suggestion.state === "asking" && (
            <p class="result result--info">{t("setup.place.asking")}</p>
          )}
          {suggestion.state === "none" && (
            <p class="result result--warn">{t("setup.place.none")}</p>
          )}
          {suggestion.state === "failed" && (
            <p class="result result--warn">{t("setup.place.failed")}</p>
          )}
        </div>
      </section>
    );
  }
  // Connected, but the system keeps no location: the address comes first.
  if (setups.some((s) => s.status?.connected)) return null;

  const homey = found?.find((item) => item.system === "homey");
  const assistant = found?.find((item) => item.system === "home-assistant");
  return (
    <section class="setup__found" aria-labelledby="setup-found">
      <h3 id="setup-found">{t("setup.first.title")}</h3>
      <p>{t("setup.first.intro")}</p>
      {found === undefined && (
        <p class="setup__hint" role="status">
          {t("setup.found.searching")}
        </p>
      )}
      {homey && <p>{t("setup.found.homey", { name: homey.name, address: foundAddress(homey) })}</p>}
      {assistant && (
        <p>
          {t("setup.found.homeAssistant", {
            name: assistant.name,
            address: assistant.url ?? foundAddress(assistant),
          })}
        </p>
      )}
      <div class="setup__actions">
        <a class="secondary" href={connectLink("homey", homey)}>
          {t("setup.first.homey")}
        </a>
        <a class="secondary" href={connectLink("home-assistant", assistant)}>
          {t("setup.first.homeAssistant")}
        </a>
        <button
          type="button"
          onClick={() => {
            setLater(true);
          }}
        >
          {t("setup.first.skip")}
        </button>
      </div>
    </section>
  );
}
