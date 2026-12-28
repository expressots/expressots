/**
 * `inspect` command — print the project's structure: routes, controllers,
 * services, providers, middleware, modules, and who asks the container for
 * what.
 *
 * In a v5 project it loads the application, without starting it, and prints
 * its `describe()`. A v4 project is read from source: the scan lives in `@expressots/studio-agent` (the scanner Studio uses)
 * and is reached through the Studio bin's `inspect` subcommand, the way
 * `openapi` reaches `emit-openapi`. Nothing in a v4 project is
 * executed.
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
import { ofHalf } from "../check/both-halves";
import {
	describeFailure,
	describeV5Failure,
	loadV5App,
	withV4Half,
} from "../check/cli";
import Compiler from "../utils/compiler";
import { projectApi } from "../utils/project-api";
import { v4Half } from "./v4-routes";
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
 * `main.ts`: nothing listens and no `bootstrap()` runs. In a project on
 * both versions `main.ts` runs as a check run, for the routes v4 has.
 */
async function inspectV5(options: InspectCommandOptions): Promise<number> {
	const { app, runtime, timeout } = options;
	const outcome = await withV4Half(
		loadV5App("inspect", { app, runtime, timeout, showOutput: false }),
		{ runtime, timeout },
		true,
	);
	const { notCovered, v4 } = outcome;
	const description = outcome.description as V5Description | undefined;
	if (!description) {
		if (options.json) process.stdout.write(`${JSON.stringify(outcome)}\n`);
		else
			describeV5Failure(outcome).forEach((line, i) =>
				console.error(
					i === 0
						? chalk.red(
								v4 ? ofHalf(line, outcome.error?.half) : line,
							)
						: line,
				),
			);
		return 1;
	}
	const half =
		v4 && v4Half({ ...v4, error: outcome.error }, description.routes);
	if (options.json) {
		process.stdout.write(
			`${JSON.stringify({
				...(notCovered && { notCovered }),
				...description,
				...(half && { v4: half }),
			})}\n`,
		);
	} else {
		if (notCovered) console.log(`${chalk.yellow(notCovered)}\n`);
		for (const line of formatV5Report(description, half)) console.log(line);
		if (v4 && !v4.ok)
			describeFailure(outcome).forEach((line, i) =>
				console.error(
					i === 0
						? chalk.red(
								`${ofHalf(line, "v4")}\nIts routes are not listed.`,
							)
						: line,
				),
			);
	}
	return outcome.ok ? 0 : 1;
}

export const inspectCommand = (): CommandModule<
	object,
	InspectCommandOptions
> => {
	return {
		command: "inspect",
		describe:
			"Print the project's routes, providers, middleware and dependencies: read from source, or in a v5 project from the application's describe(), which runs app.ts without starting it. In a project on v4 and v5 it lists the routes of both.",
		builder: {
			json: {
				type: "boolean",
				default: false,
				description: "Print the whole report as one JSON object",
			},
			src: {
				type: "string",
				default: "./src",
				description: "v4 projects: source directory to scan",
			},
			app: {
				type: "string",
				description:
					"v5 projects: the file that exports the application (default: <sourceRoot>/app.ts)",
			},
		},
		handler: async (argv) => {
			// A v5 project: the application's own describe(), not a scan.
			const config = await Compiler.loadConfigIfPresent();
			if (projectApi(config).api === "v5") {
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
