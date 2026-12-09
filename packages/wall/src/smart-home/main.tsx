import { render } from "preact";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadSettings } from "../settings.ts";
import { loadOwnHouse } from "../setup/state.ts";
import { SmartHome } from "./SmartHome.tsx";
import { me } from "../access.ts";
import "../styles.css";
import "../homes/homes.css";
import "./smart-home.css";
import { takeServerHomes } from "../homes/server-home.ts";

// The tablet of a flat works on its own flat only, as the server hands it out (#500, #506).
await takeServerHomes(await me());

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
