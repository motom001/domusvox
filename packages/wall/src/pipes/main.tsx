import { render } from "preact";
import { UnreadableHome } from "../components/UnreadableHome.tsx";
import { loadSettings } from "../settings.ts";
import { loadOwnHouse } from "../setup/state.ts";
import { Pipes } from "./Pipes.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./pipes.css";

// "?gas" for gas, else water; "?home": only shown, in the Home area (#557).
const query = new URLSearchParams(window.location.search);
const trade = query.has("gas") ? "gas" : "water";
const atHome = query.has("home");
const own = loadOwnHouse();
const root = document.getElementById("app");
if (root) {
  render(
    own.kind === "unreadable" ? (
      <UnreadableHome
        area={atHome ? "home" : "workbench"}
        current={atHome ? `${trade}-home` : trade}
        initialLanguage={loadSettings().language}
        problems={own.problems}
      />
    ) : (
      <Pipes initialLanguage={loadSettings().language} trade={trade} atHome={atHome} />
    ),
    root,
  );
}
