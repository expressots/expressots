/**
 * Runs an application as a check run and reads back what it reported.
 *
 * A check run is the application's own entry point started with
 * `EXPRESSOTS_CHECK=1`: the framework builds the container, resolves
 * every controller with its dependencies, and exits before it would
 * listen. The outcome arrives in a file the framework writes, so nothing
 * has to be picked out of the application's log output.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve as resolvePath } from "path";
import { stopProcessTree } from "../utils/process-tree";
import { safeSpawn } from "../utils/safe-spawn";
import { nodeTooOld } from "../utils/node-version";
import { refusalText } from "../utils/project-error";
import {
	installLine,
	packageManagerOf,
	packagesMissing,
	programMissing,
} from "../utils/project-packages";
import { RANGE_5 } from "../utils/version";
import type { CheckWarning, ListedControllers } from "./unlisted";

/** What stopped a check run, as the framework reports it. */
export interface CheckFailure {
	name: string;
	summary: string;
	message: string;
	code?: string;
	requestedBy?: string;
	dependencyChain?: Array<string>;
	why?: string;
	fix?: string;
	/** Last lines the application printed, when it reported nothing itself. */
	output?: string;
	/** In a project on both versions: where it is. `both` load what failed. */
	half?: "v4" | "v5" | "both";
}

/** A route of v4, as a check run reports it. */
export interface V4Route {
	method: string;
	path: string;
	controller?: string;
	handler?: string;
}

/** The outcome of a check run. */
export interface CheckOutcome {
	ok: boolean;
	controllers?: number;
	routes?: number;
	providers?: number;
	/** v5: modules, and routes open without a caller. */
	modules?: number;
	public?: number;
	durationMs?: number;
	/** v5: says so where the project has a v4 half that was not looked at. */
	notCovered?: string;
	/**
	 * In a project on both versions, v4's half: `ok` above is both, and the
	 * counts are v5's.
	 */
	v4?: CheckOutcome;
	/** v4, for `inspect`: the routes the check run registered. */
	served?: Array<V4Route>;
	/**
	 * What is worth a look and does not fail the check. The framework's own
	 * warnings are here for --json, since the application prints them:
	 * development warnings, and in v4 those logged in every environment.
	 */
	warnings?: Array<CheckWarning>;
	/** v5: what the loader tells `check`, which does not print it. */
	listed?: ListedControllers;
	/** v5, for `inspect` and `openapi`: the application's describe(). */
	description?: unknown;
	error?: CheckFailure;
}

export interface RunCheckOptions {
	/** Program that starts the application, e.g. `tsx`. */
	command: string;
	/** Its arguments, e.g. the entry point. */
	args: ReadonlyArray<string>;
	/** Project folder. */
	cwd: string;
	/** Give up after this many milliseconds. */
	timeoutMs: number;
	/** Let the application's output through instead of holding it back. */
	showOutput: boolean;
	/** Ask v4's framework for the routes it registered too. */
	withRoutes?: boolean;
	/** The file that starts v4 behind v5 with `getRequestListener()`, where that half is checked. */
	listener?: string;
	/** Told the process that was started, for a caller that may have to stop it. */
	onStart?: (pid: number) => void;
}

/** Lines of held-back output kept for a failure that reported nothing. */
const OUTPUT_TAIL_LINES = 40;

/** How long a process that was stopped may take to be gone, in milliseconds. */
const GONE_LIMIT_MS = 5_000;

function failure(summary: string, output?: string): CheckOutcome {
	return {
		ok: false,
		error: {
			name: "CheckError",
			summary,
			message: summary,
			...(output ? { output } : {}),
		},
	};
}

function tail(text: string): string {
	return text.trimEnd().split("\n").slice(-OUTPUT_TAIL_LINES).join("\n");
}

/**
 * Find a package a project would load: the nearest one in a `node_modules`
 * folder at or above the project folder, the way Node looks it up.
 *
 * @param cwd - Project folder.
 * @param name - Under `@expressots`.
 * @returns The package's folder, or `undefined` when none is installed.
 */
