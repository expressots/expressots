/**
 * An install that fails leaves a project that is ready but for its packages:
 * it has its own name, not the template's.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CLI = path.resolve(__dirname, "../../bin/cli.js");

let cwd: string;
beforeEach(() => {
	cwd = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-install-"));
});
afterEach(() => {
	fs.rmSync(cwd, { recursive: true, force: true });
});

it.each([
	["application", ["--compat"]],
	[
		"application, another preset",
		["--compat", "-t", "application", "-s", "minimal"],
	],
	["application with events", ["--compat", "-t", "application", "--events"]],
	["micro", ["--compat", "-t", "micro"]],
	[
		"micro on Cloudflare",
		["--compat", "-t", "micro", "--target", "cloudflare"],
	],
	["v5", []],
	["a directory", ["--compat", "-t", "micro", "-d", "apps"]],
])(
	"%s: a failed install leaves the project's name",
	(_what, flags) => {
		const { status, stdout, stderr } = spawnSync(
			process.execPath,
			[CLI, "new", "my-api", "-p", "npm", ...flags],
			{
				cwd,
				encoding: "utf8",
				env: {
					...process.env,
					EXPRESSOTS_DEV: "1",
					EXPRESSOTS_USE_LOCAL_TEMPLATES: "1",
					EXPRESSOTS_SKIP_INSTALL: "",
					// The real npm, with nothing to install from.
					npm_config_offline: "true",
					npm_config_cache: path.join(cwd, "cache"),
				},
			},
		);
		expect(`${stdout}${stderr}`).toContain("npm install failed");
		expect(status).not.toBe(0);
		const root = path.join(
			cwd,
			flags.includes("-d") ? "apps" : "",
			"my-api",
		);
		expect(
			JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
				.name,
		).toBe("my-api");
	},
	130_000,
);
