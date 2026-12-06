import { findSmartHomes, type FoundSmartHome as Found } from "@domusvox/hub";
import { useEffect, useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";

/** Where a found system answers, as the Smart home page takes it: host and port. */
export function foundAddress(found: Found): string {
  return `${found.host}:${found.port}`;
}

/** The Smart home page, opened to connect a found Homey with its address filled in. */
export function connectLink(found: Found): string {
  const query = new URLSearchParams({ connect: found.system, address: foundAddress(found) });
  return `./smart-home.html?${query.toString()}`;
}

/**
 * Smart home first (#366): the server looks in the home network once, and a
 * Homey it finds is offered as the way to start. Nothing is connected or taken
 * over without a tap. Without a server part, or when nothing answers, nothing
 * shows and the address comes first as before.
 */
export function FoundSmartHome({ t }: { readonly t: Translate }) {
  const [found, setFound] = useState<readonly Found[] | undefined>(undefined);
  const [later, setLater] = useState(false);
  useEffect(() => {
    let gone = false;
    void findSmartHomes({ base: "." }).then((list) => {
      if (!gone) setFound(list);
    });
    return () => {
      gone = true;
    };
  }, []);
  if (later) return null;
  if (found === undefined) {
    return (
      <p class="setup__hint" role="status">
        {t("setup.found.searching")}
      </p>
    );
  }
  if (found.length === 0) return null;
  const homey = found.find((item) => item.system === "homey");
  const assistant = found.find((item) => item.system === "home-assistant");
  return (
    <section class="setup__found" aria-labelledby="setup-found">
      <h3 id="setup-found">{t("setup.found.title")}</h3>
      {homey && <p>{t("setup.found.homey", { name: homey.name, address: foundAddress(homey) })}</p>}
      {assistant && (
        <p>
          {t("setup.found.homeAssistant", {
            name: assistant.name,
            address: assistant.url ?? foundAddress(assistant),
          })}
        </p>
      )}
      {homey && <p class="setup__hint">{t("setup.found.why")}</p>}
      <div class="setup__actions">
        {homey && (
          <a class="secondary" href={connectLink(homey)}>
            {t("setup.found.start")}
          </a>
        )}
        <button
          type="button"
          onClick={() => {
            setLater(true);
          }}
        >
          {t("setup.found.later")}
        </button>
      </div>
    </section>
  );
}
