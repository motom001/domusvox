import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Pair } from "./Pair.tsx";
import "../styles.css";
import "./tablets.css";

const root = document.getElementById("app");
if (root) {
  render(<Pair initialLanguage={loadSettings().language} />, root);
}
