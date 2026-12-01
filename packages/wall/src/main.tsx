import { parseHouse, type DeviceStates, type House } from "@domusvox/core";
import { createDemoHouse, DemoIntegration, playDemoDay } from "@domusvox/demo-house";
import { homeyStatus, HomeyIntegration } from "@domusvox/homey";
import { render } from "preact";
import { App, type Home } from "./App.tsx";
import { initialView, loadSettings } from "./settings.ts";
import { loadHomes } from "./homes/store.ts";
import { loadSetup } from "./setup/state.ts";
import { connectedHomeId } from "./smart-home/connection.ts";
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
// stays in this browser. Its devices come from Homey when the DomusVox server
// this page came from is connected to one (#47); the API key stays there.
let mine: House | undefined;
try {
  const stored = loadSetup().house;
  mine = stored ? parseHouse(stored) : undefined;
} catch {
  mine = undefined;
}
const none: DeviceStates = new Map();
let own: Home | undefined = mine && {
  id: "mine",
  house: mine,
  integration: {
    id: "none",
    states: () => none,
    subscribe: () => () => undefined,
    execute: () => Promise.reject(new Error("No smart home connected yet.")),
  },
};

// The smart home shows in the home chosen for it in Workbench → Smart home
// (the open home until chosen). A static copy of DomusVox (the demo on
// GitHub Pages) has no /api: no Homey then.
const index = loadHomes();
const connected = mine !== undefined && connectedHomeId(index) === index.active;
const homey = connected ? await homeyStatus({ base: "." }) : undefined;
if (mine && homey) {
  const integration = new HomeyIntegration(homey, { base: "." });
  integration.start();
  own = { id: "mine", house: mine, integration };
}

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
