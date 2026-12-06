import type { MessageKey, Translate } from "../i18n/index.ts";

/** The devices the help knows steps for (#399). */
export type LocatePlatform = "ios-safari" | "ios-app" | "android" | "computer";

export interface LocateDevice {
  readonly platform: LocatePlatform;
  /** The browser app by name, e.g. "Chrome"; undefined when it is not known. */
  readonly browser?: string;
}

/**
 * Guesses device and browser from the user agent, only to pick the steps that
 * fit (#399). Nothing is stored or sent. An iPad asking for the desktop site
 * calls itself a Mac, but has a touch screen.
 */
export function detectLocateDevice(userAgent: string, maxTouchPoints = 0): LocateDevice {
  const ios =
    /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes("Macintosh") && maxTouchPoints > 1);
  if (ios) {
    const app = userAgent.includes("CriOS")
      ? "Chrome"
      : userAgent.includes("FxiOS")
        ? "Firefox"
        : userAgent.includes("EdgiOS")
          ? "Edge"
          : /OPiOS|OPT\//.test(userAgent)
            ? "Opera"
            : undefined;
    if (app) return { platform: "ios-app", browser: app };
    // Safari says "Version/… Safari"; apps showing a page inside themselves do not.
    return /Version\/[\d.]+.*Safari/.test(userAgent)
      ? { platform: "ios-safari", browser: "Safari" }
      : { platform: "ios-app" };
  }
  if (userAgent.includes("Android")) {
    const app = userAgent.includes("SamsungBrowser")
      ? "Samsung Internet"
      : userAgent.includes("Firefox")
        ? "Firefox"
        : userAgent.includes("EdgA")
          ? "Edge"
          : userAgent.includes("Chrome")
            ? "Chrome"
            : undefined;
    return app ? { platform: "android", browser: app } : { platform: "android" };
  }
  return { platform: "computer" };
}

const STEPS: Readonly<Record<LocatePlatform, readonly MessageKey[]>> = {
  "ios-safari": [
    "setup.locateHelp.iosServices",
    "setup.locateHelp.iosSafari",
    "setup.locateHelp.iosSafariSite",
    "setup.locateHelp.reload",
  ],
  "ios-app": ["setup.locateHelp.iosServices", "setup.locateHelp.iosApp", "setup.locateHelp.reload"],
  android: [
    "setup.locateHelp.androidSite",
    "setup.locateHelp.androidApp",
    "setup.locateHelp.reload",
  ],
  computer: [
    "setup.locateHelp.computerSite",
    "setup.locateHelp.computerSystem",
    "setup.locateHelp.reload",
  ],
};

const DEVICE: Readonly<Record<LocatePlatform, MessageKey>> = {
  "ios-safari": "setup.locateHelp.device.iosSafari",
  "ios-app": "setup.locateHelp.device.iosApp",
  android: "setup.locateHelp.device.android",
  computer: "setup.locateHelp.device.computer",
};

/** The browser named for a device that is not this one. */
const TYPICAL: Readonly<Record<LocatePlatform, string>> = {
  "ios-safari": "Safari",
  "ios-app": "Chrome",
  android: "Chrome",
  computer: "",
};

const ORDER: readonly LocatePlatform[] = ["ios-safari", "ios-app", "android", "computer"];

function Steps({ t, device }: { t: Translate; device: LocateDevice }) {
  const browser = device.browser ?? t("setup.locateHelp.yourBrowser");
  return (
    <ol class="setup__locate-steps">
      {STEPS[device.platform].map((key) => (
        <li key={key}>{t(key, { browser })}</li>
      ))}
    </ol>
  );
}

/**
 * Shown when the browser refused the position without asking (#399): the
 * steps for this device first, the others behind a disclosure.
 */
export function LocateHelp({ t, device }: { t: Translate; device: LocateDevice }) {
  const browser = device.browser ?? t("setup.locateHelp.yourBrowser");
  return (
    <section class="setup__locate-help" aria-labelledby="setup-locate-help">
      <h3 id="setup-locate-help">{t("setup.locateHelp.heading")}</h3>
      <p class="setup__hint">{t(DEVICE[device.platform], { browser })}</p>
      <Steps t={t} device={device} />
      <details class="setup__privacy">
        <summary>{t("setup.locateHelp.other")}</summary>
        {ORDER.filter((platform) => platform !== device.platform).map((platform) => (
          <div key={platform}>
            <h4>{t(DEVICE[platform], { browser: TYPICAL[platform] })}</h4>
            <Steps t={t} device={{ platform, browser: TYPICAL[platform] }} />
          </div>
        ))}
      </details>
    </section>
  );
}
