import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths, so the build also works below a sub-path such as /domusvox/demo/.
  base: "./",
  plugins: [preact()],
  build: {
    outDir: "dist",
    target: "es2022",
    rolldownOptions: {
      // The Hallway View, the scan check page, the setup assistant and the 3D preview.
      input: {
        main: new URL("index.html", import.meta.url).pathname,
        scanCheck: new URL("scan-check.html", import.meta.url).pathname,
        setup: new URL("setup.html", import.meta.url).pathname,
        house3d: new URL("house-3d.html", import.meta.url).pathname,
      },
    },
  },
});
