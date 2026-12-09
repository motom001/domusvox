import { render } from "preact";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadSettings } from "../settings.ts";
import { loadOwnHouse } from "../setup/state.ts";
import { Heating } from "./Heating.tsx";
import "../styles.css";
import "../homes/homes.css";
import "../fuse-box/fuse-box.css";
import { me } from "../access.ts";
import { takeServerHomes } from "../homes/server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

// A stored house that cannot be read is said plainly, not shown as "no house yet" (#289).
const own = loadOwnHouse();
// "?home": the heating only shown, in the Home area (#478).
const atHome = new URLSearchParams(window.location.search).has("home");
const root = document.getElementById("app");
if (root) {
  render(
    own.kind === "unreadable" ? (
      <UnreadableHome
        area={atHome ? "home" : "workbench"}
        current={atHome ? "heating-home" : "heating"}
        initialLanguage={loadSettings().language}
        problems={own.problems}
      />
    ) : (
      <Heating initialLanguage={loadSettings().language} atHome={atHome} />
    ),
    root,
  );
}
