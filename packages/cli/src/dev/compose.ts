import { constants } from "os";
import chalk from "chalk";
import { safeSpawn, safeSpawnSync } from "../utils/safe-spawn";

/**
 * The Compose this machine has: `docker compose` (v2), or `docker-compose`
 * (v1) when there is no `docker` or it has no `compose`.
 *
 * It is asked for before the command runs, so a command that fails under v2
 * is reported once and is not run a second time under v1.
 */
function findCompose(
	cwd: string,
	env: NodeJS.ProcessEnv,
): { command: string; prefix: string[]; name: string } {
	const answers = (command: string, args: string[]): boolean => {
		const { error, status } = safeSpawnSync(command, args, {
			cwd,
			env,
			stdio: "ignore",
		});
		return !error && status === 0;
	};

	if (answers("docker", ["compose", "version"])) {
		return {
			command: "docker",
			prefix: ["compose"],
			name: "docker compose",
		};
	}
	if (answers("docker-compose", ["version"])) {
		return {
			command: "docker-compose",
			prefix: [],
			name: "docker-compose",
		};
	}

	throw new Error(
		"Neither `docker compose` nor `docker-compose` runs here. Install Docker Compose: https://docs.docker.com/compose/install/",
	);
}

/**
 * Whether Compose would build, or pull, an image of the file because this
 * machine does not have it. True as well when Compose cannot tell its images,
 * as v1 cannot.
 */
export function isImageMissing(composeFile: string, cwd: string): boolean {
	const { command, prefix } = findCompose(cwd, process.env);
	const { error, status, stdout } = safeSpawnSync(
		command,
		[...prefix, "-f", composeFile, "config", "--images"],
		{ cwd, stdio: ["ignore", "pipe", "ignore"] },
	);
	if (error || status !== 0) return true;
	const images = stdout.toString("utf-8").split(/\r?\n/).filter(Boolean);
	if (images.length === 0) return false;
	return (
		safeSpawnSync("docker", ["image", "inspect", ...images], {
			cwd,
			stdio: "ignore",
		}).status !== 0
	);
}

/**
 * Run docker-compose command synchronously
 */
export function runDockerCompose(
	args: string[],
	options: { cwd: string; env?: NodeJS.ProcessEnv },
): void {
	const { cwd, env = process.env } = options;
	const { command, prefix, name } = findCompose(cwd, env);

	// The arguments go as a list, with no shell to read the paths in them.
	const { error, status, signal } = safeSpawnSync(
		command,
		[...prefix, ...args],
		{ cwd, env, stdio: "inherit" },
	);

	if (error || status !== 0) {
		console.log(chalk.red(`Error running ${name}`));
		throw (
			error ??
			new Error(
				`${name} ${signal ? `was stopped by ${signal}` : `exited with code ${status}`}`,
			)
		);
	}
}

/**
 * Run a Compose command in the foreground. The CLI exits as it does: with its
 * exit code, or 128 plus the signal's number where a signal ended it, as a
 * shell reports it. A stop with Ctrl+C is no failure and exits with 0.
 */
export function spawnDockerCompose(
	args: string[],
	options: { cwd: string; env?: NodeJS.ProcessEnv },
): void {
	const { cwd, env = process.env } = options;
	const { command, prefix, name } = findCompose(cwd, env);

	// The terminal sends Ctrl+C to Compose too. Staying alive until Compose has
	// ended keeps the prompt from coming back while it still stops containers.
	let interrupted = false;
	const onInterrupt = (): void => {
		interrupted = true;
	};
	process.on("SIGINT", onInterrupt);

	safeSpawn(command, [...prefix, ...args], { cwd, env, stdio: "inherit" })
		.on("error", (error) => {
			process.off("SIGINT", onInterrupt);
			console.log(chalk.red(`Error running ${name}: ${error.message}`));
			process.exitCode = 1;
		})
		.on("exit", (code, signal) => {
			process.off("SIGINT", onInterrupt);
			// 130 is Ctrl+C as well: a shell in the container that got it, or
			// Compose where only Compose did.
			if (interrupted || code === 130 || signal === "SIGINT") return;
			process.exitCode =
				code ?? 128 + (signal ? constants.signals[signal] : 0);
		});
}
