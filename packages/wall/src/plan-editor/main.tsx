import type { House } from "@domusvox/core";
import { createDemoHouse } from "@domusvox/demo-house";
import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";
import { PlanEditor } from "./PlanEditor.tsx";
import { me } from "../access.ts";
import "../styles.css";
import "./plan-editor.css";
import { takeServerHomes } from "../homes/server-home.ts";

// The tablet of a flat works on its own flat only, as the server hands it out (#500, #506).
await takeServerHomes(await me());

// The person's own house from the setup assistant; otherwise the example house,
// which can be tried out here but is not saved.
// A stored house that cannot be read is never swapped for another one (#289).
const own = loadOwnHouse();
const mine: House | undefined = own.kind === "mine" ? own.house : undefined;

/** Keeps the edited house in the setup progress, in this browser only. */
function save(house: House, from: "editor" | "openplan3d" | "laserlog" = "editor") {
  saveSetup({ ...loadSetup(), house }, from);
}

const root = document.getElementById("app");
if (root && own.kind === "unreadable") {
  render(
    <UnreadableHome
      area="workbench"
      current="plan-edit"
      initialLanguage={loadSettings().language}
      problems={own.problems}
    />,
    root,
  );
} else if (root) {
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
