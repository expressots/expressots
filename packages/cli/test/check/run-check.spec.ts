/**
 * `expressots check`: how the CLI runs an application as a check run and
 * what it makes of each way the run can end.
 *
 * The application is stood in for by small Node scripts that behave as
 * the framework does in a check run (they write the outcome to the file
 * named by EXPRESSOTS_CHECK_RESULT), or that misbehave in a specific way.
 * The framework's own side is tested in @expressots/adapter-express.
 */

import * as childProcess from "node:child_process";
import { spawnSync } from "../../../../scripts/test-support/child-process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildCheckCommand, describeFailure } from "../../src/check/cli";
import {
	mixedVersions,
	noCheckRuns,
	runCheck,
	supportsCheckRuns,
} from "../../src/check/run-check";
import { RANGE_5 } from "../../src/utils/version";

let dir: string;

beforeAll(() => {
	dir = mkdtempSync(path.join(tmpdir(), "expressots-check-spec-"));
});

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});

/** Run a stand-in application given as JavaScript source. */
function run(
	name: string,
	source: string,
	{
		timeoutMs = 20_000,
		listener,
	}: { timeoutMs?: number; listener?: string } = {},
) {
	const script = path.join(dir, `${name}.cjs`);
	writeFileSync(script, source);
	return runCheck({
		command: process.execPath,
		args: [script],
		cwd: dir,
		timeoutMs,
		showOutput: false,
		listener,
	});
}

/**
 * Let the time of the next check run start when the stand-in writes `file`, its
 * last act before it hangs, so that a busy machine has it running by then.
 * After 60 seconds it starts anyway, and the test says what is missing.
 */
function timeFrom(file: string, timeoutMs: number): { started: number } {
	const clock = { started: NaN };
	const later = global.setTimeout;
	const latest = Date.now() + 60_000;
	jest.spyOn(global, "setTimeout").mockImplementation(((
		act: () => void,
		ms?: number,
	) => {
		if (ms !== timeoutMs) return later(act, ms);
		const look = setInterval(() => {
			if (!existsSync(file) && Date.now() < latest) return;
			clearInterval(look);
			clock.started = Date.now();
			later(act, ms);
		}, 20);
		return look;
	}) as typeof setTimeout);
	return clock;
}

