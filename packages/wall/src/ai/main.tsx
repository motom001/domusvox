import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Ai } from "./Ai.tsx";
import "../styles.css";
import "../homes/homes.css";
import "../tablets/tablets.css";
import "./ai.css";
import { me } from "../access.ts";
import { takeServerHomes } from "../homes/server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

const root = document.getElementById("app");
if (root) {
  render(<Ai initialLanguage={loadSettings().language} />, root);
}
