import { spawnSync } from "../../../../scripts/test-support/child-process";
import path from "node:path";

const CLI = path.resolve(__dirname, "../../bin/cli.js");

describe("expressots new --help", () => {
	it("lists --compat with its options, package managers and presets", () => {
		const result = spawnSync(process.execPath, [CLI, "new", "--help"], {
			encoding: "utf8",
		});

		expect(result.status).toBe(0);
		const out = `${result.stdout}\n${result.stderr}`;

		for (const text of [
			"--compat",
			"application",
			"micro",
			"cloudflare",
			"npm",
			"pnpm",
			"graphql",
			"microservice",
			"minimal",
			"With -p nothing is asked",
		])
			expect(out).toContain(text);
		// Still accepted, and no longer needed.
		expect(out).not.toContain("--preview");
	});
});
