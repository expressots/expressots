/**
 * `check` command — find out whether the application would start,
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
import Compiler from "../utils/compiler";
import { RUNTIMES, RUNTIME_ENV, resolveRuntime } from "../utils/runtime";
import { runCheck, supportsCheckRuns, type CheckOutcome } from "./run-check";

interface CheckCommandOptions {
	json?: boolean;
	runtime?: string;
	timeout?: number;
}

/** Seconds a check run may take before it is stopped. */
const DEFAULT_TIMEOUT_SECONDS = 60;

/**
 * The program and arguments that start the application once, with no
 * watcher: `tsx` for Node, as `dev` uses, or Bun.
 */
export function buildCheckCommand(
	runtime: "node" | "bun",
	sourceRoot: string,
	entryPoint: string,
): { command: string; args: Array<string> } {
	const entry = `./${sourceRoot}/${entryPoint}.ts`;
	return runtime === "bun"
		? { command: "bun", args: [entry] }
		: { command: "tsx", args: [entry] };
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
	const cwd = process.cwd();

	if (!supportsCheckRuns(cwd)) {
		return {
			ok: false,
			error: {
				name: "CheckError",
				summary:
					"This project's @expressots/core does not support check runs.",
				message:
					"This project's @expressots/core does not support check runs. Upgrade @expressots/core and @expressots/adapter-express to 4.4.0 or later.",
			},
		};
	}

	const { entryPoint, sourceRoot } = await Compiler.loadConfig();
	const runtime = resolveRuntime(options.runtime);
	const { command, args } = buildCheckCommand(
		runtime,
		sourceRoot,
		entryPoint,
	);

	return runCheck({
		command,
		args,
		cwd,
		timeoutMs: (options.timeout ?? DEFAULT_TIMEOUT_SECONDS) * 1000,
		// With --json the only thing printed is the result.
		showOutput: !options.json,
	});
}

export const checkCommand = (): CommandModule<object, CheckCommandOptions> => {
	return {
		command: "check",
		describe:
			"Check that the application would start, without starting it.",
		builder: {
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
			runtime: {
				alias: "r",
				type: "string",
				choices: RUNTIMES as ReadonlyArray<string>,
				description: `Runtime that launches the app (default: bun when the project uses Bun and it is installed, otherwise node; or set ${RUNTIME_ENV})`,
			},
		},
		handler: async (argv) => {
			let outcome: CheckOutcome;
			try {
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
