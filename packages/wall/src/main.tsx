import { createDemoHouse, DemoIntegration } from "@domusvox/demo-house";
import { render } from "preact";
import { App } from "./App.tsx";
import { initialView, loadSettings } from "./settings.ts";
import "./styles.css";

// Release 0.1 starts with the demo house. Real homes connect through an
// integration package (Home Assistant first) in a later step.
const house = createDemoHouse();
const integration = new DemoIntegration(house);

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
