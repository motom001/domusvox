import { parseHouse, type House } from "@domusvox/core";
import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { loadSetup, saveSetup } from "../setup/state.ts";
import { emptyHouse, PlanWalk } from "./PlanWalk.tsx";
import "../styles.css";
import "./plan-walk.css";

// The person's own house; without one, the walk starts a new one with one floor.
let mine: House | undefined;
try {
  const stored = loadSetup().house;
  mine = stored ? parseHouse(stored) : undefined;
} catch {
  mine = undefined;
}

/** Keeps the house in the setup progress, in this browser only. */
function save(house: House) {
  saveSetup({ ...loadSetup(), house }, "walk");
}

const root = document.getElementById("app");
if (root) {
  render(
    <PlanWalk
      initialLanguage={loadSettings().language}
      house={mine ?? emptyHouse()}
      onSave={save}
    />,
    root,
  );
}
