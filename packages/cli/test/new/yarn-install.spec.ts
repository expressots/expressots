/**
 * `expressots new -p yarn` calls the Yarn on PATH, of any version. Yarn 2 and
 * later stop at `--ignore-engines`, so Yarn 1 is told in its environment, and
 * only they get a .yarnrc.yml.
 */

import { spawnSync } from "../../../../scripts/test-support/child-process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { quarantineFix, YARNRC } from "../../src/new/yarnrc";

// A process gets 120 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(130_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");
const YARNRC_JS = path.resolve(__dirname, "../../bin/new/yarnrc.js");

let cwd: string;
let env: NodeJS.ProcessEnv;
beforeEach(() => {
	cwd = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-yarn-"));
});
afterEach(() => {
	fs.rmSync(cwd, { recursive: true, force: true });
});

/** Put a stand-in for Yarn first on PATH. */
function standIn(version: string, install = ""): void {
	const bin = path.join(cwd, "bin");
	fs.mkdirSync(bin);
	fs.writeFileSync(
		path.join(bin, "yarn"),
		`#!/bin/sh
if [ "$1" = "--version" ]; then echo ${version}; exit; fi
echo "$* $npm_config_ignore_engines" > "${cwd}/call"
${install}
`,
		{ mode: 0o755 },
	);
	env = {
		...process.env,
		PATH: `${bin}${path.delimiter}${process.env.PATH}`,
	};
}

const expressotsNew = () =>
	spawnSync(
		process.execPath,
		[CLI, "new", "my-api", "-p", "yarn", "--compat", "-t", "micro"],
		{
			cwd,
			encoding: "utf8",
			env: {
				...env,
				EXPRESSOTS_DEV: "1",
				EXPRESSOTS_USE_LOCAL_TEMPLATES: "1",
				EXPRESSOTS_SKIP_INSTALL: "",
			},
		},
	);

// In a process of its own: Jest's process.env does not reach a child process.
const writeYarnrc = () =>
	spawnSync(
		process.execPath,
		["-e", `require(${JSON.stringify(YARNRC_JS)}).writeYarnrc(".")`],
		{ cwd, env },
	);

// The stand-in is a script that only a POSIX system starts.
const onPosix = process.platform === "win32" ? describe.skip : describe;

onPosix("yarn", () => {
	it("Yarn 4: no option that it refuses, and node_modules", () => {
		standIn("4.19.0");
		const { status, stdout, stderr } = expressotsNew();
		expect(`${status} ${stdout}${stderr}`).toMatch(/^0 /);
		expect(fs.readFileSync(path.join(cwd, "call"), "utf8")).toBe(
			"install --silent true\n",
		);
		expect(
			fs.readFileSync(path.join(cwd, "my-api", ".yarnrc.yml"), "utf8"),
		).toBe("nodeLinker: node-modules\n");
	});

	it("names the fix when Yarn refuses a version for its age", () => {
		standIn(
			"4.19.0",
			`echo '➤ YN0016: │ @expressots/core@npm:4.6.1: All versions satisfying "4.6.1" are quarantined'; exit 1`,
		);
		const { status, stdout } = expressotsNew();
		expect(status).not.toBe(0);
		expect(stdout).toContain("younger than its npmMinimalAgeGate");
		expect(stdout).toContain("npmPreapprovedPackages:");
	});

	it("Yarn 1 gets no .yarnrc.yml", () => {
		standIn("1.22.22");
		expect(writeYarnrc().status).toBe(0);
		expect(fs.existsSync(path.join(cwd, ".yarnrc.yml"))).toBe(false);
	});

	it.each(["2.4.3", "4.19.0"])("Yarn %s gets one", (version) => {
		standIn(version);
		expect(writeYarnrc().status).toBe(0);
		expect(fs.readFileSync(path.join(cwd, ".yarnrc.yml"), "utf8")).toBe(
			YARNRC,
		);
	});

	it("leaves a .yarnrc.yml that is there", () => {
		standIn("4.19.0");
		fs.writeFileSync(path.join(cwd, ".yarnrc.yml"), "nodeLinker: pnp\n");
		expect(writeYarnrc().status).toBe(0);
		expect(fs.readFileSync(path.join(cwd, ".yarnrc.yml"), "utf8")).toBe(
			"nodeLinker: pnp\n",
		);
	});
});

it("has no advice for another failure", () => {
	expect(quarantineFix("YN0001: │ RequestError")).toBeUndefined();
});
