/**
 * `upgrade` command: what stands between a v4 project and the v5 API
 * of `@expressots/core` 5, one module at a time.
 *
 * It reads the project and reports. Without `--write` it runs none of the
 * project's code and writes no file. The design is in `docs/design/expressots-upgrade.md`.
 *
 * Exit status: 0 when nothing is left to do by hand, 1 when something is
 * blocked, 2 when it could not run.
 */

import type { CommandModule } from "yargs";
import { installLine, packageManagerOf } from "../utils/project-packages";
import { UpgradeError } from "./upgrade-error";

interface UpgradeCommandOptions {
	modules?: Array<string>;
	without?: string | Array<string>;
	json?: boolean;
	write?: boolean;
}

/**
 * The command that installs what upgrade wrote, for the project's package
 * manager. pnpm, Yarn and Bun see that the package of an alias changed.
 *
 * npm compares versions only: core 5 in place of compat 5, which is installed
 * under the same name, counts as installed, unless the command names it.
 *
 * A candidate of 5 needs npm's flag once: the peer range of an installed
 * studio-agent 4, `>=4.0.0-0`, accepts 5.0.0 and refuses 5.0.0-rc.1.
 */
export const install = ({
	root,
	files,
}: {
	root: string;
	files: ReadonlyArray<{ last?: string; after: string; path: string }>;
}): string => {
	if (packageManagerOf(root) !== "npm") return installLine(root, root);
	const isLast = files.some(({ last }) => last !== undefined);
	const manifest = files.find(({ path }) => path === "package.json");
	const text = manifest?.last ?? manifest?.after ?? "";
	const range = /"@expressots\/core"\s*:\s*"([~^]?)(\d[^"\s]*)"/.exec(text);
	if (!isLast || !range)
		return /"npm:@expressots\/compat@[~^]?\d+\.\d+\.\d+-/.test(text)
			? "npm install --legacy-peer-deps"
			: "npm install";
	return `npm install ${range[1] ? "" : "--save-exact "}"@expressots/core@${range[1]}${range[2]}"`;
};

export const upgradeCommand = (): CommandModule<
	object,
	UpgradeCommandOptions
> => ({
	command: "upgrade [modules..]",
	describe:
		"Move a v4 project to the v5 API: show what each module becomes and what blocks the rest, and with --write change the files.",
	builder: (yargs) =>
		yargs
			.positional("modules", {
				type: "string",
				array: true,
				description:
					"Modules to move, as UserModule (default: every module)",
			})
			.option("write", {
				type: "boolean",
				default: false,
				description:
					"Change the files of every module that is ready, once git has them committed",
			})
			.option("without", {
				type: "string",
				requiresArg: true,
				description:
					"Accept losing application-wide middleware upgrade does not replace, e.g. rate-limit,session",
			})
			.option("json", {
				type: "boolean",
				default: false,
				description: "Print the result as one JSON object",
			}),
	handler: async (argv) => {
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
				// An array when the option is given more than once.
				without: String(argv.without ?? "").split(","),
				write: argv.write,
			});
			const { json, plan } = report;
			if (argv.write && plan) {
				const { write } = load<typeof import("./write")>("./write");
				await write(plan);
				json.changes = [];
				json.written = plan.files.map(({ path }) => path);
				if (plan.files.some(({ last }) => last !== undefined))
					json.notes = [
						"Install before anything else: the files import from @expressots/core 5 now, and nothing compiles or starts with the version still installed.",
						...(json.notes ?? []),
					];
				for (const module of json.modules)
					if (module.status === "ready") module.status = "written";
				json.next = [
					...(json.written.includes("package.json")
						? [install(plan)]
						: []),
					...(json.ok ? [] : json.next),
				];
			}
			if (argv.json) {
				process.stdout.write(`${JSON.stringify(report.json)}\n`);
			} else {
				const { formatReport } =
					load<typeof import("./report")>("./report");
				process.stdout.write(`${formatReport(report).join("\n")}\n`);
			}
			// Not process.exit(): a long report into a pipe would be cut.
			process.exitCode = json.ok ? 0 : 1;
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
