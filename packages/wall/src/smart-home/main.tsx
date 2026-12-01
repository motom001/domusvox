import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { SmartHome } from "./SmartHome.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./smart-home.css";

const root = document.getElementById("app");
if (root) {
  render(<SmartHome initialLanguage={loadSettings().language} />, root);
}
