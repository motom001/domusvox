import { createDemoHouse, DemoIntegration, playDemoDay } from "@domusvox/demo-house";
import { render } from "preact";
import { App } from "./App.tsx";
import { initialView, loadSettings } from "./settings.ts";
import "./styles.css";
import { isInstalledApp, keepScreenOn } from "./wall-tablet.ts";

// Release 0.1 starts with the demo house. Real homes connect through an
// integration package (Homey first, then Home Assistant; decision D42) in a later step.
const house = createDemoHouse();
const integration = new DemoIntegration(house);

// The demo house lives: every few seconds something happens, as in a real
// home. "?demo=still" keeps it still, e.g. for tests and screenshots.
if (new URLSearchParams(window.location.search).get("demo") !== "still") {
  playDemoDay(integration);
}

if (isInstalledApp()) keepScreenOn();

const root = document.getElementById("app");
if (root) {
  render(
    <App
      house={house}
      integration={integration}
      initialSettings={loadSettings()}
      initialView={initialView()}
      demo
    />,
    root,
  );
}
