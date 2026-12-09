import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Tablets } from "./Tablets.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./tablets.css";
import { me } from "../access.ts";
import { takeServerHomes } from "../homes/server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

const root = document.getElementById("app");
if (root) {
  render(<Tablets initialLanguage={loadSettings().language} />, root);
}
