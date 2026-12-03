import type { House } from "@domusvox/core";
import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";
import { emptyHouse, PlanWalk } from "./PlanWalk.tsx";
import "../styles.css";
import "./plan-walk.css";

// The person's own house; without one, the walk starts a new one with one floor.
// A stored house that cannot be read is never swapped for another one (#289).
const own = loadOwnHouse();
const mine: House | undefined = own.kind === "mine" ? own.house : undefined;

/** Keeps the house in the setup progress, in this browser only. */
function save(house: House) {
  saveSetup({ ...loadSetup(), house }, "walk");
}

const root = document.getElementById("app");
if (root && own.kind === "unreadable") {
  render(
    <UnreadableHome
      area="workbench"
      current="walk"
      initialLanguage={loadSettings().language}
      problems={own.problems}
    />,
    root,
  );
} else if (root) {
  render(
    <PlanWalk
      initialLanguage={loadSettings().language}
      house={mine ?? emptyHouse()}
      onSave={save}
    />,
    root,
  );
}
