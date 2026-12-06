import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Tablets } from "./Tablets.tsx";
import "../styles.css";
import "../homes/homes.css";
import "./tablets.css";

const root = document.getElementById("app");
if (root) {
  render(<Tablets initialLanguage={loadSettings().language} />, root);
}
