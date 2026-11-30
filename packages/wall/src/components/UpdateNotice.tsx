import { useEffect, useState } from "preact/hooks";
import type { Translate } from "../i18n/index.ts";

declare const __DOMUSVOX_BUILD__: string | undefined;

/** The build this page came from; written next to the pages as version.json. */
const BUILD = typeof __DOMUSVOX_BUILD__ === "string" ? __DOMUSVOX_BUILD__ : undefined;
/** How often to look for a new version while the page stays open. */
const CHECK_EVERY = 5 * 60 * 1000;
/** On the wall: reload by itself once nobody has touched it for this long. */
const IDLE = 60 * 1000;

/** Asks the server which build is current, past every cache. Undefined if unknown. */
export async function currentBuild(): Promise<string | undefined> {
  try {
    const response = await fetch(`version.json?t=${String(Date.now())}`, { cache: "no-store" });
    if (!response.ok) return undefined;
    const data = (await response.json()) as { build?: unknown };
    return typeof data.build === "string" ? data.build : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Notices a new version of DomusVox, so nobody needs a forced reload: it looks
 * when the page opens, every few minutes and when it comes back into view,
 * and then offers "Reload". On the wall tablet it reloads by itself once
 * nobody has touched it for a minute.
 */
export function UpdateNotice({ t, autoReload = false }: { t: Translate; autoReload?: boolean }) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!BUILD) return undefined;
    let stopped = false;
    const check = async () => {
      const build = await currentBuild();
      if (!stopped && build !== undefined && build !== BUILD) setAvailable(true);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    void check();
    const timer = window.setInterval(() => void check(), CHECK_EVERY);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (!available || !autoReload) return undefined;
    let last = Date.now();
    const touched = () => {
      last = Date.now();
    };
    const events = ["pointerdown", "keydown", "wheel"] as const;
    events.forEach((e) => {
      document.addEventListener(e, touched, { passive: true });
    });
    const timer = window.setInterval(() => {
      if (Date.now() - last >= IDLE) window.location.reload();
    }, 5000);
    return () => {
      window.clearInterval(timer);
      events.forEach((e) => {
        document.removeEventListener(e, touched);
      });
    };
  }, [available, autoReload]);

  return (
    // A polite live region, not role=status: the page keeps its own status line.
    <div aria-live="polite" class="update-notice">
      {available && (
        <p class="update-notice__box">
          {t(autoReload ? "update.availableWall" : "update.available")}{" "}
          <button
            type="button"
            class="toggle"
            onClick={() => {
              window.location.reload();
            }}
          >
            {t("update.reload")}
          </button>
        </p>
      )}
    </div>
  );
}
