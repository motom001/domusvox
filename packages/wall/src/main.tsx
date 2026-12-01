import { parseHouse, type DeviceStates, type House } from "@domusvox/core";
import { createDemoHouse, DemoIntegration, playDemoDay } from "@domusvox/demo-house";
import { render } from "preact";
import { App, type Home } from "./App.tsx";
import { initialView, loadSettings } from "./settings.ts";
import { loadSetup } from "./setup/state.ts";
import "./styles.css";
import { isInstalledApp, isWallMode, keepScreenOn } from "./wall-tablet.ts";

// The demo house, always there to look around. Real homes connect through an
// integration package (Homey first, then Home Assistant; decision D43) in a later step.
const house = createDemoHouse();
const integration = new DemoIntegration(house);

// The demo house lives: every few seconds something happens, as in a real
// home. "?demo=still" keeps it still, e.g. for tests and screenshots.
if (new URLSearchParams(window.location.search).get("demo") !== "still") {
  playDemoDay(integration);
}

const wall = isWallMode();
if (wall) document.documentElement.classList.add("wall");
if (isInstalledApp() || wall) keepScreenOn();

// The person's own house from the setup assistant, if they went through it. It
// stays in this browser. Devices come with an integration later (Homey first).
let mine: House | undefined;
try {
  const stored = loadSetup().house;
  mine = stored ? parseHouse(stored) : undefined;
} catch {
  mine = undefined;
}
const none: DeviceStates = new Map();
const own: Home | undefined = mine && {
  id: "mine",
  house: mine,
  integration: {
    id: "none",
    states: () => none,
    subscribe: () => () => undefined,
    execute: () => Promise.reject(new Error("No smart home connected yet.")),
  },
};

const root = document.getElementById("app");
if (root) {
  render(
    <App
      mine={own}
      demo={{ id: "demo", house, integration }}
      initialSettings={loadSettings()}
      initialView={initialView()}
      wall={wall}
    />,
    root,
  );
}
