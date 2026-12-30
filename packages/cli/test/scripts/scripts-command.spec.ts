/**
 * `expressots scripts`: which scripts run, with what, and how it ends.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "../../../../scripts/test-support/child-process";

// A process gets 120 s, and some tests start several; one that hangs shows its output.
jest.setTimeout(250_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");

let cwd: string;

beforeEach(() => {
	cwd = fs.mkdtempSync(path.join(os.tmpdir(), "ex-scripts-"));
	project({
		one: `node -e "console.log('ran one')"`,
		three: `node -e "console.log('ran three'); process.exit(3)"`,
		four: `node -e "console.log('ran four'); process.exit(4)"`,
	});
});

afterEach(() => {
	fs.rmSync(cwd, { recursive: true, force: true });
});

function project(scripts: Record<string, string>): void {
	fs.writeFileSync(
		path.join(cwd, "package.json"),
		JSON.stringify({ name: "scripts-test", scripts }),
	);
}

function scripts(args: string[], env: NodeJS.ProcessEnv = {}) {
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		[CLI, "scripts", ...args],
		{
			cwd,
			encoding: "utf8",
			env: { ...process.env, NO_COLOR: "1", ...env },
		},
	);
	const ran = [...stdout.matchAll(/^ran (\w+)/gm)].map(([, name]) => name);
	return { status, ran, stderr };
}

describe("expressots scripts", () => {
	it("runs with npm when there is no lock file", () => {
		expect(scripts(["one"])).toMatchObject({ status: 0, ran: ["one"] });
	});

	it("ends with the exit code of the script that failed", () => {
		const { status, stderr } = scripts(["three"]);
		expect(status).toBe(3);
		expect(stderr).toContain("three failed with exit code 3");
	});

	it("runs all in order, and ends with the code of the first that failed", () => {
		expect(scripts(["three", "one", "four"])).toMatchObject({
			status: 3,
			ran: ["three", "one", "four"],
		});
	});

	it("runs the rest beside an unknown name, names the scripts there are, and ends with 1", () => {
		const { status, ran, stderr } = scripts(["tset", "one"]);
		expect({ status, ran }).toEqual({ status: 1, ran: ["one"] });
		expect(stderr).toContain("not found in package.json: tset");
		expect(stderr).toContain("one, three, four");
	});

	it("ends with 1 when the project has no scripts to run by name", () => {
		project({});
		expect(scripts(["one"]).status).toBe(1);
	});

	it("says so when the package manager of the lock file is not installed", () => {
		fs.writeFileSync(path.join(cwd, "yarn.lock"), "");
		const { status, stderr } = scripts(["one"], { PATH: cwd, Path: cwd });
		expect(status).toBe(1);
		expect(stderr).toContain("yarn is not installed");
		expect(stderr).toContain("Fix: ");
	});
});
