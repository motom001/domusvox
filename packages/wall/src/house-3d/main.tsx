import type { DeviceStates, House } from "@domusvox/core";
import { createDemoHouse, DemoIntegration, startDemo } from "@domusvox/demo-house";
import { render } from "preact";
import { applyDisplay, loadSettings } from "../settings.ts";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadOwnHouse } from "../setup/state.ts";
import { connectSmartHome } from "../smart-home/connection.ts";
import { House3D, type HouseChoice } from "./House3D.tsx";
import { loadLook } from "./looks.ts";
import "../styles.css";
import { connectCare } from "../care.ts";
import "./house-3d.css";
import { isInstalledApp, isWallMode, keepScreenOn } from "../wall-tablet.ts";
import { me } from "../access.ts";
import { takeServerHomes } from "../homes/server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

const settings = loadSettings();
applyDisplay(settings);

// A hallway tablet that starts in 3D (#415) shows the picture over the whole screen, as the plan does.
const wall = isWallMode();
if (wall) document.documentElement.classList.add("wall");
if (isInstalledApp() || wall) keepScreenOn();

// The demo house, living as in the Hallway View; "?demo=still" keeps it still,
// "?demo=doorbell" lets the front door ring (#730).
const demoHouse = createDemoHouse();
const demo = new DemoIntegration(demoHouse);
startDemo(demo, new URLSearchParams(window.location.search).get("demo"));

const choices: HouseChoice[] = [];

// The person's own house from the setup assistant, if they went through it.
// It stays in this browser; the 3D preview only reads it.
// A stored house that cannot be read is never swapped for the demo house (#289).
const own = loadOwnHouse();
const mine: House | undefined = own.kind === "mine" ? own.house : undefined;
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
if (own.kind === "none")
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
    own.kind === "unreadable" ? (
      <UnreadableHome
        area="home"
        current="3d"
        initialLanguage={settings.language}
        problems={own.problems}
      />
    ) : (
      <House3D
        choices={choices}
        initialLanguage={settings.language}
        initialLook={loadLook(settings.appearance === "contrast")}
      />
    ),
    root,
  );

// A paired tablet can be looked after from the Workbench (#416).
void connectCare();
