import preact from "@preact/preset-vite";
import { defineConfig, type Plugin } from "vite";

/** Which build this is: the commit on CI, otherwise the time of the build. */
const BUILD = process.env.GITHUB_SHA ?? new Date().toISOString();

/** Writes version.json next to the pages, so open pages notice a new version (#105). */
function versionFile(): Plugin {
  return {
    name: "domusvox-version",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: `${JSON.stringify({ build: BUILD })}\n`,
      });
    },
  };
}

export default defineConfig({
  // Relative paths, so the build also works below a sub-path such as /domusvox/demo/.
  base: "./",
  plugins: [preact(), versionFile()],
  define: { __DOMUSVOX_BUILD__: JSON.stringify(BUILD) },
  build: {
    outDir: "dist",
    target: "es2022",
    rolldownOptions: {
      // The Hallway View, the scan check page, the setup assistant, the 3D preview and the floor plan editor.
      input: {
        main: new URL("index.html", import.meta.url).pathname,
        scanCheck: new URL("scan-check.html", import.meta.url).pathname,
        setup: new URL("setup.html", import.meta.url).pathname,
        house3d: new URL("house-3d.html", import.meta.url).pathname,
        planEditor: new URL("plan-editor.html", import.meta.url).pathname,
      },
    },
  },
});
