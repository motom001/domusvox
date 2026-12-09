import { defineConfig } from "vitest/config";

export default defineConfig({
  // basis-app's building blocks import React; DomusVox runs them on Preact's compat layer (as Vite does).
  resolve: {
    alias: {
      "react/jsx-runtime": "preact/jsx-runtime",
      "react-dom": "preact/compat",
      react: "preact/compat",
    },
  },
  test: {
    include: ["packages/*/src/**/*.test.{ts,tsx}"],
    // Bundled like the app, so the aliases above reach it.
    server: { deps: { inline: ["@basis-app/ui"] } },
  },
});
