/**
 * `openapi` command — generate an OpenAPI 3.1 document for the project.
 *
 * The generation logic lives in `@expressots/studio-agent` (the same
 * scanner Studio uses), exposed headlessly through the Studio bin's
 * `emit-openapi` subcommand. This command is a thin, install-aware
 * delegate so users get one consistent CLI surface.
 *
 * A v5 project does not use the scanner: see `./v5`.
 */

import chalk from "chalk";
import type { Argv, CommandModule } from "yargs";
import ora from "ora";
import { existsSync, readdirSync } from "fs";
import { join, resolve } from "path";
import { BUNDLE_VERSION } from "../utils/version";
import { projectRoot } from "../check/cli";
import Compiler from "../utils/compiler";
import { projectApi } from "../utils/project-api";
import { safeSpawn, safeSpawnSync } from "../utils/safe-spawn";
import { openApiV5 } from "./v5";
import { getAddPackageArgs } from "../utils/package-manager-commands";
import { packageManagerOf } from "../utils/project-packages";

interface OpenApiYargsOptions {
	out: string;
	src?: string;
	app?: string;
	"api-version"?: string;
	"global-prefix"?: string;
	"fail-on-drift"?: string;
	title?: string;
}

function isStudioInstalled(): boolean {
	try {
		return existsSync(
			resolve(process.cwd(), "node_modules/@expressots/studio"),
		);
	} catch {
		return false;
	}
}

/** Whether the folder, or one in it, holds a file the scanner reads. */
function hasSource(folder: string): boolean {
	try {
		return readdirSync(folder, { withFileTypes: true }).some((entry) =>
			entry.isDirectory()
				? entry.name !== "node_modules" &&
					hasSource(join(folder, entry.name))
				: /\.[jt]s$/.test(entry.name) &&
					!/\.(spec|test|d)\.ts$/.test(entry.name),
		);
	} catch {
		return false;
	}
}

async function installStudio(): Promise<boolean> {
	const spinner = ora("Installing @expressots/studio...").start();
	const studioSpec = `@expressots/studio@^${BUNDLE_VERSION}`;
	const pkgManager = packageManagerOf(process.cwd());
	const args = [...getAddPackageArgs(pkgManager, { dev: true }), studioSpec];

	try {
		const result = safeSpawnSync(pkgManager, args, { stdio: "pipe" });
		if (result.error) throw result.error;
		if (typeof result.status === "number" && result.status !== 0) {
			throw new Error(`exited with code ${result.status}`);
		}
		spinner.succeed(
			chalk.green("@expressots/studio installed successfully"),
		);
		return true;
	} catch {
		spinner.fail(chalk.red("Failed to install @expressots/studio"));
		console.error(
			chalk.yellow(
				`\nPlease install manually: ${pkgManager} ${args.join(" ")}`,
			),
		);
		return false;
	}
}

function runEmit(options: OpenApiYargsOptions): Promise<void> {
	return new Promise((resolvePromise) => {
		const args: string[] = [
			"emit-openapi",
			"--out",
			options.out,
			"--src",
			options.src ?? "./src",
		];
		if (options.title) args.push("--title", options.title);
		if (options["api-version"])
			args.push("--api-version", options["api-version"]);
		if (options["global-prefix"] !== undefined) {
			args.push("--global-prefix", options["global-prefix"]);
		}
		if (options["fail-on-drift"]) {
			args.push("--fail-on-drift", options["fail-on-drift"]);
		}

		const isWindows = process.platform === "win32";
		const studioBinName = isWindows
			? "expressots-studio.cmd"
			: "expressots-studio";
		const studioPath = resolve(
			process.cwd(),
			"node_modules/.bin",
			studioBinName,
		);

		const child = safeSpawn(studioPath, args, {
			stdio: "inherit",
			cwd: process.cwd(),
		});

		child.on("error", (error: Error) => {
			console.error(
				chalk.red("Failed to run OpenAPI generator:"),
				error.message,
			);
			process.exit(1);
		});

		child.on("exit", (code: number | null) => {
			// Propagate the generator's exit code (e.g. non-zero on drift) so
			// the command works as a CI gate.
			if (code && code !== 0) process.exit(code);
			resolvePromise();
		});
	});
}

