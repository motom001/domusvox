import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Setup } from "./Setup.tsx";
import "../styles.css";
import "./setup.css";

const root = document.getElementById("app");
if (root) {
  render(<Setup initialLanguage={loadSettings().language} />, root);
}
