import chalk from "chalk";
import { Argv, CommandModule } from "yargs";
import { projectForm } from "./form";
import {
	resolveTargetFromChoice,
	templateSupportsTargetPrompt,
	validatePreviewFlags,
	validateTargetTemplate,
} from "./target-prompt";

type CommandModuleArgs = object;

export const PACKAGE_MANAGER_CHOICES = [
	"npm",
	"yarn",
	"pnpm",
	...(process.platform !== "win32" ? ["bun"] : []),
] as const;

export const TEMPLATE_CHOICES = ["application", "micro"] as const;

export const TARGET_CHOICES = ["cloudflare"] as const;

export const MIDDLEWARE_PRESET_CHOICES = [
	"api",
	"web",
	"graphql",
	"microservice",
	"minimal",
] as const;

const formatInlineChoices = (choices: readonly string[]): string =>
	choices.join(", ");

const NEW_COMMAND_EPILOG = [
	chalk.bold("Available choices"),
	"",
	chalk.bold("Templates") + ` (${formatInlineChoices(TEMPLATE_CHOICES)})`,
	"  application   Full REST/GraphQL API (DI, controllers, lifecycle, presets)",
	"  micro         Single-file HTTP service via micro(), no DI container",
	chalk.dim(
		"  Tip: add -e / --events with application to scaffold application-with-events",
	),
	"",
	chalk.bold("Targets") + ` (${formatInlineChoices(TARGET_CHOICES)})`,
	"  cloudflare    Cloudflare Workers deployment target (micro template only)",
	chalk.dim(
		"  Also offered as a prompt when you pick the micro template interactively",
	),
	"",
	chalk.bold("Package managers") +
		` (${formatInlineChoices(PACKAGE_MANAGER_CHOICES)})`,
	...(process.platform === "win32"
		? [chalk.dim("  bun is not available on Windows")]
		: []),
	"",
	chalk.bold("Middleware presets") +
		` (${formatInlineChoices(MIDDLEWARE_PRESET_CHOICES)})` +
		chalk.dim(" (application template only)"),
	"  api            REST API: security, compression, rate limit (default)",
	"  web            api + cookies and session",
	"  graphql        GraphQL stack + Apollo scaffold",
	"  microservice   Minimal parsing + compression",
	"  minimal        parse() only; wire the rest yourself",
	"",
	chalk.bold("Flags"),
	"  -e, --events   boolean: use application-with-events (not a separate -t value)",
	"  --preview      boolean: the v5 preview (@expressots/core/next); pass -p, not -t",
	"",
	chalk.bold("Provider packages") +
		chalk.dim(" (not expressots new): expressots create --provider <name>"),
	"",
	chalk.bold("Silent vs interactive"),
	"  Pass -t and -p together for non-interactive scaffold (CI-friendly).",
	"  Omit both for prompts (template, package manager, preset, events, target).",
].join("\n");

const commandOptions = (yargs: Argv): Argv => {
	const terminalWidth =
		typeof process.stdout.columns === "number" && process.stdout.columns > 0
			? Math.max(process.stdout.columns, 100)
			: 120;

	return yargs
		.wrap(terminalWidth)
		.positional("project-name", {
			describe: "The name of the project",
			type: "string",
		})
		.option("template", {
			describe: "Project template",
			type: "string",
			choices: [...TEMPLATE_CHOICES],
			alias: "t",
		})
		.option("target", {
			describe: "Deployment target",
			type: "string",
			choices: [...TARGET_CHOICES],
		})
		.option("package-manager", {
			describe: "Package manager",
			type: "string",
			choices: [...PACKAGE_MANAGER_CHOICES],
			alias: "p",
		})
		.option("preset", {
			describe: "Middleware preset (application template only)",
			type: "string",
			choices: [...MIDDLEWARE_PRESET_CHOICES],
			alias: "s",
		})
		.option("events", {
			describe:
				"Scaffold application-with-events (boolean flag; do not pass a value)",
			type: "boolean",
			alias: "e",
		})
		.option("preview", {
			describe:
				"Scaffold the v5 preview: the v5 API from @expressots/core/next (boolean flag)",
			type: "boolean",
		})
		.option("directory", {
			describe: "Parent directory for the new project",
			type: "string",
			alias: "d",
		})
		.implies("template", "package-manager")
		.implies("preview", "package-manager")
		.check((argv) => {
			validatePreviewFlags(argv.preview as boolean | undefined, {
				template: argv.template as string | undefined,
				target: argv.target as string | undefined,
				preset: argv.preset as string | undefined,
				events: argv.events as boolean | undefined,
			});
			// These flags shape a template, so they need -t (or, for -p,
			// --preview). Checked here, not with .implies(), so that a flag
			// that cannot go with --preview gets validatePreviewFlags' reason.
			if (!argv.template && !argv.preview) {
				for (const flag of [
					"package-manager",
					"preset",
					"events",
					"target",
				]) {
					if (argv[flag] !== undefined) {
						throw new Error(
							`Missing dependent arguments:\n ${flag} -> template`,
						);
					}
				}
			}
			return validateTargetTemplate(
				argv.target as string | undefined,
				argv.template as string | undefined,
			);
		})
		.epilog(NEW_COMMAND_EPILOG);
};

const createProject = (): CommandModule<CommandModuleArgs, any> => {
	return {
		command: "new <project-name> [package-manager] [template] [directory]",
		describe: "Create ExpressoTS application.",
		builder: commandOptions,
		handler: async ({
			projectName,
			packageManager,
			template,
			directory,
			preset,
			events,
			target,
			preview,
		}) => {
			return await projectForm(projectName, [
				packageManager,
				preview ? "preview" : template,
				directory,
				preset,
				events,
				target,
			]);
		},
	};
};

export {
	resolveTargetFromChoice,
	templateSupportsTargetPrompt,
	validateTargetTemplate,
};

export { createProject, NEW_COMMAND_EPILOG };
