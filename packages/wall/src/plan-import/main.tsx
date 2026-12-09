import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { PlanImport } from "./PlanImport.tsx";
import "../styles.css";
import "../scan-check/scan-check.css";
import "./plan-import.css";
import { me } from "../access.ts";
import { takeServerHomes } from "../homes/server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

const root = document.getElementById("app");
if (root) {
  render(<PlanImport initialLanguage={loadSettings().language} />, root);
}
