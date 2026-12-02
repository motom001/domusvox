import { parseHouse, type DeviceStates, type House } from "@domusvox/core";
import { createDemoHouse, DemoIntegration, playDemoDay } from "@domusvox/demo-house";
import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { loadSetup } from "../setup/state.ts";
import { connectSmartHome } from "../smart-home/connection.ts";
import { House3D, type HouseChoice } from "./House3D.tsx";
import { loadLook } from "./looks.ts";
import "../styles.css";
import "./house-3d.css";

const settings = loadSettings();
document.documentElement.classList.toggle("large-text", settings.largeText);
document.documentElement.classList.toggle("high-contrast", settings.highContrast);

// The demo house, living as in the Hallway View; "?demo=still" keeps it still.
const demoHouse = createDemoHouse();
const demo = new DemoIntegration(demoHouse);
if (new URLSearchParams(window.location.search).get("demo") !== "still") playDemoDay(demo);

const choices: HouseChoice[] = [];

// The person's own house from the setup assistant, if they went through it.
// It stays in this browser; the 3D preview only reads it.
let mine: House | undefined;
try {
  const stored = loadSetup().house;
  mine = stored ? parseHouse(stored) : undefined;
} catch {
  mine = undefined;
}
if (mine) {
  // Live states from the smart home (Workbench → Smart home), as in the Hallway View.
  const smartHome = await connectSmartHome();
  const none: DeviceStates = new Map();
  choices.push(
    smartHome
      ? {
          id: "mine",
          house: mine,
          execute: (command) => smartHome.execute(command),
          states: () => smartHome.states(),
          subscribe: (listener) => smartHome.subscribe(listener),
          integration: smartHome,
        }
      : { id: "mine", house: mine, states: () => none, subscribe: () => () => undefined },
  );
}
// Home always shows the own house once there is one (D49); the demo house is for trying out.
if (!mine)
  choices.push({
    id: "demo",
    house: demoHouse,
    execute: (command) => demo.execute(command),
    states: () => demo.states(),
    subscribe: (listener) => demo.subscribe(listener),
  });

const root = document.getElementById("app");
if (root)
  render(
    <House3D
      choices={choices}
      initialLanguage={settings.language}
      initialLook={loadLook(settings.highContrast)}
    />,
    root,
  );
