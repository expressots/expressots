// @ts-check
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
	{
		ignores: [
			"bin/**",
			"dist/**",
			"node_modules/**",
			"expressots.config.ts",
			"commitlint.config.ts",
			"jest.config.ts",
			"coverage/**",
			"scripts/**",
			"test/**/*.spec.ts",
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
				project: ["./tsconfig.json"],
				tsconfigRootDir: import.meta.dirname,
			},
		},
		rules: {
			// ESLint 10 added these two to its recommended set; not adopted here.
			"no-useless-assignment": "off",
			"preserve-caught-error": "off",
			// New in typescript-eslint 8's recommended set; allow the existing idioms.
			"@typescript-eslint/no-unused-expressions": [
				"error",
				{ allowShortCircuit: true, allowTernary: true },
			],
			"@typescript-eslint/explicit-function-return-type": "off",
			"@typescript-eslint/explicit-module-boundary-types": "off",
			"@typescript-eslint/no-explicit-any": "off",
			"@typescript-eslint/no-unused-vars": "off",
			"@typescript-eslint/no-empty-function": "off",
			"no-async-promise-executor": "off",
		},
	},
);
