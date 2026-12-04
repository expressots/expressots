// @ts-check
import { builtinModules } from "node:module";
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  {
    ignores: [
      "lib/**",
      "node_modules/**",
      "test/**",
      "jest.config.ts",
      "**/*.spec.ts",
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
        project: ["./tsconfig.cjs.json", "./tsconfig.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { caughtErrors: "none" }],
      "no-useless-assignment": "off",
      "preserve-caught-error": "off",
      "@typescript-eslint/array-type": ["error", { default: "generic" }],
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/explicit-function-return-type": "error",
    },
  },
  {
    // Everything but the Node adapter runs on Workers, Deno and edge
    // runtimes, which have none of Node's modules. A Node import here is a
    // lint error, not a Worker that fails to build or throws at runtime.
    files: ["src/**/*.ts"],
    ignores: ["src/node/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: `^(node:.*|${builtinModules.join("|")})(/.*)?$`,
              message:
                "The runtime-neutral core imports nothing from Node. Node-only code belongs in src/node/.",
            },
          ],
        },
      ],
    },
  },
);
