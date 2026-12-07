import { render } from "preact";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadSettings } from "../settings.ts";
import { loadOwnHouse } from "../setup/state.ts";
import { FuseBox } from "./FuseBox.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./fuse-box.css";

// A stored house that cannot be read is said plainly, not shown as "no house yet" (#289).
const own = loadOwnHouse();
const root = document.getElementById("app");
if (root) {
  render(
    own.kind === "unreadable" ? (
      <UnreadableHome
        area="workbench"
        current="fuse-box"
        initialLanguage={loadSettings().language}
        problems={own.problems}
      />
    ) : (
      <FuseBox initialLanguage={loadSettings().language} />
    ),
    root,
  );
}
