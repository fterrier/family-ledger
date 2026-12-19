import js from "@eslint/js";
import vitest from "@vitest/eslint-plugin";
import playwright from "eslint-plugin-playwright";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist",
      "src/lib/api-schema.d.ts",
      "playwright-report",
      "test-results",
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["eslint.config.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  reactHooks.configs.flat.recommended,
  // Only relevant to React Compiler, which this app does not use.
  {
    rules: {
      "react-hooks/incompatible-library": "off",
      // `const { dropped, ...rest } = x` is how fields are left out of payloads.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { ignoreRestSiblings: true },
      ],
    },
  },
  { files: ["src/**/*.test.{ts,tsx}"], ...vitest.configs.recommended },
  { files: ["e2e/**"], ...playwright.configs["flat/recommended"] },
);
