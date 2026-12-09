import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Login } from "./Login.tsx";
import "../styles.css";
import "../homes/homes.css";
import "../tablets/tablets.css";
import "./persons.css";

const root = document.getElementById("app");
if (root) {
  render(<Login initialLanguage={loadSettings().language} />, root);
}
