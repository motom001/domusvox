import preact from "@preact/preset-vite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import { bundledPackages } from "./bundled-packages.ts";

/**
 * Writes version.json next to the pages, so open pages notice a new version
 * (#105). It lists the files of this build; their names carry a hash of their
 * content, so the list only changes when the app itself changes, not when
 * only the documentation or the website around it was built again.
 */
function versionFile(): Plugin {
  return {
    name: "domusvox-version",
    apply: "build",
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((name) => name.startsWith("assets/"))
        .sort();
      const build = createHash("sha256").update(files.join("\n")).digest("hex").slice(0, 12);
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: `${JSON.stringify({ build, files })}\n`,
      });
    },
  };
}

/**
 * Writes bundled/check-texts.json next to the pages: the texts of the plan and
 * fuse box checks in every language, so the AI tools of the server (#497) say
 * the same as the Workbench without a copy of the words.
 */
function checkTexts(): Plugin {
  return {
    name: "domusvox-check-texts",
    apply: "build",
    generateBundle() {
      const texts: Record<string, Record<string, string>> = {};
      for (const language of ["en", "de"]) {
        const all = JSON.parse(
          // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed files in the repository
          readFileSync(new URL(`src/i18n/${language}.json`, import.meta.url), "utf8"),
        ) as Record<string, string>;
        texts[language] = Object.fromEntries(
          Object.entries(all).filter(
            ([key]) => key.startsWith("check.") || key.startsWith("checks."),
          ),
        );
      }
      this.emitFile({
        type: "asset",
        fileName: "bundled/check-texts.json",
        source: `${JSON.stringify(texts)}\n`,
      });
    },
  };
}

export default defineConfig({
  // Relative paths, so the build also works below a sub-path such as /domusvox/demo/.
  base: "./",
  plugins: [
    preact(),
    versionFile(),
    checkTexts(),
    // The official packages ship inside DomusVox and install on first start (#280).
    bundledPackages(new URL("bundled-packages.json", import.meta.url)),
  ],
  // The DomusVox version, so Workbench → Packages offers only package versions that fit (#170).
  define: {
    // Set when building the online demo for app.domusvox.de: every page then says that it is
    // a demo and that the real DomusVox runs at home.
    "import.meta.env.DOMUSVOX_ONLINE_DEMO": JSON.stringify(
      process.env.DOMUSVOX_ONLINE_DEMO === "true",
    ),
    "import.meta.env.DOMUSVOX_VERSION": JSON.stringify(
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed file in the repository
      readFileSync(new URL("../../version.txt", import.meta.url), "utf8").trim(),
    ),
    // What Workbench → Versions and packages shows; the release build sets them (publish.yml).
    "import.meta.env.DOMUSVOX_RELEASE": JSON.stringify(process.env.DOMUSVOX_RELEASE ?? ""),
    "import.meta.env.DOMUSVOX_CHANNEL": JSON.stringify(process.env.DOMUSVOX_CHANNEL ?? ""),
    "import.meta.env.DOMUSVOX_BUILT": JSON.stringify(process.env.DOMUSVOX_BUILT ?? ""),
    "import.meta.env.DOMUSVOX_OPENPLAN3D": JSON.stringify(process.env.OPENPLAN3D_COMMIT ?? ""),
  },
  build: {
    outDir: "dist",
    target: "es2022",
    rolldownOptions: {
      // The Hallway View, the scan check page, the setup assistant, the 3D preview and the floor plan editor.
      input: {
        main: new URL("index.html", import.meta.url).pathname,
        scanCheck: new URL("scan-check.html", import.meta.url).pathname,
        planImport: new URL("plan-import.html", import.meta.url).pathname,
        setup: new URL("setup.html", import.meta.url).pathname,
        homes: new URL("homes.html", import.meta.url).pathname,
        house3d: new URL("house-3d.html", import.meta.url).pathname,
        planEditor: new URL("plan-editor.html", import.meta.url).pathname,
        smartHome: new URL("smart-home.html", import.meta.url).pathname,
        tablets: new URL("tablets.html", import.meta.url).pathname,
        ai: new URL("ai.html", import.meta.url).pathname,
        fuseBox: new URL("fuse-box.html", import.meta.url).pathname,
        electricalChecks: new URL("electrical-checks.html", import.meta.url).pathname,
        flats: new URL("flats.html", import.meta.url).pathname,
        pipes: new URL("pipes.html", import.meta.url).pathname,
        network: new URL("network.html", import.meta.url).pathname,
        heating: new URL("heating.html", import.meta.url).pathname,
        pair: new URL("pair.html", import.meta.url).pathname,
        login: new URL("login.html", import.meta.url).pathname,
        connect: new URL("connect.html", import.meta.url).pathname,
        account: new URL("account.html", import.meta.url).pathname,
        persons: new URL("persons.html", import.meta.url).pathname,
        backup: new URL("backup.html", import.meta.url).pathname,
        packages: new URL("packages.html", import.meta.url).pathname,
        customise: new URL("customise.html", import.meta.url).pathname,
      },
    },
  },
});
