/**
 * `upgrade` command: what stands between a v4 project and the v5 API
 * (`@expressots/core/next`), one module at a time.
 *
 * It reads the project and reports. It runs none of the project's code and
 * writes no file. The design is in `docs/design/expressots-upgrade.md`.
 *
 * Exit status: 0 when nothing is left to do by hand, 1 when something is
 * blocked, 2 when it could not run.
 */

import type { CommandModule } from "yargs";
import { UpgradeError } from "./upgrade-error";

interface UpgradeCommandOptions {
	modules?: Array<string>;
	without?: string;
	json?: boolean;
}

export const upgradeCommand = (): CommandModule<
	object,
	UpgradeCommandOptions
> => ({
	command: "upgrade [modules..]",
	describe:
		"Report which modules of a v4 project can move to the v5 API, what they become, and what blocks the rest.",
	builder: (yargs) =>
		yargs
			.positional("modules", {
				type: "string",
				array: true,
				description:
					"Modules to move, as UserModule (default: every module)",
			})
			.option("without", {
				type: "string",
				requiresArg: true,
				description:
					"Accept losing application-wide middleware v5 does not have, e.g. rate-limit,session",
			})
			.option("json", {
				type: "boolean",
				default: false,
				description: "Print the result as one JSON object",
			}),
	handler: (argv) => {
		// Loaded here, not above: the other commands start without this
		// code and without the TypeScript compiler.
		const load = <T>(file: string): T =>
			// eslint-disable-next-line @typescript-eslint/no-require-imports
			require(file) as T;
		try {
			const { upgrade } = load<typeof import("./upgrade")>("./upgrade");
			const report = upgrade({
				cwd: process.cwd(),
				modules: argv.modules ?? [],
				without: (argv.without ?? "").split(","),
			});
			if (argv.json) {
				process.stdout.write(`${JSON.stringify(report.json)}\n`);
			} else {
				const { formatReport } =
					load<typeof import("./report")>("./report");
				process.stdout.write(`${formatReport(report).join("\n")}\n`);
			}
			// Not process.exit(): a long report into a pipe would be cut.
			process.exitCode = report.json.ok ? 0 : 1;
		} catch (error) {
			const failure =
				error instanceof UpgradeError
					? { message: error.message, fix: error.fix }
					: {
							message: `upgrade stopped on an error of its own: ${error instanceof Error ? error.message : String(error)}`,
							fix: "Nothing was changed. Report it with the file it was reading at https://github.com/expressots/expressots/issues",
						};
			if (argv.json) {
				process.stdout.write(
					`${JSON.stringify({ ok: false, error: { name: "UpgradeError", ...failure } })}\n`,
				);
			} else {
				process.stderr.write(
					`${failure.message}\n  Fix: ${failure.fix}\n`,
				);
			}
			process.exitCode = 2;
		}
	},
});
