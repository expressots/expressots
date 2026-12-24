import { existsSync, readdirSync, readFileSync, realpathSync } from "fs";
import path, { join } from "path";
import chalk from "chalk";
import { safeSpawnSync } from "../utils/safe-spawn";
import { isImageMissing } from "./compose";

/**
 * Before each build, run the docker-setup.js of a project with local
 * packages, so that no image has an old copy of them. It makes
 * package.docker.json and .docker-deps. Compose builds with `build`, and also
 * without it when it finds no image.
 *
 * @returns Whether the containers can start: false when the script failed,
 *   which is said here.
 */
export function prepareLocalPackages(options: {
	cwd: string;
	composeFile: string;
	build: boolean;
}): boolean {
	const { cwd, composeFile, build } = options;
	const script = join(cwd, "docker-setup.js");
	if (!hasLocalPackages(cwd) || !existsSync(script)) return true;

	const isNeeded =
		build ||
		!existsSync(join(cwd, "package.docker.json")) ||
		isDirEmpty(join(cwd, ".docker-deps")) ||
		isImageMissing(composeFile, cwd);
	if (!isNeeded) return true;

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
			"   Fix the cause above, or see it again with: node docker-setup.js. If an older CLI wrote the script, delete it and run: expressots containerize docker development. Delete the script if your Dockerfile.development needs neither package.docker.json nor .docker-deps.",
		),
	);
	return false;
}

/** Whether a package of the project is a file or a folder of this machine. */
function hasLocalPackages(cwd: string): boolean {
	try {
		const { dependencies, devDependencies } = JSON.parse(
			readFileSync(join(cwd, "package.json"), "utf-8"),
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
