import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Setup } from "./Setup.tsx";
import "../styles.css";
import "../smart-home/smart-home.css";
import "./setup.css";
import { me } from "../access.ts";
import { takeServerHomes } from "../homes/server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

const root = document.getElementById("app");
if (root) {
  render(<Setup initialLanguage={loadSettings().language} />, root);
}
