import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Connect } from "./Connect.tsx";
import "../styles.css";
import "../homes/homes.css";
import "../tablets/tablets.css";
import "./persons.css";

const root = document.getElementById("app");
if (root) {
  render(<Connect initialLanguage={loadSettings().language} />, root);
}
