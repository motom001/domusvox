import { render } from "preact";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadSettings } from "../settings.ts";
import { loadOwnHouse } from "../setup/state.ts";
import { Checks } from "./Checks.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./checks.css";

// A stored house that cannot be read is said plainly, not shown as "no house yet" (#289).
const own = loadOwnHouse();
const root = document.getElementById("app");
if (root) {
  render(
    own.kind === "unreadable" ? (
      <UnreadableHome
        area="workbench"
        current="electrical-checks"
        initialLanguage={loadSettings().language}
        problems={own.problems}
      />
    ) : (
      <Checks initialLanguage={loadSettings().language} />
    ),
    root,
  );
}
