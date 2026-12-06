import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { PlanImport } from "./PlanImport.tsx";
import "../styles.css";
import "../scan-check/scan-check.css";
import "./plan-import.css";

const root = document.getElementById("app");
if (root) {
  render(<PlanImport initialLanguage={loadSettings().language} />, root);
}