function findInstalled(cwd: string, name: string): string | undefined {
	let dir = resolvePath(cwd);
	for (;;) {
		const candidate = join(dir, "node_modules", "@expressots", name);
		if (existsSync(join(candidate, "package.json"))) return candidate;
		const parent = dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

/**
 * Whether the framework installed in a project understands check runs.
 *
 * An older one would ignore the request and start for real: it would
 * take the port, and stop whatever was already running on it. So this is
 * asked before anything is started.
 *
 * v4's core is `@expressots/core` up to 4.6. Since 5.0 it is
 * `@expressots/compat`, which a project installs under core's name or,
 * beside v5, under its own.
 *
 * @param cwd - Project folder.
 */
export function supportsCheckRuns(cwd: string): boolean {
	return ["core", "compat"].some((name) => {
		const found = findInstalled(cwd, name);
		return (
			found !== undefined &&
			existsSync(join(found, "lib", "cjs", "application", "check-run.js"))
		);
	});
}

/** What a v4 project on 5 sets beside core. */
const THE_OTHERS = `"@expressots/adapter-express" and "@expressots/shared" to "${RANGE_5}"`;

/** How a project stays on v4's API with 5.0, for its package manager. */
export function allOfV4(root: string): string {
	const core = `npm:@expressots/compat@${RANGE_5}`;
	// npm keeps the core of its lock file unless the line names the other.
	const install =
		packageManagerOf(root) === "npm"
			? `with npm: npm install "@expressots/core@${core}"`
			: installLine(root, root);
	return `Set "@expressots/core": "${core}" in package.json, ${THE_OTHERS}, and install (${install}).`;
}

/** Why a project cannot be started as a check run, in a failure's words. */
type Refusal = Required<Pick<CheckFailure, "summary" | "fix">> &
	Pick<CheckFailure, "code" | "why">;

/** What a project without check runs should install, and why. */
export function noCheckRuns(cwd: string): Refusal {
	const missing = packagesMissing(cwd);
	if (missing) return missing;
	const core = findInstalled(cwd, "core");
	return core !== undefined && existsSync(join(core, "lib/cjs/next/app.js"))
		? {
				summary:
					"This project is written for v4, and its @expressots/core is v5.",
				fix: allOfV4(cwd),
				code: "EXP1012",
			}
		: {
				summary:
					"This project's @expressots/core does not support check runs.",
				fix: "Upgrade @expressots/core and @expressots/adapter-express to 4.4.0 or later.",
			};
}

/** The name and major version of an installed package. */
function installed(
	cwd: string,
	name: string,
): { name?: string; version?: string; major: number } | undefined {
	const found = findInstalled(cwd, name);
	if (!found) return undefined;
	const { name: real, version } = JSON.parse(
		readFileSync(join(found, "package.json"), "utf8"),
	) as { name?: string; version?: string };
	return { name: real, version, major: Number.parseInt(version ?? "", 10) };
}

/**
 * What to say where core is on 5 and the Express adapter is not. No package
 * manager warns: the adapter depends on its own core 4, so there are two
 * copies of v4, and each reads only its own decorators.
 *
 * @param cwd - Project folder.
 */
export function mixedVersions(cwd: string): Required<Refusal> | undefined {
	const adapter = installed(cwd, "adapter-express");
	if (!adapter || !(adapter.major < 5)) return undefined;
	const core = ["core", "compat"]
		.map((name) => installed(cwd, name))
		.find((one) => one !== undefined && one.major >= 5);
	if (!core) return undefined;
	return {
		summary: `@expressots/adapter-express is ${adapter.version}, beside ${core.name} ${core.version}.`,
		why: "That adapter brings a core 4 of its own, which does not read the decorators of the other: an @OnEvent handler would never run.",
		fix:
			core.name === "@expressots/compat"
				? `Set ${THE_OTHERS} in package.json and install.`
				: allOfV4(cwd),
		code: "EXP4018",
	};
}

/**
 * What makes a check run useless before it starts. Bun installs what is
 * missing by itself, and is no Node.js. The loader of v5 is told what for by
 * its last argument: `inspect` and `openapi` work on an older Node.js.
 */
function cannotRun({
	command,
	args,
	cwd,
}: RunCheckOptions): ReturnType<typeof packagesMissing> {
	if (command === "bun") return undefined;
	return (
		packagesMissing(cwd) ??
		(args.at(-1) === "check" ? nodeTooOld(cwd) : undefined)
	);
}

/**
 * Start the application as a check run and wait for its outcome.
 *
 * Always resolves: a crash, a timeout and a program that cannot be
 * started are outcomes too. It does so once the process has closed, so
 * that nothing of the run happens after the caller has gone on.
 */
export function runCheck(options: RunCheckOptions): Promise<CheckOutcome> {
	const refusal = cannotRun(options);
	if (refusal) return Promise.resolve(failure(refusalText(refusal)));
	const resultDir = mkdtempSync(join(tmpdir(), "expressots-check-"));
	const resultFile = join(resultDir, "result.json");

	return new Promise<CheckOutcome>((resolve) => {
		let output = "";
		let timedOut = false;
		let notStarted: CheckOutcome | undefined;
		let settled = false;

		const finish = (outcome: CheckOutcome): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			rmSync(resultDir, { recursive: true, force: true });
			resolve(outcome);
		};

		const timeoutFailure = (): CheckOutcome =>
			failure(
				`The application did not finish starting within ${Math.round(options.timeoutMs / 1000)} seconds.`,
				tail(output),
			);

		const child = safeSpawn(options.command, [...options.args], {
			cwd: options.cwd,
			stdio: options.showOutput ? "inherit" : ["ignore", "pipe", "pipe"],
			env: {
				...process.env,
				EXPRESSOTS_CHECK: "1",
				EXPRESSOTS_CHECK_RESULT: resultFile,
				...(options.withRoutes && { EXPRESSOTS_CHECK_ROUTES: "1" }),
			},
		});

		if (child.pid !== undefined) options.onStart?.(child.pid);

		const closed = new Promise<void>((done) => {
			child.once("close", () => done());
		});

		const timer = setTimeout(() => {
			timedOut = true;
			// `command` is a launcher: it starts the application as a
			// process of its own. Both are stopped.
			void stopProcessTree(child.pid ?? -1).then(() => {
				const outcome = timeoutFailure();
				// A process that outlived the run would otherwise hold the
				// output open, and the CLI would wait for it.
				child.stdout?.destroy();
				child.stderr?.destroy();
				const limit = setTimeout(() => finish(outcome), GONE_LIMIT_MS);
				void closed.then(() => {
					clearTimeout(limit);
					finish(outcome);
				});
			});
		}, options.timeoutMs);

		child.stdout?.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		child.stderr?.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});

		child.on("error", (error: NodeJS.ErrnoException) => {
			// `close` follows, and gives the outcome.
			notStarted = failure(
				error.code === "ENOENT" &&
					["tsx", "bun"].includes(options.command)
					? refusalText(programMissing(options.command, options.cwd))
					: `Could not start ${options.command}: ${error.message}`,
			);
		});

		child.on("close", (status: number | null) => {
			// Timed out: the outcome is given once the whole tree is
			// known to be gone, not when the launcher alone has ended.
			if (timedOut) return;
			if (notStarted) {
				finish(notStarted);
				return;
			}

			let reported: CheckOutcome | undefined;
			try {
				reported = JSON.parse(
					readFileSync(resultFile, "utf8"),
				) as CheckOutcome;
			} catch {
				// Nothing reported: decided below, from the exit status.
			}

			if (reported && typeof reported.ok === "boolean") {
				// The exit status has the last word: a run that reported
				// success and then failed did not pass.
				if (reported.ok && status !== 0) {
					finish(
						failure(
							`The application reported a passing check and then exited with code ${status}.`,
							tail(output),
						),
					);
					return;
				}
				finish(reported);
				return;
			}

			if (status !== 0) {
				// v4's application behind v5, stopped by what it imports.
				/* eslint-disable @typescript-eslint/no-require-imports */
				const { explainOutput } =
					require("./v5-failure") as typeof import("./v5-failure");
				const { failureOf } =
					require("./v5-mistakes") as typeof import("./v5-mistakes");
				/* eslint-enable @typescript-eslint/no-require-imports */
				const last = tail(output);
				const wrong = explainOutput(last, options.cwd);
				if (wrong) {
					finish({
						ok: false,
						error: { ...failureOf([wrong]), output: last },
					});
					return;
				}
			}
			finish(
				failure(
					status === 0
						? `The application exited without reporting a result. ${
								options.listener
									? `${options.listener} did not get to getRequestListener() in this check run, so the v4 half was not looked at. Call it in every run, under no condition.`
									: "It may not start through bootstrap() or listen()."
							}`
						: `The application exited with code ${status} before reporting a result.`,
					tail(output),
				),
			);
		});
	});
}
