/**
 * `expressots new -p yarn` calls the Yarn on PATH, of any version. Yarn 2 and
 * later stop at `--ignore-engines`, so Yarn 1 is told in its environment.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CLI = path.resolve(__dirname, "../../bin/cli.js");

let cwd: string;
beforeEach(() => {
	cwd = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-yarn-"));
});
afterEach(() => {
	fs.rmSync(cwd, { recursive: true, force: true });
});

// The stand-in for Yarn is a script that only a POSIX system starts.
const onPosix = process.platform === "win32" ? it.skip : it;

onPosix(
	"installs with no option that a later Yarn refuses",
	() => {
		const bin = path.join(cwd, "bin");
		fs.mkdirSync(bin);
		fs.writeFileSync(
			path.join(bin, "yarn"),
			`#!/bin/sh\necho "$* $npm_config_ignore_engines" > "${cwd}/call"\n`,
			{ mode: 0o755 },
		);
		const { status, stdout, stderr } = spawnSync(
			process.execPath,
			[CLI, "new", "my-api", "-p", "yarn", "-t", "micro"],
			{
				cwd,
				encoding: "utf8",
				env: {
					...process.env,
					PATH: `${bin}${path.delimiter}${process.env.PATH}`,
					EXPRESSOTS_DEV: "1",
					EXPRESSOTS_USE_LOCAL_TEMPLATES: "1",
					EXPRESSOTS_SKIP_INSTALL: "",
				},
			},
		);
		expect(`${status} ${stdout}${stderr}`).toMatch(/^0 /);
		expect(fs.readFileSync(path.join(cwd, "call"), "utf8")).toBe(
			"install --silent true\n",
		);
	},
	60_000,
);
