import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Homes } from "./Homes.tsx";
import "../styles.css";
import "./homes.css";
import { me } from "../access.ts";
import { takeServerHomes } from "./server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

const root = document.getElementById("app");
if (root) {
  render(<Homes initialLanguage={loadSettings().language} />, root);
}
