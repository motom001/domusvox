import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Homes } from "./Homes.tsx";
import "../styles.css";
import "./homes.css";

const root = document.getElementById("app");
if (root) {
  render(<Homes initialLanguage={loadSettings().language} />, root);
}
