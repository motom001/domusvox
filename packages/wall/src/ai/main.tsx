import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Ai } from "./Ai.tsx";
import "../styles.css";
import "../homes/homes.css";
import "../tablets/tablets.css";
import "./ai.css";

const root = document.getElementById("app");
if (root) {
  render(<Ai initialLanguage={loadSettings().language} />, root);
}
