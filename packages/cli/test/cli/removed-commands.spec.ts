import { spawnSync } from "../../../../scripts/test-support/child-process";
import path from "node:path";

// A process gets 120 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(130_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");

it.each([
	[["templates", "list"], 'Use "containerize", "cicd" or "migrate"'],
	[["tpl"], 'Use "containerize", "cicd" or "migrate"'],
	[["templates", "--help"], 'Use "containerize", "cicd" or "migrate"'],
	[["run"], 'Use "dev", "prod" or "build"'],
	[
		["containerize", "docker", "--preset", "dev"],
		"expressots containerize docker development",
	],
])("%j is gone, and one line names what to use", (args, fix) => {
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		[CLI, ...args],
		{ encoding: "utf8" },
	);
	const lines = `${stdout}${stderr}`.trim().split("\n");
	expect(status).toBe(1);
	expect(lines).toHaveLength(1);
	expect(lines[0]).toContain(fix);
});
