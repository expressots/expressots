/**
 * `check` command — find out whether the application would start,
 * without starting it.
 *
 * It runs the project's entry point the way `dev` does, as a check run:
 * the framework builds the container, resolves every controller with its
 * dependencies, and exits before it would listen. No port is opened, so
 * it is safe next to a running dev server and usable in CI.
 *
 * Exit status: 0 when the check passes, 1 when it does not.
 */

import chalk from "chalk";
import type { CommandModule } from "yargs";
import { existsSync } from "fs";
import { join } from "path";
import Compiler from "../utils/compiler";
import { RUNTIMES, RUNTIME_ENV, resolveRuntime } from "../utils/runtime";
import { runCheck, supportsCheckRuns, type CheckOutcome } from "./run-check";

interface CheckCommandOptions {
	json?: boolean;
	runtime?: string;
	timeout?: number;
	app?: string;
}

/** What the loader reports: counts, describe(), or describe() with schemas. */
export type V5LoadMode = "check" | "inspect" | "openapi";

/** Where a v5 project's application is created, unless --app says otherwise. */
export const DEFAULT_V5_APP = "app";

/**
 * The program and arguments that load a v5 application without running
 * `main.ts`: the CLI's loader, run by `tsx` or Bun in the project.
 */
export function buildV5LoadCommand(
	runtime: "node" | "bun",
	appFile: string,
	mode: V5LoadMode,
	cwd: string = process.cwd(),
): { command: string; args: Array<string> } {
	const loader = join(__dirname, "v5-loader.js");
	if (runtime === "bun")
		return { command: "bun", args: [loader, appFile, mode] };
	// The project's own tsx, so a global `expressots` works outside npm
	// scripts too; else whatever tsx is on PATH.
	const local = join(
		cwd,
		"node_modules",
		".bin",
		process.platform === "win32" ? "tsx.cmd" : "tsx",
	);
	return {
		command: existsSync(local) ? local : "tsx",
		args: [loader, appFile, mode],
	};
}

/** The app file to load: `--app`, else `<sourceRoot>/app.ts`. */
export function v5AppFile(sourceRoot: string, app?: string): string {
	if (app) return app;
	return `./${sourceRoot}/${DEFAULT_V5_APP}.ts`;
}

/**
 * The lines shown to a person when a v5 check fails. The loader caught
 * the error, so nothing printed it yet.
 */
export function describeV5Failure(outcome: CheckOutcome): Array<string> {
	const error = outcome.error;
	if (!error) return ["Check failed."];
	// A FrameworkError's message already carries who asked, the chain,
	// the fix and the code, one per line.
	const code =
		error.code && !error.message.includes(`Code: ${error.code}`)
			? `${error.code} `
			: "";
	const lines = [`Check failed: ${code}${error.message}`];
	if (error.output) lines.push("", "Last output:", error.output);
	return lines;
}

/** The line shown to a person when a v5 check passes. */
export function describeV5Pass(outcome: CheckOutcome): string {
	const plural = (n: number | undefined, word: string): string =>
		`${n ?? 0} ${word}${n === 1 ? "" : "s"}`;
	return (
		`Check passed in ${outcome.durationMs ?? 0} ms: ` +
		`${plural(outcome.modules, "module")}, ${plural(outcome.controllers, "controller")}, ` +
		`${plural(outcome.routes, "route")} (${outcome.public ?? 0} public), ` +
		`${plural(outcome.providers, "provider")}.`
	);
}

/**
 * Load a v5 application through the loader and read what it reports.
 * Shared by `check`, `inspect` and `openapi`.
 */
export async function loadV5App(
	mode: V5LoadMode,
	options: {
		runtime?: string;
		timeout?: number;
		app?: string;
		showOutput: boolean;
	},
): Promise<CheckOutcome> {
	const { sourceRoot } = await Compiler.loadConfig();
	const runtime = resolveRuntime(options.runtime);
	const { command, args } = buildV5LoadCommand(
		runtime,
		v5AppFile(sourceRoot, options.app),
		mode,
	);
	return runCheck({
		command,
		args,
		cwd: process.cwd(),
		timeoutMs: (options.timeout ?? DEFAULT_TIMEOUT_SECONDS) * 1000,
		showOutput: options.showOutput,
	});
}

