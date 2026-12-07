import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Customise } from "./Customise.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./customise.css";

const root = document.getElementById("app");
if (root) {
  render(<Customise initialLanguage={loadSettings().language} />, root);
}
