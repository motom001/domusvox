import { render } from "preact";
import { loadSettings } from "../settings.ts";
import { Backup } from "./Backup.tsx";
import "../styles.css";
import "../tablets/tablets.css";
import "@basis-app/workbench/workbench.css";
import "@basis-app/workbench/backup.css";

const root = document.getElementById("app");
if (root) {
  render(<Backup initialLanguage={loadSettings().language} />, root);
}