afterEach(() => {
	jest.restoreAllMocks();
});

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
	}, 30_000);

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
	}, 30_000);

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
	}, 30_000);

	it("does not pass an application that exits cleanly without reporting", async () => {
		const outcome = await run("silent", `process.exit(0);`);

		expect(outcome.ok).toBe(false);
		expect(outcome.error?.summary).toBe(
			"The application exited without reporting a result. It may not start through bootstrap() or listen().",
		);
	}, 30_000);

	it("names getRequestListener() where that starts the v4 half", async () => {
		const outcome = await run("v4-half", `process.exit(0);`, {
			listener: "src/main.ts",
		});

		expect(outcome.ok).toBe(false);
		expect(outcome.error?.summary).toBe(
			"The application exited without reporting a result. src/main.ts did not get to getRequestListener() in this check run, so the v4 half was not looked at. Call it in every run, under no condition.",
		);
	}, 30_000);

	it("names compat in the place of micro where v4's half ends on it", async () => {
		const micro = path.join(dir, "node_modules/@expressots/micro");
		const crash = `console.error("Error: Package subpath './node' is not defined by \\"exports\\" in @expressots/micro/package.json"); process.exit(1);`;
		const install = (name: string): void => {
			mkdirSync(micro, { recursive: true });
			writeFileSync(
				path.join(micro, "package.json"),
				JSON.stringify({ name, version: "5.0.0" }),
			);
		};
		install("@expressots/compat");
		try {
			expect((await run("wrong-micro", crash)).error).toMatchObject({
				code: "EXP4022",
				fix: 'Run npm install "@expressots/micro@^5.0.0".',
				output: expect.stringContaining("Package subpath"),
			});
			install("@expressots/micro");
			expect((await run("right-micro", crash)).error).toMatchObject({
				name: "CheckError",
				summary:
					"The application exited with code 1 before reporting a result.",
			});
		} finally {
			rmSync(micro, { recursive: true, force: true });
		}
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
	}, 30_000);

	it("stops an application that never finishes starting", async () => {
		const ready = path.join(dir, "hangs.ready");
		const clock = timeFrom(ready, 3_000);

		const outcome = await run(
			"hangs",
			`console.log("connecting to the database..."); setInterval(() => {}, 1000);
			require("node:fs").writeFileSync(${JSON.stringify(ready)}, "");`,
			{ timeoutMs: 3_000 },
		);

		expect(outcome.ok).toBe(false);
		expect(outcome.error?.summary).toBe(
			"The application did not finish starting within 3 seconds.",
		);
		expect(outcome.error?.output).toContain("connecting to the database");
		expect(Date.now() - clock.started).toBeLessThan(10_000);
	}, 90_000);

	it.each([
		["could not be started", "expressots-no-such-program", 20_000],
		["was stopped", process.execPath, 1_000],
	])(
		"answers once a process that %s has closed",
		async (_name, command, timeoutMs) => {
			const real = childProcess.spawn;
			const closed: Array<number | null> = [];
			jest.spyOn(
				jest.requireActual<typeof childProcess>("child_process"),
				"spawn",
			).mockImplementation(((...args: Parameters<typeof real>) =>
				real(...args).once("close", (status) =>
					closed.push(status),
				)) as typeof real);

			const outcome = await runCheck({
				command,
				args: ["-e", "setInterval(() => {}, 1000)"],
				cwd: dir,
				timeoutMs,
				showOutput: false,
			});

			expect(outcome.ok).toBe(false);
			expect(closed).toHaveLength(1);
		},
		30_000,
	);

	// `expressots check` does not start the application itself: it starts
	// `tsx`, which starts it. On Windows `tsx` is a `.cmd` file, so there
	// is a command interpreter in between as well. Stopping the launcher
	// must stop the application, or a check that timed out leaves it
	// running, and holding the output the CLI is waiting on.
	describe("through the tsx launcher, as the command runs it", () => {
		const bin = path.resolve(__dirname, "..", "..", "node_modules", ".bin");
		const pathKey =
			Object.keys(process.env).find(
				(key) => key.toLowerCase() === "path",
			) ?? "PATH";
		let savedPath: string | undefined;

		beforeAll(() => {
			savedPath = process.env[pathKey];
			process.env[pathKey] = `${bin}${path.delimiter}${savedPath ?? ""}`;
		});

		afterAll(() => {
			process.env[pathKey] = savedPath;
		});

		function isRunning(pid: number): boolean {
			try {
				process.kill(pid, 0);
				return true;
			} catch {
				return false;
			}
		}

		async function waitUntilGone(pid: number, withinMs: number) {
			const deadline = Date.now() + withinMs;
			while (isRunning(pid) && Date.now() < deadline) {
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
			return !isRunning(pid);
		}

		/** A stand-in application that does `rest`, then writes its process id. */
		function application(name: string, rest: string): string {
			const pidFile = path.join(dir, `${name}.pid`);
			writeFileSync(
				path.join(dir, `${name}.ts`),
				`import { writeFileSync } from "node:fs";
const pidFile: string = ${JSON.stringify(pidFile)};
console.log("connecting to the database...");
${rest}
writeFileSync(pidFile, String(process.pid));`,
			);
			return pidFile;
		}

		function check(name: string, timeoutMs: number) {
			return runCheck({
				command: "tsx",
				args: [`./${name}.ts`],
				cwd: dir,
				timeoutMs,
				showOutput: false,
			});
		}

		it("stops an application that never finishes starting", async () => {
			const pidFile = application(
				"tsx-hangs",
				"setInterval(() => {}, 1000);",
			);
			const clock = timeFrom(pidFile, 2_000);

			const outcome = await check("tsx-hangs", 2_000);

			expect(outcome.ok).toBe(false);
			expect(outcome.error?.summary).toBe(
				"The application did not finish starting within 2 seconds.",
			);
			expect(outcome.error?.output).toContain(
				"connecting to the database",
			);
			expect(Date.now() - clock.started).toBeLessThan(20_000);
			const pid = Number(readFileSync(pidFile, "utf8"));
			expect(pid).toBeGreaterThan(0);
			expect(await waitUntilGone(pid, 5_000)).toBe(true);
		}, 90_000);

		it("stops an application that ignores being asked to", async () => {
			const pidFile = application(
				"tsx-ignores",
				`process.on("SIGTERM", () => {});
process.on("SIGINT", () => {});
setInterval(() => {}, 1000);`,
			);
			const clock = timeFrom(pidFile, 3_000);

			const outcome = await check("tsx-ignores", 3_000);

			expect(outcome.ok).toBe(false);
			expect(Date.now() - clock.started).toBeLessThan(20_000);
			const pid = Number(readFileSync(pidFile, "utf8"));
			expect(pid).toBeGreaterThan(0);
			expect(await waitUntilGone(pid, 5_000)).toBe(true);
		}, 90_000);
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
	function project(
		name: string,
		withCheckRuns: boolean,
		as = "core",
	): string {
		const root = path.join(dir, name);
		const core = path.join(root, "node_modules", "@expressots", as);
		const lib = path.join(core, "lib", "cjs");
		require("node:fs").mkdirSync(path.join(lib, "application"), {
			recursive: true,
		});
		writeFileSync(
			path.join(core, "package.json"),
			JSON.stringify({
				name: `@expressots/${as}`,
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

	it("is true with v4's core beside v5, as @expressots/compat", () => {
		project("both", false);
		expect(supportsCheckRuns(project("both", true, "compat"))).toBe(true);
	});

	it("names the alias where the core of a v4 project is v5", () => {
		const root = project("forgotten", false);
		expect(noCheckRuns(root).fix).toContain("4.4.0");
		const next = path.join(
			root,
			"node_modules/@expressots/core/lib/cjs/next",
		);
		mkdirSync(next);
		writeFileSync(path.join(next, "app.js"), "");
		expect(noCheckRuns(root)).toMatchObject({
			code: "EXP1012",
			fix: `Set "@expressots/core": "npm:@expressots/compat@${RANGE_5}" in package.json, "@expressots/adapter-express" and "@expressots/shared" to "${RANGE_5}", and install (with npm: npm install "@expressots/core@npm:@expressots/compat@${RANGE_5}").`,
		});
	});

	it("is false when the framework is not installed", () => {
		expect(supportsCheckRuns(path.join(dir, "empty"))).toBe(false);
	});
});

describe("mixedVersions", () => {
	/** A project folder with these packages: folder, then name and version. */
	function project(packages: Record<string, [string, string]>): string {
		const root = mkdtempSync(path.join(dir, "mix-"));
		for (const [folder, [name, version]] of Object.entries(packages)) {
			const at = path.join(root, "node_modules/@expressots", folder);
			mkdirSync(at, { recursive: true });
			writeFileSync(
				path.join(at, "package.json"),
				JSON.stringify({ name: `@expressots/${name}`, version }),
			);
		}
		return root;
	}

	it("names the adapter that brings a core 4 beside compat 5", () => {
		const root = project({
			core: ["compat", "5.0.0"],
			"adapter-express": ["adapter-express", "4.6.2"],
		});
		expect(mixedVersions(root)).toEqual({
			summary:
				"@expressots/adapter-express is 4.6.2, beside @expressots/compat 5.0.0.",
			why: expect.stringContaining("@OnEvent"),
			fix: `Set "@expressots/adapter-express" and "@expressots/shared" to "${RANGE_5}" in package.json and install.`,
			code: "EXP4018",
		});
	});

	it("names all three where core is v5 itself", () => {
		const root = project({
			core: ["core", "5.0.0-rc.1"],
			"adapter-express": ["adapter-express", "4.6.2"],
		});
		expect(mixedVersions(root)?.fix).toBe(
			`Set "@expressots/core": "npm:@expressots/compat@${RANGE_5}" in package.json, "@expressots/adapter-express" and "@expressots/shared" to "${RANGE_5}", and install (with npm: npm install "@expressots/core@npm:@expressots/compat@${RANGE_5}").`,
		);
	});

	it.each([
		["pnpm-lock.yaml", "pnpm"],
		["yarn.lock", "yarn"],
		["bun.lock", "bun"],
	])("with %s, names the install line of %s", (lock, manager) => {
		const root = project({
			core: ["core", "5.0.0"],
			"adapter-express": ["adapter-express", "4.6.2"],
		});
		writeFileSync(path.join(root, lock), "");
		const { fix } = mixedVersions(root)!;
		expect(fix).toContain(`and install (${manager} install).`);
		expect(fix).not.toMatch(/npm install "/);
	});

	it("finds compat beside v5, under its own name", () => {
		const root = project({
			core: ["core", "4.6.2"],
			compat: ["compat", "5.1.0"],
			"adapter-express": ["adapter-express", "4.6.2"],
		});
		expect(mixedVersions(root)?.code).toBe("EXP4018");
	});

	it.each([
		["all on 5", ["compat", "5.0.0"], "5.0.0"],
		["all on 4", ["core", "4.6.2"], "4.6.2"],
	] as const)("says nothing with %s", (_, [name, version], adapter) => {
		const root = project({
			core: [name, version],
			"adapter-express": ["adapter-express", adapter],
		});
		expect(mixedVersions(root)).toBeUndefined();
	});

	it("says nothing where the adapter is not installed", () => {
		expect(
			mixedVersions(project({ core: ["core", "5.0.0"] })),
		).toBeUndefined();
	});
});

describe("buildCheckCommand", () => {
	it("runs the entry point once with tsx, as dev does without the watcher", () => {
		expect(buildCheckCommand("node", "src", "main", dir)).toEqual({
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

// The stand-in for tsx is a script Windows would not run.
(process.platform === "win32" ? it.skip : it)(
	"checks a v4 project with its own tsx, where PATH has none",
	() => {
		const root = path.join(dir, "global");
		const write = (file: string, text: string, mode?: number): void => {
			const at = path.join(root, file);
			mkdirSync(path.dirname(at), { recursive: true });
			writeFileSync(at, text, { mode });
		};
		const core = "node_modules/@expressots/core";
		write(`${core}/package.json`, "{}");
		write(`${core}/lib/cjs/application/check-run.js`, "");
		write("package.json", "{}");
		write(
			"expressots.config.ts",
			'export default { entryPoint: "main", sourceRoot: "src" };\n',
		);
		write(
			"node_modules/.bin/tsx",
			`#!${process.execPath}
require("fs").writeFileSync(process.env.EXPRESSOTS_CHECK_RESULT, JSON.stringify({ ok: process.argv[2] === "./src/main.ts", routes: 7 }));
`,
			0o755,
		);
		const { status, stdout } = spawnSync(
			process.execPath,
			[
				path.resolve(__dirname, "../../bin/cli.js"),
				"check",
				"--json",
				"--runtime",
				"node",
			],
			{ cwd: root, encoding: "utf8", env: { ...process.env, PATH: dir } },
		);
		expect(JSON.parse(stdout)).toEqual({ ok: true, routes: 7 });
		expect(status).toBe(0);
	},
	130_000,
);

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
