import { render } from "preact";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadSettings } from "../settings.ts";
import { loadOwnHouse } from "../setup/state.ts";
import { Network } from "./Network.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./network.css";
import { me } from "../access.ts";
import { takeServerHomes } from "../homes/server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

// A stored house that cannot be read is said plainly, not shown as "no house yet" (#289).
const own = loadOwnHouse();
const root = document.getElementById("app");
if (root) {
  render(
    own.kind === "unreadable" ? (
      <UnreadableHome
        area="workbench"
        current="network"
        initialLanguage={loadSettings().language}
        problems={own.problems}
      />
    ) : (
      <Network initialLanguage={loadSettings().language} />
    ),
    root,
  );
}
