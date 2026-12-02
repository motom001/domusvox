import { parseHouse, type House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { loadSetup, saveSetup } from "../setup/state.ts";
import { PlanEditor } from "./PlanEditor.tsx";
import "../styles.css";
import "./plan-editor.css";

// The person's own house from the setup assistant; otherwise the example house,
// which can be tried out here but is not saved.
let mine: House | undefined;
try {
  const stored = loadSetup().house;
  mine = stored ? parseHouse(stored) : undefined;
} catch {
  mine = undefined;
}

/** Keeps the edited house in the setup progress, in this browser only. */
function save(house: House, from: "editor" | "openplan3d" | "laserlog" = "editor") {
  saveSetup({ ...loadSetup(), house }, from);
}

const root = document.getElementById("app");
if (root) {
  render(
    <PlanEditor
      initialLanguage={loadSettings().language}
      house={mine ?? createDemoHouse()}
      source={mine ? "mine" : "demo"}
      onSave={save}
    />,
    root,
  );
}
