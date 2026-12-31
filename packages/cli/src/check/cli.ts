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
import { existsSync, readFileSync } from "fs";
import { dirname, isAbsolute, join, relative, resolve } from "path";
import Compiler from "../utils/compiler";
import { RUNTIMES, RUNTIME_ENV, resolveRuntime } from "../utils/runtime";
import {
	bothHalves,
	findV4Start,
	isNotChecked,
	notStarted,
	ofHalf,
} from "./both-halves";
import {
	runCheck,
	mixedVersions,
	noCheckRuns,
	supportsCheckRuns,
	type CheckFailure,
	type CheckOutcome,
} from "./run-check";
import {
	findControllers,
	unlistedControllers,
	unlistedWarning,
	type CheckWarning,
	type SourceController,
} from "./unlisted";
import { customScopeWarning } from "./custom-scopes";
import { compatInPlaceOfMicro } from "./v5-failure";
import { failureOf } from "./v5-mistakes";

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
	return {
		command: localTsx(cwd),
		args: [...envArgs, loader, appFile, mode],
	};
}

/**
 * The project's own tsx, so a global `expressots` works outside npm scripts
 * too; else whatever tsx is on PATH.
 */
function localTsx(cwd: string): string {
	const local = join(
		cwd,
		"node_modules",
		".bin",
		process.platform === "win32" ? "tsx.cmd" : "tsx",
	);
	return existsSync(local) ? local : "tsx";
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
 * Load a v5 application and, in a project on both versions, check what is
 * still on v4 at the same time: from `main.ts`, in the project's root, where
 * it finds its `.env` as in `dev`.
 */
export async function withV4Half(
	v5Half: Promise<CheckOutcome>,
	options: { runtime?: string; timeout?: number },
	/** Whether to ask v4 for its routes, as `inspect` does. */
	withRoutes = false,
): Promise<CheckOutcome> {
	const root = projectRoot(process.cwd()) ?? process.cwd();
	const { sourceRoot, entryPoint } = await Compiler.loadConfig();
	const start = findV4Start(root, sourceRoot, entryPoint);
	const [v5, v4] = await Promise.all([
		v5Half,
		start?.isEntry
			? checkV4(options, {
					root,
					sourceRoot,
					entryPoint,
					showOutput: false,
					withRoutes,
					listener: start.file,
				})
			: undefined,
	]);
	if (v4) return bothHalves(v5, v4);
	const { notCovered, ...outcome } = v5;
	const why = notStarted(notCovered, start, `${sourceRoot}/${entryPoint}.ts`);
	// Which half is a question only where there are two.
	if (!start && outcome.error) {
		outcome.error = { ...outcome.error };
		delete outcome.error.half;
	}
	return why ? { ...outcome, notCovered: why } : outcome;
}

/**
 * v4's API under the name of micro, where the entry point imports it. The app
 * file was loaded without `main.ts`, so nothing has failed on it yet.
 */
async function wrongMicroOfEntry(
	root: string,
): Promise<CheckFailure | undefined> {
	const { sourceRoot, entryPoint = "main" } = await Compiler.loadConfig();
	const entry = join(root, sourceRoot, `${entryPoint}.ts`);
	if (
		!existsSync(entry) ||
		!/["']@expressots\/micro(?:\/[^"']*)?["']/.test(
			readFileSync(entry, "utf8"),
		)
	)
		return undefined;
	const wrong = compatInPlaceOfMicro(dirname(entry), root);
	return wrong && { ...failureOf([wrong]), half: "v5" };
}

/**
 * Load a v5 application, and compare the controllers it lists with those in
 * the source files: under `sourceRoot`, or beside an app file kept elsewhere.
 */
async function checkV5(options: CheckCommandOptions): Promise<CheckOutcome> {
	const cwd = process.cwd();
	let inSource: Array<SourceController> = [];
	let unread: { why: string; fix: string } | undefined;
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
				unread = {
					why: error instanceof Error ? error.message : String(error),
					// Without a usable TypeScript, the error has its own.
					fix:
						(error as { fix?: string }).fix ??
						"Make the source files readable, then check again.",
				};
			}
		},
	);
	if (!outcome.ok) return outcome;
	const error = await wrongMicroOfEntry(projectRoot(cwd) ?? cwd);
	if (error) return { ok: false, error };
	if (!listed) return outcome;
	const warning: CheckWarning | undefined = unread
		? {
				summary: "Controllers in no module were not looked for.",
				...unread,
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
 * watcher: the project's `tsx` for Node, or Bun.
 */
export function buildCheckCommand(
	runtime: "node" | "bun",
	sourceRoot: string,
	entryPoint: string,
	cwd: string = process.cwd(),
): { command: string; args: Array<string> } {
	const entry = `./${sourceRoot}/${entryPoint}.ts`;
	return runtime === "bun"
		? { command: "bun", args: [entry] }
		: { command: localTsx(cwd), args: [entry] };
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
	const { preview, entryPoint, sourceRoot } = await Compiler.loadConfig();
	// A v5 project: load the app, and main.ts only for a v4 half.
	if (preview === "v5") return withV4Half(checkV5(options), options);
	return checkV4(options, {
		root: process.cwd(),
		sourceRoot,
		entryPoint,
		// With --json the only thing printed is the result.
		showOutput: !options.json,
	});
}

/** Start v4's application as a check run. */
async function checkV4(
	options: { runtime?: string; timeout?: number },
	project: {
		root: string;
		sourceRoot: string;
		entryPoint: string;
		showOutput: boolean;
		withRoutes?: boolean;
		listener?: string;
	},
): Promise<CheckOutcome> {
	const { root, sourceRoot, entryPoint, ...rest } = project;
	const refusal =
		mixedVersions(root) ??
		(supportsCheckRuns(root) ? undefined : noCheckRuns(root));
	if (refusal) {
		const { summary, why, fix, code } = refusal;
		const message = [
			summary,
			...(why ? [`Why: ${why}`] : []),
			`Fix: ${fix}`,
			...(code ? [`Code: ${code}`] : []),
		].join("\n  ");
		return {
			ok: false,
			error: { name: "CheckError", message, ...refusal },
		};
	}

	const runtime = resolveRuntime(options.runtime);
	const { command, args } = buildCheckCommand(
		runtime,
		sourceRoot,
		entryPoint,
		root,
	);

	const outcome = await runCheck({
		command,
		args,
		cwd: root,
		timeoutMs: (options.timeout ?? DEFAULT_TIMEOUT_SECONDS) * 1000,
		...rest,
	});
	// The start of 5.0 names them itself.
	const scopes =
		outcome.error?.code === "EXP4013"
			? undefined
			: customScopeWarning(root, sourceRoot, entryPoint);
	return scopes
		? { ...outcome, warnings: [...(outcome.warnings ?? []), scopes] }
		: outcome;
}

/** The line shown to a person when the v4 half passes. */
function describeV4Pass(outcome: CheckOutcome): string {
	const count = (n: number | undefined, word: string): string =>
		`${n ?? 0} ${word}${n === 1 ? "" : "s"}`;
	return `Check passed in ${outcome.durationMs ?? 0} ms: ${count(outcome.controllers, "controller")}, ${count(outcome.routes, "route")}, ${count(outcome.providers, "provider")}.`;
}

const printFailure = (lines: ReadonlyArray<string>): void =>
	lines.forEach((line, i) => console.error(i === 0 ? chalk.red(line) : line));

const printWarnings = (outcome: CheckOutcome): void => {
	for (const warning of outcome.warnings ?? [])
		describeWarning(warning).forEach((line, i) =>
			console.log(i === 0 ? chalk.yellow(line) : line),
		);
};

/** Print the outcome of a v5 project, half by half where it has two. */
function printV5(outcome: CheckOutcome): void {
	const { v4, error } = outcome;
	// Its counts are there only when the v5 application was built.
	const isV5Built = outcome.modules !== undefined;
	const passed = (line: string, half: "v4" | "v5"): void =>
		console.log(chalk.green(`\u2714 ${v4 ? ofHalf(line, half) : line}`));
	if (isV5Built) {
		passed(describeV5Pass(outcome), "v5");
		if (outcome.notCovered) console.log(chalk.yellow(outcome.notCovered));
		printWarnings(outcome);
	} else {
		const [first, ...rest] = describeV5Failure(outcome);
		printFailure([v4 ? ofHalf(first, error?.half) : first, ...rest]);
		if (outcome.notCovered) console.error(chalk.yellow(outcome.notCovered));
	}
	if (!v4) return;
	if (v4.ok) {
		passed(describeV4Pass(v4), "v4");
		printWarnings(v4);
	} else if (!isV5Built && (error?.half === "v4" || isNotChecked(v4))) {
		if (error?.half !== "both")
			console.error(
				`The ${error?.half === "v4" ? "v5" : "v4"} half was not checked: it loads what failed. Correct that first.`,
			);
	} else {
		const [first, ...rest] = describeFailure(isV5Built ? outcome : v4);
		printFailure([ofHalf(first, "v4"), ...rest]);
	}
}

/** What a passing check says, and what it does not. */
const COVERAGE = [
	"Covered: the application is built, so every module, route and dependency resolves.",
	"In a project on v4 and v5 both halves, and a failure says which one it is in.",
	"In a v5 project also the variables of defineEnv(), and controllers in no module (a warning).",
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
						"v5 projects: the file that exports the application (default: <sourceRoot>/app.ts)",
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
				printV5(outcome);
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
