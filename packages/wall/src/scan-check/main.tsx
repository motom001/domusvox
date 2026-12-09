import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { ScanCheck } from "./ScanCheck.tsx";
import "../styles.css";
import "./scan-check.css";
import { me } from "../access.ts";
import { takeServerHomes } from "../homes/server-home.ts";

// Every device starts from the homes and the house on the DomusVox server (#685).
await takeServerHomes(await me());

const root = document.getElementById("app");
if (root) {
  render(<ScanCheck initialLanguage={loadSettings().language} />, root);
}
