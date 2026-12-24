import fs from "fs";
import path from "path";
import { detectEntryPoint } from "../../containerize/analyzers/entry-point";
import { printBullet, printWarning } from "../../utils/cli-ui";
import {
	detectPackageManager,
	getCiInstallCommand,
	getRunScriptCommand,
	type SupportedPackageManager,
} from "../../utils/package-manager-commands";
import type { WrittenFile } from "../../utils/write-file";

/** How the target platform builds and starts the project. */
export interface PlatformCommands {
	build: string;
	start: string;
	/** Where `start` comes from, to say so. */
	startFrom: string;
	/** Why `start` finds nothing to start, as a sentence. */
	problem?: string;
}

/**
 * Install with the packages that build the project. Render sets NODE_ENV for
 * the build too, and with `production` npm and Yarn 1 leave them out.
 */
function installCommand(
	packageManager: SupportedPackageManager | null,
	cwd: string,
): string {
	switch (packageManager) {
		case null:
			// `npm ci` fails without a lockfile.
			return "npm install --include=dev";
		case "npm":
			return "npm ci --include=dev";
		case "pnpm":
			return "pnpm install --frozen-lockfile --prod=false";
		case "yarn":
			return fs.existsSync(path.join(cwd, ".yarnrc.yml"))
				? "yarn install --immutable"
				: "yarn install --frozen-lockfile --production=false";
		default:
			return getCiInstallCommand(packageManager);
	}
}

const readIfThere = (file: string): string | undefined =>
	fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : undefined;

/**
 * The commands of the target platform. The project's own way to start wins:
 * on Heroku the `web` process of the Procfile, else the `start` script, as
 * Heroku itself chooses. Without either, `node` starts the compiled entry
 * point, the one that the Dockerfile starts.
 */
export function getPlatformCommands({
	fromHeroku = false,
	inImage = false,
}: {
	fromHeroku?: boolean;
	/** The command runs in the project's image, which has npm alone. */
	inImage?: boolean;
} = {}): PlatformCommands {
	const cwd = process.cwd();
	const packageManager = detectPackageManager(cwd);
	const { scripts = {} } = JSON.parse(
		readIfThere(path.join(cwd, "package.json")) ?? "{}",
	) as { scripts?: Record<string, string> };

	const install = installCommand(packageManager, cwd);
	const run = (script: string): string =>
		getRunScriptCommand(packageManager ?? "npm", script);
	const build = scripts.build ? `${install} && ${run("build")}` : install;

	const web =
		fromHeroku &&
		/^web[ \t]*:[ \t]*(\S.*)$/m
			.exec(readIfThere(path.join(cwd, "Procfile")) ?? "")?.[1]
			.trim();
	if (web) {
		return { build, start: web, startFrom: "the web process of Procfile" };
	}
	if (scripts.start) {
		return {
			build,
			start: inImage ? "npm run start" : run("start"),
			startFrom: "the start script of package.json",
		};
	}
	return {
		build,
		start: `node ${detectEntryPoint(cwd)}`,
		startFrom: "the compiled entry point",
		problem: scripts.build
			? undefined
			: "package.json has no build script, so nothing compiles that file.",
	};
}

/** Say how the platform starts the application, if `file` was written. */
export function printCommands(
	written: Array<WrittenFile>,
	file: string,
	{ start, startFrom, problem }: PlatformCommands,
): void {
	if (
		!written.some(
			({ name, result }) =>
				result !== "kept" && path.posix.basename(name) === file,
		)
	)
		return;
	printBullet(`Start command: ${start}, ${startFrom}`);
	if (problem) {
		printWarning(
			`${problem} Add one, such as "build": "expressots build", and run this again with --force.`,
			"migrate",
		);
	}
}

/** A command as a value in a YAML file, in quotes where it needs them. */
export function yamlCommand(command: string): string {
	return /^[\w./][\w ./=&@-]*$/.test(command)
		? command
		: JSON.stringify(command);
}
