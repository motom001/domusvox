import type { AddressMatch, GeoPoint } from "@domusvox/core";
import {
  findSmartHomes,
  smartHomeLocation,
  sourceSetups,
  type FoundSmartHome as Found,
  type SourceSetupView,
} from "@domusvox/hub";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";
import { smartHomeOf } from "../smart-home/connection.ts";
import { SourceCard } from "../smart-home/SourcesPanel.tsx";

/** Where a found system answers, as the Smart home page takes it: host and port. */
export function foundAddress(found: Found): string {
  return `${found.host}:${found.port}`;
}

/** The id of a found system among the systems the server can connect. */
const SOURCE_ID: Record<Found["system"], string> = {
  homey: "homey",
  "home-assistant": "homeassistant",
};

/**
 * Where a found Homey's API keys are made: in its own web app in the home
 * network, and the same page through my.homey.app (#366).
 */
export function homeyKeysPages(
  found: Found,
): { readonly local: string; readonly cloud: string } | undefined {
  if (found.system !== "homey" || !found.id || !/^[0-9a-f]{24}$/u.test(found.id)) return undefined;
  const page = `homeys/${found.id}/settings/system/api-keys`;
  return {
    local: `http://${found.host}:${found.port}/web/${page}`,
    cloud: `https://my.homey.app/${page}`,
  };
}

type Suggestion =
  | { readonly state: "idle" | "asking" | "none" | "failed" }
  | { readonly state: "found"; readonly match: AddressMatch };

/**
 * Smart home first (#366). With a DomusVox server, the address step starts
 * with "Do you already have a smart home?". A Homey or Home Assistant the
 * server finds in the home network is named, and it is connected right here:
 * address filled in, only the key is asked. Once connected, its location
 * suggests the address: looked up at OpenStreetMap (named before), and taken
 * only after a tap. Without a server part nothing shows and the address comes
 * first as before.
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
  const home = useMemo(smartHomeOf, []);
  // undefined while asking, null without a server part.
  const [setups, setSetups] = useState<readonly SourceSetupView[] | null | undefined>(undefined);
  const [found, setFound] = useState<readonly Found[] | undefined>(undefined);
  const [later, setLater] = useState(false);
  /** The system whose form is open here. */
  const [connecting, setConnecting] = useState<string | undefined>(undefined);
  /** Connected here just now: the address is looked up at once, as the form said. */
  const [justConnected, setJustConnected] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion>({ state: "idle" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let gone = false;
    void sourceSetups({ base: ".", home }).then((list) => {
      if (!gone) setSetups(list ?? null);
    });
    return () => {
      gone = true;
    };
  }, [home, round]);
  useEffect(() => {
    let gone = false;
    void findSmartHomes({ base: "." }).then((list) => {
      if (!gone) setFound(list);
    });
    return () => {
      gone = true;
    };
  }, []);

  const known = smartHomeLocation(setups ?? undefined);
  const ask = (location: GeoPoint) => {
    setSuggestion({ state: "asking" });
    lookUp(location)
      .then((match) => {
        setSuggestion(match ? { state: "found", match } : { state: "none" });
      })
      .catch(() => {
        setSuggestion({ state: "failed" });
      });
  };
  useEffect(() => {
    if (justConnected && known && suggestion.state === "idle") ask(known.location);
    // Only when a connection here brought a location.
  }, [justConnected, known?.location.lat, known?.location.lon]);

  if (later || setups === null) return null;
  if (setups === undefined) {
    return (
      <p class="setup__hint" role="status">
        {t("setup.found.searching")}
      </p>
    );
  }

  if (known) {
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
                onClick={() => {
                  ask(known.location);
                }}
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
  const connected = setups.find((s) => s.status?.connected);
  if (connected) {
    // Connected, but no location came: say why it may be, the address comes first.
    return (
      <p class="setup__hint" role="status">
        {t(connected.id === "homey" ? "setup.place.unknownHomey" : "setup.place.unknown", {
          name: connected.name,
        })}
      </p>
    );
  }

  const foundOf = (id: string) => found?.find((item) => SOURCE_ID[item.system] === id);
  const offered = setups.filter((s) => s.id === "homey" || s.id === "homeassistant");
  const open = offered.find((s) => s.id === connecting);
  return (
    <section class="setup__found" aria-labelledby="setup-found">
      <h3 id="setup-found">{t("setup.first.title")}</h3>
      <p>{t("setup.first.intro")}</p>
      {found === undefined && (
        <p class="setup__hint" role="status">
          {t("setup.found.searching")}
        </p>
      )}
      {found?.map((item) => (
        <p key={`${item.system}-${item.host}`}>
          {t(item.system === "homey" ? "setup.found.homey" : "setup.found.homeAssistant", {
            name: item.name,
            address: item.url ?? foundAddress(item),
          })}
        </p>
      ))}
      <div class="setup__actions">
        {offered.map((setup) => (
          <button
            key={setup.id}
            type="button"
            class={foundOf(setup.id) ? "primary" : undefined}
            aria-expanded={connecting === setup.id}
            aria-controls={`source-card-${setup.id}`}
            onClick={() => {
              setConnecting(connecting === setup.id ? undefined : setup.id);
            }}
          >
            {t("setup.first.connect", { source: setup.name })}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setLater(true);
          }}
        >
          {t("setup.first.skip")}
        </button>
      </div>
      {open && (
        <>
          <p class="setup__hint">{t("setup.first.then", { source: open.name })}</p>
          {(() => {
            const item = foundOf(open.id);
            const pages = item ? homeyKeysPages(item) : undefined;
            return (
              pages && (
                <p>
                  <a href={pages.local} target="_blank" rel="noopener noreferrer">
                    {t("setup.first.homeyKeys")}
                  </a>{" "}
                  {t("setup.first.or")}{" "}
                  <a href={pages.cloud} target="_blank" rel="noopener noreferrer">
                    {t("setup.first.homeyKeysCloud")}
                  </a>
                </p>
              )
            );
          })()}
          <SourceCard
            key={open.id}
            setup={open}
            home={home}
            homeName={(id) => id}
            t={t}
            open
            found={(() => {
              const item = foundOf(open.id);
              return item ? foundAddress(item) : undefined;
            })()}
            onChanged={() => {
              setJustConnected(true);
              setRound((n) => n + 1);
            }}
          />
        </>
      )}
    </section>
  );
}
