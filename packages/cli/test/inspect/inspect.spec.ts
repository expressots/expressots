/**
 * `expressots inspect`: the thin command in front of the Studio scanner.
 * What the report holds is tested with the scanner, in
 * @expressots/studio-agent.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
	buildInspectArgs,
	missingStudioMessage,
	studioBinPath,
} from "../../src/inspect/cli";

const CLI = path.resolve(__dirname, "../../bin/cli.js");

describe("buildInspectArgs", () => {
	it("scans ./src and prints text by default", () => {
		expect(buildInspectArgs({})).toEqual(["inspect", "--src", "./src"]);
	});

	it("passes the source folder and the JSON switch on", () => {
		expect(buildInspectArgs({ src: "./api", json: true })).toEqual([
			"inspect",
			"--src",
			"./api",
			"--json",
		]);
	});
});

describe("studioBinPath", () => {
	it("is the project's own bin", () => {
		expect(studioBinPath("/work/app", "linux")).toBe(
			path.resolve("/work/app", "node_modules/.bin/expressots-studio"),
		);
	});

	it("is the .cmd shim on Windows", () => {
		expect(studioBinPath("/work/app", "win32")).toBe(
			path.resolve(
				"/work/app",
				"node_modules/.bin/expressots-studio.cmd",
			),
		);
	});
});

describe("missingStudioMessage", () => {
	it.each([
		["npm", "npm install --save-dev @expressots/studio"],
		["pnpm", "pnpm add --save-dev @expressots/studio"],
		["yarn", "yarn add --dev @expressots/studio"],
		["bun", "bun add --dev @expressots/studio"],
	])("gives the install command for %s", (packageManager, command) => {
		expect(missingStudioMessage(packageManager)).toEqual([
			"expressots inspect reads the project with @expressots/studio, which is not installed here.",
			`Install it: ${command}`,
		]);
	});
});

describe("expressots inspect in a project without Studio", () => {
	let dir: string;

	beforeAll(() => {
		dir = mkdtempSync(path.join(tmpdir(), "expressots-inspect-spec-"));
	});

	afterAll(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("says what is missing, exits 1, installs nothing and prints nothing to stdout", () => {
		const result = spawnSync(process.execPath, [CLI, "inspect", "--json"], {
			cwd: dir,
			encoding: "utf8",
			env: { ...process.env, NO_COLOR: "1" },
		});

		expect(result.status).toBe(1);
		expect(result.stdout).toBe("");
		expect(result.stderr).toContain(
			"@expressots/studio, which is not installed here",
		);
		expect(result.stderr).toContain("Install it:");
	}, 130_000);
});
