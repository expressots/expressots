import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "../../../../scripts/test-support/child-process";

// A process gets 120 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(130_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");
let empty: string;

beforeAll(() => {
	empty = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-wrong-"));
});
afterAll(() => fs.rmSync(empty, { recursive: true, force: true }));

const call = (...args: Array<string>) =>
	spawnSync(process.execPath, [CLI, ...args], {
		cwd: empty,
		encoding: "utf8",
		env: { ...process.env, NO_COLOR: "1" },
	});

describe("a wrong call", () => {
	it.each([
		["check --jsn", "no option --jsn", "expressots check --json"],
		["check --jsn --json", "no option --jsn", "expressots check --json"],
		[
			"new x --packge npm",
			"no option --packge",
			"expressots new x --package-manager npm",
		],
		["build --foo", "no option --foo", "expressots build --help"],
		["check extra", `the argument "extra"`, "expressots check --help"],
		["chek --json", "Unknown command [chek]", "expressots check --json"],
		["zzzzzz", "Unknown command [zzzzzz]", "expressots help"],
		[
			"generate",
			"needs what to generate",
			"expressots generate service user",
		],
		[
			"generate service",
			"needs a name",
			"expressots generate service user",
		],
		[
			"g controller",
			"needs a name",
			"expressots generate controller my-controller",
		],
	])("%s", (line, summary, fix) => {
		const { status, stdout, stderr } = call(...line.split(" "));
		expect(stderr).toContain(summary);
		expect(stderr.trimEnd().split("\n").at(-1)).toBe(`  Fix: ${fix}`);
		expect(stderr).not.toMatch(/^\s+at /m);
		expect(stdout).toBe("");
		expect(status).toBe(1);
	});

	it.each([
		["check", "--json"],
		["dev"],
		["prod"],
		["generate", "service", "pay"],
	])("%s in an empty folder says where to go", (...args) => {
		const { status, stdout, stderr } = call(...args);
		expect(stderr).toContain("No expressots.config.ts in");
		expect(stderr).toContain("expressots new my-app");
		expect(stdout).toBe("");
		expect(status).toBe(1);
	});
});
