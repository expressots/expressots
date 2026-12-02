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

interface InspectCommandOptions {
	json?: boolean;
	src?: string;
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

export const inspectCommand = (): CommandModule<
	object,
	InspectCommandOptions
> => {
	return {
		command: "inspect",
		describe:
			"Print the project's routes, providers, middleware and dependencies, read from source.",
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
		},
		handler: async (argv) => {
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
