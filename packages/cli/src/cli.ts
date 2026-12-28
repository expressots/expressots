#!/usr/bin/env node

// First: it has to run before the other imports load.
import "./utils/exit-always-ends";
import { readFileSync } from "fs";
import { resolve } from "path";
import chalk from "chalk";
import yargs, { type CommandModule } from "yargs";
import { hideBin } from "yargs/helpers";
import {
	buildCommand,
	devCommand,
	prodCommand,
} from "./commands/project.commands";
import { checkCommand } from "./check";
import { containerize } from "./containerize";
import { cicdCommand } from "./cicd";
import { migrateCommand } from "./migrate";
import { profileCommand } from "./profile";
import { devContainerCommand } from "./dev";
import { costsCommand } from "./costs";
import { generateProject } from "./generate";
import { helpCommand } from "./help/cli";
import { infoProject } from "./info";
import { inspectCommand } from "./inspect";
import { llmsCommand } from "./llms";
import { createProject } from "./new";
import { addProviderCMD, removeProviderCMD } from "./providers";
import { createExternalProviderCMD } from "./providers/create/cli";
import { printError, printHeader } from "./utils/cli-ui";
import { printMainHelp } from "./help/main-help";
import { tryPrintCommandHelp } from "./help/command-help-registry";
import { scriptsCommand } from "./scripts";
import { studioCommand } from "./studio";
import { openApiCommand } from "./openapi";
import { upgradeCommand } from "./upgrade";
import { ProjectError, printRefusal, refusalText } from "./utils/project-error";
import { namesOf, wrongCall } from "./utils/wrong-call";

/**
 * The current version of the ExpressoTS Bundle.
 * Derived from this CLI package's own package.json — single source of truth.
 * The compiled binary lives at `bin/cli.js`, so the package.json is one
 * directory above `__dirname`. When running from source via tsx the layout
 * is `src/cli.ts` -> `../package.json`, which still resolves correctly.
 */
function readBundleVersion(): string {
	try {
		const pkgPath = resolve(__dirname, "..", "package.json");
		const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
			version?: string;
		};
		if (typeof pkg.version === "string" && pkg.version.length > 0) {
			return pkg.version;
		}
	} catch {
		// fall through to the safe default below
	}
	return "0.0.0";
}

export const BUNDLE_VERSION = readBundleVersion();

// Respect the NO_COLOR convention (https://no-color.org). chalk v4 does
// not auto-detect this, so we disable color output explicitly when the
// variable is present (regardless of its value).
if (process.env.NO_COLOR !== undefined) {
	chalk.level = 0;
}

// Intercept the *top-level* help (and the bare no-command invocation)
// to render our refined, grouped help screen instead of the sprawling
// default yargs output. Per-command help (e.g. `new --help`) is left to
// yargs so its rich, command-specific epilogs still work.
const cliArgs = hideBin(process.argv);
const TOP_LEVEL_HELP_TOKENS = new Set(["help", "--help", "-h"]);
const isTopLevelHelp =
	cliArgs.length === 0 ||
	(cliArgs.length === 1 && TOP_LEVEL_HELP_TOKENS.has(cliArgs[0]));

if (isTopLevelHelp) {
	printMainHelp(BUNDLE_VERSION);
	process.exit(0);
}

// Commands that are gone, and what to use instead. Before the help, so that
// `templates --help` gets the answer too.
const TEMPLATES_REMOVED = `The "templates" command has been removed. Use "containerize", "cicd" or "migrate": each writes its files without templates.`;
const REMOVED = new Map([
	[
		"run",
		`The "run" command has been removed. Use "dev", "prod" or "build" instead.`,
	],
	["templates", TEMPLATES_REMOVED],
	["tpl", TEMPLATES_REMOVED],
]);
const removed = REMOVED.get(cliArgs[0]);
if (removed) {
	printError(removed, "expressots help");
	process.exit(1);
}

// Intercept per-command help (e.g. `costs --help`) for commands that have a
// registered spec, rendering the same refined, grouped screen as the rest of
// the CLI. Commands without a spec fall through to yargs' default help.
if (tryPrintCommandHelp(cliArgs, BUNDLE_VERSION)) {
	process.exit(0);
}

// Only show the banner in interactive terminals. When output is piped
// (CI, file redirection, shell completion), the header would be noise.
if (process.stdout.isTTY) {
	printHeader(BUNDLE_VERSION);
}

const COMMANDS = [
	createProject(),
	devCommand,
	buildCommand,
	prodCommand,
	checkCommand(),
	inspectCommand(),
	upgradeCommand(),
	createExternalProviderCMD(),
	addProviderCMD(),
	removeProviderCMD(),
	generateProject(),
	containerize(),
	cicdCommand(),
	migrateCommand(),
	profileCommand(),
	devContainerCommand(),
	costsCommand(),
	scriptsCommand(),
	studioCommand(),
	openApiCommand(),
	infoProject(),
	llmsCommand(),
	helpCommand(),
] as Array<CommandModule>;
const COMMAND_NAMES = [...COMMANDS.flatMap(namesOf), "completion"];

COMMANDS.reduce(
	(cli, command) => cli.command(command),
	yargs(cliArgs).scriptName("expressots"),
)
	.completion("completion", "Generate a shell completion script (bash/zsh)")
	.demandCommand(1, "You need at least one command before moving on")
	.strict()
	.fail((msg, err, yargs) => {
		if (msg) {
			const [, unknown] = /^Unknown arguments?: (.*)$/.exec(msg) ?? [];
			if (unknown) {
				// What yargs hands over has the options of the command called.
				const { getDescriptions } = yargs as unknown as {
					getDescriptions(): Record<string, unknown>;
				};
				printRefusal(
					refusalText(
						wrongCall(
							cliArgs,
							unknown.split(", "),
							COMMAND_NAMES,
							Object.keys(getDescriptions()),
						),
					),
				);
			} else {
				printError(msg, "expressots help");
			}
		} else if (err instanceof ProjectError) {
			printRefusal(err.message);
		} else if (err) {
			printError(err.stack ?? err.message, "command-validator");
		} else {
			printError(
				"Command invalid. Consider updating the CLI.",
				"command-validator",
			);
			yargs.showHelp();
		}
		process.exit(1);
	})
	.epilog(
		`${chalk.bold.green("For more information:")} \n\n` +
			`${"🌐 visit:".padEnd(12)} https://expresso-ts.com\n` +
			`${"💖 Sponsor:".padEnd(12)} https://github.com/sponsors/expressots`,
	)
	.help("help", "Show command help")
	.alias("h", "help")
	.version(BUNDLE_VERSION)
	.alias("V", "version")
	.wrap(140)
	.parse();
