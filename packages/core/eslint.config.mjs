// @ts-check
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  {
    ignores: [
      "dist/**",
      "lib/**",
      "node_modules/**",
      // ESLint 8 skipped dot-directories; these hold documentation examples.
      "**/.docs/**",
      "test/**",
      "src/**/*.spec.ts",
      "scripts/**",
      "vitest.config.ts",
      "jest.config.ts",
      "jest.next-standard.config.ts",
      "**/__mocks__/**",
      "eslint.config.mjs",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  prettier,
  {
    files: ["**/*.ts"],
    languageOptions: {
      globals: { ...globals.node, ...globals.jest },
      parserOptions: {
        project: ["./tsconfig.base.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Kept as they were before the ESLint 10 / typescript-eslint 8 upgrade:
      // v8 reports unused `catch` bindings by default, and ESLint 10 added
      // these two rules to its recommended set.
      "@typescript-eslint/no-unused-vars": ["error", { caughtErrors: "none" }],
      "no-useless-assignment": "off",
      "preserve-caught-error": "off",
      "@typescript-eslint/adjacent-overload-signatures": "error",
      "@typescript-eslint/array-type": ["error", { default: "generic" }],
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/class-literal-property-style": "error",
      "@typescript-eslint/explicit-function-return-type": "error",
      // The ESM build is made from the same source and has none of these.
      "no-restricted-globals": [
        "error",
        ...["require", "module", "exports", "__dirname", "__filename"].map(
          (name) => ({
            name,
            message:
              "Not defined in the ESM build. Load a package with utils/node-require.ts.",
          }),
        ),
      ],
    },
  },
  {
    // The v5 API stays apart from v4 and from Node: it runs on Workers
    // without nodejs_compat (tsconfig.next-neutral.json checks the types).
    files: ["src/next/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "^node:|^(fs|path|http|https|net|os|util|stream|crypto|events|url|module|child_process)$",
              message: "src/next runs on every runtime: no Node built-ins.",
            },
            {
              regex: "^reflect-metadata$",
              message:
                "src/next takes its dependencies from inject(), not from reflected types.",
            },
            {
              regex:
                "^\\.\\./(?!diagnostics/(framework-error|error-codes)\\.js$|error/error-type\\.js$)",
              message:
                "src/next imports nothing from v4 but the error catalogue, FrameworkError and the error type URIs.",
            },
          ],
        },
      ],
    },
  },
);
