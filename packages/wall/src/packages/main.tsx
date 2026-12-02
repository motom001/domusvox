import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Packages } from "./Packages.tsx";
import "../styles.css";
import "../homes/homes.css";
import "../setup/setup.css";
import "./packages.css";

const root = document.getElementById("app");
if (root) {
  render(<Packages initialLanguage={loadSettings().language} />, root);
}