/**
 * The project's config, or `undefined` in a folder without one. One that does
 * not load ends the command: it may be what says that the project is v5.
 */
async function loadProjectConfig(): Promise<
	Awaited<ReturnType<typeof Compiler.loadConfigIfPresent>>
> {
	let why = "it has no default export.";
	try {
		const config = await Compiler.loadConfigIfPresent();
		if (config || !projectRoot(process.cwd())) return config;
	} catch (error) {
		why = error instanceof Error ? error.message : String(error);
	}
	console.error(
		`${chalk.red("No document written: expressots.config.ts does not load.")}\n  Why: ${why.trim()}\n  Fix: correct expressots.config.ts, or install what it imports, then run expressots openapi again.`,
	);
	process.exit(1);
}

async function openApiHandler(options: OpenApiYargsOptions): Promise<void> {
	// Before Studio is installed: without an application the scanner would
	// write a document with no routes, and a drift check could pass.
	const src = options.src ?? "./src";
	if (!hasSource(resolve(process.cwd(), src))) {
		console.error(
			`${chalk.red(`No document written: there is no application here, ${src} ${existsSync(src) ? "has no source file" : "does not exist"}.`)}\n  Fix: run expressots openapi in the folder of your application, or name its source folder with --src <folder>.`,
		);
		process.exit(1);
	}

	if (!isStudioInstalled()) {
		console.log(
			chalk.yellow(
				"📦 @expressots/studio is not installed in this project.",
			),
		);
		console.log("");
		const installed = await installStudio();
		if (!installed) {
			process.exit(1);
		}
		console.log("");
	}

	await runEmit(options);
}

export function openApiCommand(): CommandModule<object, OpenApiYargsOptions> {
	return {
		command: "openapi [action]",
		describe: "Generate an OpenAPI 3.1 spec from your ExpressoTS project",
		builder: (yargs: Argv): Argv<OpenApiYargsOptions> =>
			yargs
				.positional("action", {
					choices: ["emit"] as const,
					describe: "What to do (currently only 'emit')",
					default: "emit",
					type: "string",
				})
				.option("out", {
					alias: "o",
					type: "string",
					default: "openapi.json",
					description: "Output file path",
				})
				.option("src", {
					type: "string",
					// Not a default: a v5 project refuses the option.
					defaultDescription: '"./src"',
					description: "v4 projects: source directory to scan",
				})
				.option("app", {
					type: "string",
					description:
						"v5 projects: the file that exports the application (default: <sourceRoot>/app.ts)",
				})
				.option("api-version", {
					type: "string",
					description:
						"v4 projects: restrict output to a single API version (e.g. 2)",
				})
				.option("global-prefix", {
					type: "string",
					description:
						"v4 projects: global route prefix (e.g. /api). Auto-detected from setGlobalRoutePrefix when omitted.",
				})
				.option("fail-on-drift", {
					type: "string",
					description:
						"Diff against a committed spec and exit non-zero on drift (CI gate)",
				})
				.option("title", {
					type: "string",
					description: "API title for info.title",
				}) as unknown as Argv<OpenApiYargsOptions>,
		handler: async (argv) => {
			// A v5 project: the application's own describe(), not a scan.
			const config = await loadProjectConfig();
			if (projectApi(config).api === "v5") {
				process.exit(await openApiV5(argv));
			}
			await openApiHandler({
				out: argv.out,
				src: argv.src,
				"api-version": argv["api-version"],
				"global-prefix": argv["global-prefix"],
				"fail-on-drift": argv["fail-on-drift"],
				title: argv.title,
			});
		},
	};
}
