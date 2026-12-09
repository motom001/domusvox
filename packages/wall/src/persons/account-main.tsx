import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Account } from "./Account.tsx";
import "../styles.css";
import "../homes/homes.css";
import "../tablets/tablets.css";
import "./persons.css";

const root = document.getElementById("app");
if (root) {
  render(<Account initialLanguage={loadSettings().language} />, root);
}
