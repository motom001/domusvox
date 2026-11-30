import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { ScanCheck } from "./ScanCheck.tsx";
import "../styles.css";
import "./scan-check.css";

const root = document.getElementById("app");
if (root) {
  render(<ScanCheck initialLanguage={loadSettings().language} />, root);
}
