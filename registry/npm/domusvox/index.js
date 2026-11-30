// Path of the built DomusVox Wall with the demo house, for tools that want to
// serve it themselves. The command `domusvox` serves it directly.
import { fileURLToPath } from "node:url";

export const demoDir = fileURLToPath(new URL("./demo/", import.meta.url));
