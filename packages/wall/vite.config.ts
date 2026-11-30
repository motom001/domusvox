import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths, so the build also works below a sub-path such as /domusvox/demo/.
  base: "./",
  plugins: [preact()],
  build: {
    outDir: "dist",
    target: "es2022",
  },
});
