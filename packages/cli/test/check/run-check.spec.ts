/**
 * `expressots check`: how the CLI runs an application as a check run and
 * what it makes of each way the run can end.
 *
 * The application is stood in for by small Node scripts that behave as
 * the framework does in a check run (they write the outcome to the file
 * named by EXPRESSOTS_CHECK_RESULT), or that misbehave in a specific way.
 * The framework's own side is tested in @expressots/adapter-express.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildCheckCommand, describeFailure } from "../../src/check/cli";
import { runCheck, supportsCheckRuns } from "../../src/check/run-check";

let dir: string;

beforeAll(() => {
	dir = mkdtempSync(path.join(tmpdir(), "expressots-check-spec-"));
});

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

/** Run a stand-in application given as JavaScript source. */
function run(name: string, source: string, timeoutMs = 20_000) {
	const script = path.join(dir, `${name}.cjs`);
	writeFileSync(script, source);
	return runCheck({
		command: process.execPath,
		args: [script],
		cwd: dir,
		timeoutMs,
		showOutput: false,
	});
}

const report = (outcome: object): string =>
	`require("node:fs").writeFileSync(process.env.EXPRESSOTS_CHECK_RESULT, ${JSON.stringify(JSON.stringify(outcome))});`;

describe("runCheck", () => {
	it("asks the application for a check run", async () => {
		const outcome = await run(
			"asks",
			`if (process.env.EXPRESSOTS_CHECK !== "1") process.exit(9);
			${report({ ok: true, controllers: 2, routes: 5, providers: 7, durationMs: 12 })}`,
		);

		expect(outcome).toEqual({
			ok: true,
			controllers: 2,
			routes: 5,
			providers: 7,
			durationMs: 12,
		});
	});

	it("returns the failure the framework reported, with its code and fix", async () => {
		const error = {
			name: "FrameworkError",
			code: "EXP1001",
			summary: "No matching bindings found for serviceIdentifier: Mailer",
			message:
				"No matching bindings found for serviceIdentifier: Mailer\n  Fix: add @provide(Mailer) to the Mailer class.\n  Code: EXP1001",
			requestedBy: "UserService (constructor argument 0)",
			fix: "add @provide(Mailer) to the Mailer class.",
		};

		const outcome = await run(
			"reported-failure",
			`${report({ ok: false, error })} process.exit(1);`,
		);

		expect(outcome).toEqual({ ok: false, error });
	});

	it("explains a crash that reported nothing, with the application's last output", async () => {
		const outcome = await run(
			"crash",
			`console.error("SyntaxError: Unexpected token in main.ts"); process.exit(3);`,
		);

		expect(outcome.ok).toBe(false);
		expect(outcome.error).toMatchObject({
			name: "CheckError",
			summary:
				"The application exited with code 3 before reporting a result.",
		});
		expect(outcome.error?.output).toContain("Unexpected token in main.ts");
	});

	it("does not pass an application that exits cleanly without reporting", async () => {
		const outcome = await run("silent", `process.exit(0);`);

		expect(outcome.ok).toBe(false);
		expect(outcome.error?.summary).toContain(
			"exited without reporting a result",
		);
	});

	it("does not pass a run that reported success and then failed", async () => {
		const outcome = await run(
			"late-failure",
			`${report({ ok: true, controllers: 1 })} process.exit(2);`,
		);

		expect(outcome.ok).toBe(false);
		expect(outcome.error?.summary).toContain(
			"reported a passing check and then exited with code 2",
		);
	});

	it("stops an application that never finishes starting", async () => {
		const started = Date.now();

		const outcome = await run(
			"hangs",
			`console.log("connecting to the database..."); setInterval(() => {}, 1000);`,
			700,
		);

		expect(outcome.ok).toBe(false);
		expect(outcome.error?.summary).toBe(
			"The application did not finish starting within 1 seconds.",
		);
		expect(outcome.error?.output).toContain("connecting to the database");
		expect(Date.now() - started).toBeLessThan(10_000);
	});

	it("reports a program that cannot be started", async () => {
		const outcome = await runCheck({
			command: "expressots-no-such-program",
			args: [],
			cwd: dir,
			timeoutMs: 5_000,
			showOutput: false,
		});

		expect(outcome.ok).toBe(false);
		expect(outcome.error?.summary).toContain(
			"Could not start expressots-no-such-program",
		);
	});
});

describe("supportsCheckRuns", () => {
	/** A project folder with a stand-in @expressots/core installed. */
	function project(name: string, withCheckRuns: boolean): string {
		const root = path.join(dir, name);
		const core = path.join(root, "node_modules", "@expressots", "core");
		const lib = path.join(core, "lib", "cjs");
		require("node:fs").mkdirSync(path.join(lib, "application"), {
			recursive: true,
		});
		writeFileSync(
			path.join(core, "package.json"),
			JSON.stringify({
				name: "@expressots/core",
				main: "lib/cjs/index.js",
			}),
		);
		writeFileSync(path.join(lib, "index.js"), "");
		if (withCheckRuns) {
			writeFileSync(path.join(lib, "application", "check-run.js"), "");
		}
		return root;
	}

	it("is true when the installed framework has check runs", () => {
		expect(supportsCheckRuns(project("new-core", true))).toBe(true);
	});

	it("is false for an older framework, which would start for real", () => {
		expect(supportsCheckRuns(project("old-core", false))).toBe(false);
	});

	it("is false when the framework is not installed", () => {
		expect(supportsCheckRuns(path.join(dir, "empty"))).toBe(false);
	});
});

describe("buildCheckCommand", () => {
	it("runs the entry point once with tsx, as dev does without the watcher", () => {
		expect(buildCheckCommand("node", "src", "main")).toEqual({
			command: "tsx",
			args: ["./src/main.ts"],
		});
	});

	it("runs it with Bun when that is the runtime", () => {
		expect(buildCheckCommand("bun", "api", "server")).toEqual({
			command: "bun",
			args: ["./api/server.ts"],
		});
	});
});

describe("describeFailure", () => {
	it("gives the message, then the application's last output", () => {
		expect(
			describeFailure({
				ok: false,
				error: {
					name: "CheckError",
					summary: "The application exited with code 3.",
					message: "The application exited with code 3.",
					output: "SyntaxError: Unexpected token",
				},
			}),
		).toEqual([
			"Check failed: The application exited with code 3.",
			"",
			"Last output from the application:",
			"SyntaxError: Unexpected token",
		]);
	});
});
