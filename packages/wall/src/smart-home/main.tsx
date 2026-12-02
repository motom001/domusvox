import { render } from "preact";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadSettings } from "../settings.ts";
import { loadOwnHouse } from "../setup/state.ts";
import { SmartHome } from "./SmartHome.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./smart-home.css";

// A stored house that cannot be read is said plainly, not shown as "no house yet" (#289).
const own = loadOwnHouse();
const root = document.getElementById("app");
if (root) {
  render(
    own.kind === "unreadable" ? (
      <UnreadableHome
        area="workbench"
        current="devices"
        initialLanguage={loadSettings().language}
        problems={own.problems}
      />
    ) : (
      <SmartHome initialLanguage={loadSettings().language} />
    ),
    root,
  );
}
