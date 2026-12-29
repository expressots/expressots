import { spawnSync } from "../../../../scripts/test-support/child-process";
import path from "node:path";

// A process gets 120 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(130_000);

const CLI = path.resolve(__dirname, "../../bin/cli.js");

describe("expressots --version", () => {
	it("prints a semver version with --version", () => {
		const result = spawnSync(process.execPath, [CLI, "--version"], {
			encoding: "utf8",
		});

		expect(result.status).toBe(0);
		const out = `${result.stdout}\n${result.stderr}`;
		expect(out).toMatch(/\d+\.\d+\.\d+/);
	});

	it("prints a semver version with -V alias", () => {
		const result = spawnSync(process.execPath, [CLI, "-V"], {
			encoding: "utf8",
		});

		expect(result.status).toBe(0);
		const out = `${result.stdout}\n${result.stderr}`;
		expect(out).toMatch(/\d+\.\d+\.\d+/);
	});
});
