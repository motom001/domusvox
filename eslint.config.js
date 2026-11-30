import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/", "site/", "**/test-results/", "**/playwright-report/", "registry/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["packages/wall/src/**/*.tsx"],
    ...jsxA11y.flatConfigs.strict,
    languageOptions: { ...jsxA11y.flatConfigs.strict.languageOptions, globals: globals.browser },
  },
  {
    files: ["scripts/**/*.mjs", "*.config.*", "packages/*/*.config.*"],
    languageOptions: { globals: globals.node },
  },
);
