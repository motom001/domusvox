import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Persons } from "./Persons.tsx";
import "../styles.css";
import "../homes/homes.css";
import "../tablets/tablets.css";
import "./persons.css";

const root = document.getElementById("app");
if (root) {
  render(<Persons initialLanguage={loadSettings().language} />, root);
}
