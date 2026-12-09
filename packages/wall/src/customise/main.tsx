import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Customise } from "./Customise.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./customise.css";
import { me } from "../access.ts";
import { takeServerHomes } from "../homes/server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

const root = document.getElementById("app");
if (root) {
  render(<Customise initialLanguage={loadSettings().language} />, root);
}
