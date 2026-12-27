import { Argv, CommandModule } from "yargs";
import { printWarning } from "../utils/cli-ui";
import { projectForm } from "./form";
import { type NewFlags, validateNewFlags } from "./flags";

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

const V4 = "Only with --compat:";

const NEW_COMMAND_EPILOG = `With -p nothing is asked:
  expressots new my-app -p npm                      v5
  expressots new my-app -p npm --compat             v4, application template
  expressots new my-app -p npm --compat -t micro    v4, one file, no DI container

Presets of the application template:
  api (default)  security, compression, rate limit
  web            api, cookies, session
  graphql        api, Apollo
  microservice   parsing, compression
  minimal        parsing`;

type NewArgs = NewFlags & { projectName: string; directory?: string };

const commandOptions = (yargs: Argv): Argv<NewArgs> => {
	const terminalWidth =
		typeof process.stdout.columns === "number" && process.stdout.columns > 0
			? Math.max(process.stdout.columns, 100)
			: 120;

	return yargs
		.wrap(terminalWidth)
		.positional("project-name", {
			describe: "Name of the project and its folder",
			type: "string",
		})
		.option("package-manager", {
			describe: "Package manager",
			type: "string",
			choices: [...PACKAGE_MANAGER_CHOICES],
			alias: "p",
		})
		.option("directory", {
			describe: "Parent folder of the project",
			type: "string",
			alias: "d",
		})
		.option("compat", {
			describe: "Write a v4 project, on @expressots/compat",
			type: "boolean",
		})
		.option("template", {
			describe: `${V4} template`,
			type: "string",
			choices: [...TEMPLATE_CHOICES],
			alias: "t",
		})
		.option("preset", {
			describe: `${V4} middleware of the application template`,
			type: "string",
			choices: [...MIDDLEWARE_PRESET_CHOICES],
			alias: "s",
		})
		.option("events", {
			describe: `${V4} add the event example to the application template`,
			type: "boolean",
			alias: "e",
		})
		.option("target", {
			describe: `${V4} deployment target of the micro template`,
			type: "string",
			choices: [...TARGET_CHOICES],
		})
		.option("preview", { type: "boolean", hidden: true })
		.check((argv) => validateNewFlags(argv as NewFlags))
		.epilog(NEW_COMMAND_EPILOG) as unknown as Argv<NewArgs>;
};

const createProject = (): CommandModule<object, NewArgs> => {
	return {
		command: "new <project-name> [package-manager] [template] [directory]",
		describe: "Create a v5 application, or a v4 one with --compat",
		builder: commandOptions,
		handler: async ({ projectName, preview, ...args }) => {
			if (preview)
				printWarning(
					"--preview is no longer needed: v5 is what `new` writes.",
					"new",
				);
			return await projectForm(projectName, args);
		},
	};
};

export { createProject, NEW_COMMAND_EPILOG };
