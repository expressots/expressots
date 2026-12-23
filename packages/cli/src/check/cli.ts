/**
 * `check` command — find out whether the application's wiring holds,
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
import { dirname, isAbsolute, join, relative, resolve } from "path";
import Compiler from "../utils/compiler";
import { RUNTIMES, RUNTIME_ENV, resolveRuntime } from "../utils/runtime";
import { runCheck, supportsCheckRuns, type CheckOutcome } from "./run-check";
import {
	findControllers,
	unlistedControllers,
	unlistedWarning,
	type CheckWarning,
	type SourceController,
} from "./unlisted";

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

/** The folder of `expressots.config.ts`: `cwd` or one above it. */
export function projectRoot(cwd: string): string | undefined {
	let root = cwd;
	while (!existsSync(join(root, "expressots.config.ts"))) {
		const parent = dirname(root);
		if (parent === root) return undefined;
		root = parent;
	}
	return root;
}

/**
 * The project's `.env`, relative to `cwd`, or `undefined` without one. It
 * is the one beside `expressots.config.ts`: package scripts such as `dev`
 * run there, wherever they are called from.
 */
function projectEnvFile(cwd: string): string | undefined {
	const root = projectRoot(cwd);
	if (!root) return undefined;
	const file = join(root, ".env");
	return existsSync(file) ? relative(cwd, file) : undefined;
}

/**
 * The program and arguments that load a v5 application without running
 * `main.ts`: the CLI's loader, run by `tsx` or Bun in the project, with
 * the project's `.env`. A variable that is already set wins over the file.
 */
export function buildV5LoadCommand(
	runtime: "node" | "bun",
	appFile: string,
	mode: V5LoadMode,
	cwd: string = process.cwd(),
): { command: string; args: Array<string> } {
	const loader = join(__dirname, "v5-loader.js");
	const envFile = projectEnvFile(cwd);
	// Not --env-file-if-exists: Node 22.0 to 22.8 refuse it, and the others
	// print a notice when there is no file.
	const envArgs = envFile ? [`--env-file=${envFile}`] : [];
	if (runtime === "bun") {
		// In the project folder Bun reads .env, .env.local and the like by
		// itself, as in `dev`; the flag would turn the others off.
		const bunArgs = envFile === ".env" ? [] : envArgs;
		return { command: "bun", args: [...bunArgs, loader, appFile, mode] };
	}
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
		args: [...envArgs, loader, appFile, mode],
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
	/** Work of the CLI's own, done while the application loads. */
	meanwhile?: (sourceRoot: string, appFile: string) => void,
): Promise<CheckOutcome> {
	const { sourceRoot } = await Compiler.loadConfig();
	const runtime = resolveRuntime(options.runtime);
	const appFile = v5AppFile(sourceRoot, options.app);
	const { command, args } = buildV5LoadCommand(runtime, appFile, mode);
	const outcome = runCheck({
		command,
		args,
		cwd: process.cwd(),
		timeoutMs: (options.timeout ?? DEFAULT_TIMEOUT_SECONDS) * 1000,
		showOutput: options.showOutput,
	});
	meanwhile?.(sourceRoot, appFile);
	return outcome;
}

/**
 * Load a v5 application, and compare the controllers it lists with those in
 * the source files: under `sourceRoot`, or beside an app file kept elsewhere.
 */
async function checkV5(options: CheckCommandOptions): Promise<CheckOutcome> {
	const cwd = process.cwd();
	let inSource: Array<SourceController> = [];
	let unread: string | undefined;
	const { listed, warnings, ...outcome } = await loadV5App(
		"check",
		{ ...options, showOutput: !options.json },
		(sourceRoot, appFile) => {
			const root = projectRoot(cwd) ?? cwd;
			const sources = resolve(root, sourceRoot);
			const app = resolve(cwd, appFile);
			const path = relative(sources, app);
			const isInside = !path.startsWith("..") && !isAbsolute(path);
			try {
				inSource = findControllers(
					isInside ? sources : dirname(app),
					root,
					cwd,
				);
			} catch (error) {
				unread = error instanceof Error ? error.message : String(error);
			}
		},
	);
	if (!outcome.ok || !listed) return outcome;
	const warning: CheckWarning | undefined = unread
		? {
				summary: "Controllers in no module were not looked for.",
				why: unread,
				fix: "Make the source files and the project's TypeScript readable, then check again.",
				controllers: [],
			}
		: unlistedWarning(unlistedControllers(inSource, listed, cwd));
	const all = [
		...(warning ? [warning] : []),
		// Without --json the application has printed its own already.
		...(options.json ? (warnings ?? []) : []),
	];
	return all.length > 0 ? { ...outcome, warnings: all } : outcome;
}

/** The lines shown to a person for a warning, the first in yellow. */
export function describeWarning(warning: CheckWarning): Array<string> {
	return [
		`Warning: ${warning.summary}`,
		...(warning.controllers ?? []).map(
			(one) => `  ${one.name}  ${one.file}:${one.line}`,
		),
		...(warning.why ? [`  Why: ${warning.why}`] : []),
		...(warning.fix ? [`  Fix: ${warning.fix}`] : []),
		...(warning.code ? [`  Code: ${warning.code}`] : []),
	];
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
		return checkV5(options);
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

/** What a passing check says, and what it does not. */
const COVERAGE = [
	"Covered: the application is built, so every module, route and dependency resolves.",
	"In a v5 preview project also the variables of defineEnv(), and controllers in no module (a warning).",
	"",
	"Not covered: no provider's bootstrap() runs, so a wrong secret or an unreachable database passes.",
	"Start the application to find those.",
].join("\n");

export const checkCommand = (): CommandModule<object, CheckCommandOptions> => {
	return {
		command: "check",
		describe:
			"Check the wiring (modules, routes, dependencies) without starting the application.",
		builder: (yargs) =>
			yargs.epilogue(COVERAGE).options({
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
			}),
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
					if (outcome.notCovered)
						console.log(chalk.yellow(outcome.notCovered));
					for (const warning of outcome.warnings ?? [])
						describeWarning(warning).forEach((line, i) =>
							console.log(i === 0 ? chalk.yellow(line) : line),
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
