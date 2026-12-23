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
 * Run a Compose command in the foreground, until it ends or the user stops it
 */
export function spawnDockerCompose(
	args: string[],
	options: { cwd: string; env?: NodeJS.ProcessEnv },
): void {
	const { cwd, env = process.env } = options;
	const { command, prefix, name } = findCompose(cwd, env);

	safeSpawn(command, [...prefix, ...args], {
		cwd,
		env,
		stdio: "inherit",
	}).on("error", (error) => {
		console.log(chalk.red(`Error running ${name}: ${error.message}`));
		process.exitCode = 1;
	});
}
