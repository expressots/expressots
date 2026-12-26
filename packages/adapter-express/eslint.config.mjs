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
      "vitest.config.ts",
      "jest.config.ts",
      "commitlint.config.ts",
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
      // Kept as they were before the ESLint 10 / typescript-eslint 8 upgrade:
      // v8 reports unused `catch` bindings by default, and ESLint 10 added
      // these two rules to its recommended set.
      "@typescript-eslint/no-unused-vars": ["error", { caughtErrors: "none" }],
      "no-useless-assignment": "off",
      "preserve-caught-error": "off",
      // New in typescript-eslint 8's recommended set; allow the existing idioms.
      "@typescript-eslint/no-unused-expressions": [
        "error",
        { allowShortCircuit: true, allowTernary: true },
      ],
      "@typescript-eslint/adjacent-overload-signatures": "error",
      "@typescript-eslint/array-type": ["error", { default: "generic" }],
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/class-literal-property-style": "error",
      "@typescript-eslint/explicit-function-return-type": "error",
      // The ESM build is made from the same source and has none of these.
      "no-restricted-globals": [
        "error",
        ...["require", "module", "exports", "__dirname", "__filename"].map((name) => ({
          name,
          message: "Not defined in the ESM build. Use createRequire() from node:module.",
        })),
      ],
      // This package ships a CJS build and an ESM build. From the CJS one,
      // `import("@expressots/core")` loads core's ESM build: a second copy
      // of the framework, with its own registries. Import it statically.
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportExpression[source.value=/^@expressots\\/(core|compat|shared)$/]",
          message:
            "Import @expressots/core and @expressots/shared statically: a dynamic import from the CJS build loads a second copy of the package.",
        },
      ],
    },
  },
);
