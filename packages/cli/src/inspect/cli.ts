/**
 * `inspect` command — print the project's structure, read from source:
 * routes, controllers, services, providers, middleware, modules, and who
 * asks the container for what.
 *
 * The scan lives in `@expressots/studio-agent` (the scanner Studio uses)
 * and is reached through the Studio bin's `inspect` subcommand, the way
 * `openapi` reaches `emit-openapi`. Nothing in the project is executed.
 *
 * With `--json` the only thing written to standard output is the report,
 * so it can be piped straight into a parser.
 */

import chalk from "chalk";
import { existsSync } from "fs";
import { resolve } from "path";
import type { CommandModule } from "yargs";
import {
	detectPackageManagerOrDefault,
	getAddPackageArgs,
} from "../utils/package-manager-commands";
import { safeSpawn } from "../utils/safe-spawn";
import { describeV5Failure, loadV5App } from "../check/cli";
import Compiler from "../utils/compiler";
import { formatV5Report, type V5Description } from "./v5-report";

interface InspectCommandOptions {
	json?: boolean;
	src?: string;
	app?: string;
	runtime?: string;
	timeout?: number;
}

/** Where a project's Studio bin is, for the given platform. */
export function studioBinPath(
	cwd: string,
	platform: NodeJS.Platform = process.platform,
): string {
	return resolve(
		cwd,
		"node_modules/.bin",
		platform === "win32" ? "expressots-studio.cmd" : "expressots-studio",
	);
}

/** The arguments passed to the Studio bin. */
export function buildInspectArgs(
	options: InspectCommandOptions,
): Array<string> {
	const args = ["inspect", "--src", options.src ?? "./src"];
	if (options.json) args.push("--json");
	return args;
}

/**
 * What to tell someone whose project has no Studio installed. The command
 * does not install it for them: a command that reads the project should
 * not change it, and with `--json` nothing but the report may be printed.
 */
export function missingStudioMessage(packageManager: string): Array<string> {
	const install = [
		packageManager,
		...getAddPackageArgs(packageManager, { dev: true }),
		"@expressots/studio",
	].join(" ");
	return [
		"expressots inspect reads the project with @expressots/studio, which is not installed here.",
		`Install it: ${install}`,
	];
}

function runInspect(options: InspectCommandOptions): Promise<number> {
	return new Promise((resolvePromise) => {
		const child = safeSpawn(
			studioBinPath(process.cwd()),
			buildInspectArgs(options),
			{ stdio: "inherit", cwd: process.cwd() },
		);
		child.on("error", (error: Error) => {
			console.error(
				chalk.red("Failed to run the scanner:"),
				error.message,
			);
			resolvePromise(1);
		});
		child.on("exit", (code: number | null) => {
			resolvePromise(code ?? 1);
		});
	});
}

/**
 * `inspect` in a v5 project. It loads the application as `check` does,
 * which runs the top level of the app file and what it imports, but not
 * `main.ts`: nothing listens and no `bootstrap()` runs.
 */
async function inspectV5(options: InspectCommandOptions): Promise<number> {
	const outcome = await loadV5App("inspect", {
		app: options.app,
		runtime: options.runtime,
		timeout: options.timeout,
		showOutput: false,
	});
	if (!outcome.ok) {
		if (options.json) process.stdout.write(`${JSON.stringify(outcome)}\n`);
		else
			describeV5Failure(outcome).forEach((line, i) =>
				console.error(i === 0 ? chalk.red(line) : line),
			);
		return 1;
	}
	const { notCovered } = outcome;
	if (options.json) {
		const description = outcome.description as V5Description;
		process.stdout.write(
			`${JSON.stringify(notCovered ? { notCovered, ...description } : description)}\n`,
		);
	} else {
		if (notCovered) console.log(`${chalk.yellow(notCovered)}\n`);
		for (const line of formatV5Report(
			outcome.description as V5Description,
		)) {
			console.log(line);
		}
	}
	return 0;
}

export const inspectCommand = (): CommandModule<
	object,
	InspectCommandOptions
> => {
	return {
		command: "inspect",
		describe:
			"Print the project's routes, providers, middleware and dependencies: read from source, or in a v5 preview project from the application's describe(), which runs app.ts without starting it.",
		builder: {
			json: {
				type: "boolean",
				default: false,
				description: "Print the whole report as one JSON object",
			},
			src: {
				type: "string",
				default: "./src",
				description: "Source directory to scan",
			},
			app: {
				type: "string",
				description:
					"v5 preview projects: the file that exports the application (default: <sourceRoot>/app.ts)",
			},
		},
		handler: async (argv) => {
			// A v5 project: the application's own describe(), not a scan.
			const config = await Compiler.loadConfigIfPresent();
			if (config?.preview === "v5") {
				process.exit(await inspectV5(argv));
			}
			if (!existsSync(studioBinPath(process.cwd()))) {
				for (const line of missingStudioMessage(
					detectPackageManagerOrDefault(),
				)) {
					console.error(line);
				}
				process.exit(1);
			}
			process.exit(await runInspect(argv));
		},
	};
};