/** Seconds a check run may take before it is stopped. */
const DEFAULT_TIMEOUT_SECONDS = 60;

/**
 * The program and arguments that start the application once, with no
 * watcher: `tsx` for Node, as `dev` uses, or Bun.
 */
export function buildCheckCommand(
	runtime: "node" | "bun",
	sourceRoot: string,
	entryPoint: string,
): { command: string; args: Array<string> } {
	const entry = `./${sourceRoot}/${entryPoint}.ts`;
	return runtime === "bun"
		? { command: "bun", args: [entry] }
		: { command: "tsx", args: [entry] };
}

/** The lines shown to a person for an outcome that did not pass. */
export function describeFailure(outcome: CheckOutcome): Array<string> {
	const error = outcome.error;
	if (!error) return ["Check failed."];
	const lines = [`Check failed: ${error.message}`];
	if (error.output) {
		lines.push("", "Last output from the application:", error.output);
	}
	return lines;
}

async function check(options: CheckCommandOptions): Promise<CheckOutcome> {
	const cwd = process.cwd();

	// A v5 project: load the app, never main.ts.
	if ((await Compiler.loadConfig()).preview === "v5") {
		return loadV5App("check", { ...options, showOutput: !options.json });
	}

	if (!supportsCheckRuns(cwd)) {
		return {
			ok: false,
			error: {
				name: "CheckError",
				summary:
					"This project's @expressots/core does not support check runs.",
				message:
					"This project's @expressots/core does not support check runs. Upgrade @expressots/core and @expressots/adapter-express to 4.4.0 or later.",
			},
		};
	}

	const { entryPoint, sourceRoot } = await Compiler.loadConfig();
	const runtime = resolveRuntime(options.runtime);
	const { command, args } = buildCheckCommand(
		runtime,
		sourceRoot,
		entryPoint,
	);

	return runCheck({
		command,
		args,
		cwd,
		timeoutMs: (options.timeout ?? DEFAULT_TIMEOUT_SECONDS) * 1000,
		// With --json the only thing printed is the result.
		showOutput: !options.json,
	});
}

export const checkCommand = (): CommandModule<object, CheckCommandOptions> => {
	return {
		command: "check",
		describe:
			"Check that the application would start, without starting it.",
		builder: {
			json: {
				type: "boolean",
				default: false,
				description: "Print the result as one JSON object",
			},
			timeout: {
				type: "number",
				default: DEFAULT_TIMEOUT_SECONDS,
				description: "Seconds to wait for the application",
			},
			app: {
				type: "string",
				description:
					"v5 preview projects: the file that exports the application (default: <sourceRoot>/app.ts)",
			},
			runtime: {
				alias: "r",
				type: "string",
				choices: RUNTIMES as ReadonlyArray<string>,
				description: `Runtime that launches the app (default: bun when the project uses Bun and it is installed, otherwise node; or set ${RUNTIME_ENV})`,
			},
		},
		handler: async (argv) => {
			let outcome: CheckOutcome;
			let v5 = false;
			try {
				v5 = (await Compiler.loadConfig()).preview === "v5";
				outcome = await check(argv);
			} catch (error) {
				const message =
					error instanceof Error ? error.message : String(error);
				outcome = {
					ok: false,
					error: { name: "CheckError", summary: message, message },
				};
			}

			if (argv.json) {
				process.stdout.write(`${JSON.stringify(outcome)}\n`);
			} else if (v5) {
				// v4's framework prints its own outcome; v5's is printed here.
				if (outcome.ok) {
					console.log(
						chalk.green(`\u2714 ${describeV5Pass(outcome)}`),
					);
				} else {
					describeV5Failure(outcome).forEach((line, i) =>
						console.error(i === 0 ? chalk.red(line) : line),
					);
				}
			} else if (!outcome.ok) {
				// A failure the framework reported was already printed by
				// the application itself; anything else is explained here.
				if (outcome.error?.name === "CheckError") {
					for (const line of describeFailure(outcome)) {
						console.error(
							line.startsWith("Check failed")
								? chalk.red(line)
								: line,
						);
					}
				}
			}
			process.exit(outcome.ok ? 0 : 1);
		},
	};
};
