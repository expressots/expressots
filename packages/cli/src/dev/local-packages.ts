import { existsSync, readdirSync, readFileSync, realpathSync } from "fs";
import path from "path";
import chalk from "chalk";
import { safeSpawnSync } from "../utils/safe-spawn";

/**
 * Run the docker-setup.js of a project with local packages, which makes
 * package.docker.json and .docker-deps: when they are missing, and before
 * every build, so that no image is built with an old copy.
 * @returns Whether the containers may start.
 */
export function setUpLocalPackages(cwd: string, build: boolean): boolean {
	const script = path.join(cwd, "docker-setup.js");
	if (!hasLocalPackages(cwd) || !existsSync(script)) return true;

	const isMade =
		existsSync(path.join(cwd, "package.docker.json")) &&
		!isDirEmpty(path.join(cwd, ".docker-deps"));
	if (isMade && !build) return true;

	if (!isInFolder(script, cwd)) {
		console.log(
			chalk.yellow(
				"⚠️  docker-setup.js leads out of the project, so it was not run. Run it yourself if you trust it: node docker-setup.js",
			),
		);
		return true;
	}

	console.log(chalk.yellow("📦 Setting up local dependencies..."));
	const { error, status } = safeSpawnSync(
		process.execPath,
		["docker-setup.js"],
		{ cwd, stdio: "inherit" },
	);
	if (!error && status === 0) {
		console.log();
		return true;
	}

	console.log(chalk.red("❌ Failed to setup local dependencies."));
	console.log(
		chalk.gray(
			`   ${error?.message ?? "Fix the cause above"}, or see it again with: node docker-setup.js. A script of an older CLI: delete it and run expressots containerize docker development. Delete it for good if your Dockerfile needs neither package.docker.json nor .docker-deps.`,
		),
	);
	process.exitCode = 1;
	return false;
}

/** Whether a package of the project is a file or a folder of this machine. */
function hasLocalPackages(cwd: string): boolean {
	try {
		const { dependencies, devDependencies } = JSON.parse(
			readFileSync(path.join(cwd, "package.json"), "utf-8"),
		);
		return Object.values({ ...dependencies, ...devDependencies }).some(
			(version) => /^(file|link):/.test(String(version)),
		);
	} catch {
		return false;
	}
}

/** Whether a file is in a folder, also after its links are followed. */
function isInFolder(file: string, folder: string): boolean {
	return realpathSync(file).startsWith(realpathSync(folder) + path.sep);
}

/** Whether a folder has nothing in it, or is not there. */
function isDirEmpty(dir: string): boolean {
	try {
		return readdirSync(dir).length === 0;
	} catch {
		return true;
	}
}
