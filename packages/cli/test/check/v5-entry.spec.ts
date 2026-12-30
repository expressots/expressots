/**
 * v4's API under the name of @expressots/micro, in a v5 project where only
 * main.ts imports that: `check` loads the app file without it.
 */

import * as path from "node:path";
import { CLI, CONFIG, folder, run, tsconfig } from "../support/v5-project";

// It starts the CLI, and through it tsx.
jest.setTimeout(90_000);

const manifest = (name: string): string =>
	JSON.stringify({ name, version: "5.0.0", main: "index.js" });
const MICRO = "exports.HttpError = class extends Error {};";

const project = (micro: string, main: string, config = CONFIG): string =>
	folder({
		"package.json": `{"dependencies":{"@expressots/core":"^5.0.0","@expressots/micro":"npm:${micro}@5.0.0"}}`,
		"expressots.config.ts": config,
		"tsconfig.json": tsconfig("standard"),
		"src/app.ts": `import { createApp } from "@expressots/core";\nexport const app = createApp();\n`,
		"src/main.ts": main,
		"node_modules/@expressots/core/package.json":
			manifest("@expressots/core"),
		"node_modules/@expressots/core/index.js": `const { HttpError } = require("@expressots/micro");
exports.AppError = class extends HttpError {};
exports.createApp = () => ({
	handler() {},
	describe: () => ({ modules: [], routes: [], providers: [] }),
});
`,
		// Core has a micro of its own, as npm installs one.
		"node_modules/@expressots/core/node_modules/@expressots/micro/package.json":
			manifest("@expressots/micro"),
		"node_modules/@expressots/core/node_modules/@expressots/micro/index.js":
			MICRO,
		"node_modules/@expressots/micro/package.json": manifest(micro),
		"node_modules/@expressots/micro/index.js": MICRO,
	});

/** The loader alone does not look at main.ts: this is the command. */
const check = async (dir: string): Promise<unknown> => {
	const { stdout } = await run([CLI, "check", "--json"], dir, {
		PATH: `${path.resolve(__dirname, "../../node_modules/.bin")}${path.delimiter}${process.env.PATH}`,
	});
	return JSON.parse(stdout);
};

const SERVE = `import { serve } from "@expressots/micro/node";\nvoid serve;\n`;

it("fails where main.ts gets v4's API in the place of micro, and nowhere else", async () => {
	const outcomes = await Promise.all(
		[
			project("@expressots/compat", SERVE),
			project(
				"@expressots/compat",
				SERVE,
				CONFIG.replace("sourceRoot", 'entryPoint: "main", sourceRoot'),
			),
			project("@expressots/compat", ""),
			project("@expressots/micro", SERVE),
		].map(check),
	);
	const wrong = {
		ok: false,
		error: {
			code: "EXP4022",
			requestedBy: "node_modules/@expressots/micro/package.json",
			fix: 'Run npm install "@expressots/micro@^5.0.0".',
		},
	};
	expect(outcomes).toMatchObject([wrong, wrong, { ok: true }, { ok: true }]);
});
