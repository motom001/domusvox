import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import jsxA11y from "eslint-plugin-jsx-a11y";
import security from "eslint-plugin-security";
import globals from "globals";
import tseslint from "typescript-eslint";

// Static analysis for all TypeScript and JavaScript in the repository:
// strict, type-aware TypeScript rules, security rules, accessibility rules for
// the Hallway View. Formatting is left to Prettier (npm run format:check).
export default tseslint.config(
  {
    ignores: [
      "**/dist/",
      "site/",
      "**/test-results/",
      "**/playwright-report/",
      "registry/**/demo/",
      "registry/**/dist/",
    ],
  },
  js.configs.recommended,
  security.configs.recommended,
  {
    rules: {
      // Mostly false positives in typed code; TypeScript checks the keys instead.
      "security/detect-object-injection": "off",
    },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: [...tseslint.configs.strictTypeChecked, ...tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["vitest.config.ts"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Numbers in template strings are common and safe in UI texts.
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    // Tests may assert that a value exists.
    files: ["**/*.test.ts", "**/e2e/**/*.ts"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
  {
    files: ["packages/wall/src/**/*.tsx"],
    ...jsxA11y.flatConfigs.strict,
    languageOptions: { ...jsxA11y.flatConfigs.strict.languageOptions, globals: globals.browser },
  },
  {
    files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
    languageOptions: { globals: globals.node },
  },
  prettier,
);
