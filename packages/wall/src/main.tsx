import type { DeviceStates, House } from "@domusvox/core";
import { createDemoHouse, DemoIntegration, startDemo } from "@domusvox/demo-house";
import { render } from "preact";
import { App, type Home } from "./App.tsx";
import { installBundled } from "./packages/bundled.ts";
import { initialView, loadSettings } from "./settings.ts";
import { UnreadableHome } from "./components/UnreadableHome.tsx";
import { loadOwnHouse } from "./setup/state.ts";
import { connectSmartHome } from "./smart-home/connection.ts";
import "./styles.css";
import { connectCare } from "./care.ts";
import { loadPackageTopics } from "./topics.ts";
import { me } from "./access.ts";
import { openStartHome } from "./start.ts";
import { isInstalledApp, isWallMode, keepScreenOn } from "./wall-tablet.ts";
import { takeServerHomes } from "./homes/server-home.ts";

// The demo house, always there to look around. Real homes connect through an
// integration package (Homey first, then Home Assistant; decision D43) in a later step.
const house = createDemoHouse();
const integration = new DemoIntegration(house);

// The demo house lives: every few seconds something happens, as in a real
// home. "?demo=still" keeps it still, e.g. for tests and screenshots; links of
// the demo overview open a moment, such as "?demo=doorbell" (#730).
startDemo(integration, new URLSearchParams(window.location.search).get("demo"));

const wall = isWallMode();
if (wall) document.documentElement.classList.add("wall");
if (isInstalledApp() || wall) keepScreenOn();

// Every device starts from the homes and the house on the DomusVox server (#685);
// a tablet with rights per zone keeps only its own home, cut down by the server (#500).
await takeServerHomes(await me());

// A paired tablet opens its own home, or its 3D view (#415); the address wins.
if (!openStartHome((await me()).tablet?.start, window.location.hash)) {
  // Left for the 3D page; nothing more to load here.
  await new Promise<never>(() => undefined);
}

// The person's own house from the setup assistant, if they went through it. It
// stays in this browser. Its devices come from Homey when the DomusVox server
// this page came from is connected to one (#47); the API key stays there.
// A stored house that cannot be read is never swapped for another one (#289).
const stored = loadOwnHouse();
const mine: House | undefined = stored.kind === "mine" ? stored.house : undefined;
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
// (the open home until chosen).
const smartHome = mine ? await connectSmartHome() : undefined;
if (mine && smartHome) own = { id: "mine", house: mine, integration: smartHome };

const root = document.getElementById("app");
if (root && stored.kind === "unreadable") {
  render(
    <UnreadableHome
      area="home"
      current={initialView()}
      initialLanguage={loadSettings().language}
      problems={stored.problems}
    />,
    root,
  );
} else if (root) {
  render(
    <App
      mine={own}
      demo={{ id: "demo", house, integration }}
      initialSettings={loadSettings()}
      initialView={initialView(wall)}
      wall={wall}
    />,
    root,
  );
}

// The official packages ship with DomusVox: installed on the first start, without internet (#280).
void installBundled().then(loadPackageTopics);

// A paired tablet can be looked after from the Workbench (#416).
void connectCare();
