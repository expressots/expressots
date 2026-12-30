import { CommandModule } from "yargs";
import { printError } from "../utils/cli-ui";
import { projectRoot } from "../check/cli";
import Compiler from "../utils/compiler";
import { projectApi } from "../utils/project-api";
import {
	ProjectError,
	printRefusal,
	refusalText,
} from "../utils/project-error";
import { resolveLlms } from "./resolve";
import { v5Guidance } from "./v5";
import fs from "fs";
import path from "path";

const DEFAULT_PACKAGE = "@expressots/core";

async function isV5Project(): Promise<boolean> {
	if (projectApi(undefined).api === "v5") return true;
	const root = projectRoot(process.cwd());
	if (!root) return false;
	try {
		const file = path.join(root, "expressots.config.ts");
		// Compiling the config takes most of a second: a v4 project, whose
		// config does not say v5 anywhere, does without.
		return (
			fs.readFileSync(file, "utf8").includes("v5") &&
			projectApi(await Compiler.loadConfig()).api === "v5"
		);
	} catch (error) {
		// No reason to print nothing: the text on stdout stays, and stderr
		// says what may be wrong with it.
		printRefusal(
			error instanceof ProjectError
				? error.message
				: refusalText({
						summary: "expressots.config.ts cannot be read.",
						why: (error instanceof Error
							? error.message
							: `${error}`
						).trim(),
						fix: `correct it and run this again. Until then a project with preview: "v5" gets the file of the installed package as it is, which may be v4's.`,
					}),
		);
		return false;
	}
}

interface LlmsArgs {
	package: string;
}

/**
 * Print the installed framework's guidance for language models.
 *
 * Models trained before v4 still write v3 APIs from memory. The package
 * ships `llms.txt` describing the current entry points and the removed
 * names; this command prints the copy that matches the version actually
 * installed in the project, so it can be pasted into an agent's context or
 * piped into a rules file. A v5 project gets v5's.
 */
export const llmsCommand = (): CommandModule<object, LlmsArgs> => ({
	command: "llms",
	describe:
		"Print the installed framework's llms.txt (guidance for AI coding tools)",
	builder: (yargs) =>
		yargs
			.option("package", {
				alias: "p",
				type: "string",
				default: DEFAULT_PACKAGE,
				describe: "Package whose llms.txt to print",
			})
			.example("$0 llms", `Print ${DEFAULT_PACKAGE}'s guidance`)
			.example(
				"$0 llms >> AGENTS.md",
				"Append it to the project's agent instructions",
			),
	handler: async (argv) => {
		let lookup = resolveLlms(argv.package, process.cwd());
		const v5Project =
			argv.package === DEFAULT_PACKAGE && (await isV5Project());
		if (v5Project && lookup.packageDir) {
			// A project on both versions has v4's core under this name, which
			// brings v5's as its own dependency.
			const beside = resolveLlms(
				"@expressots/core-v5",
				lookup.packageDir,
			);
			if (beside.llmsPath) lookup = beside;
		}

		if (!lookup.packageDir) {
			printError(
				`${argv.package} is not installed in this project.`,
				`npm i ${argv.package}`,
			);
			process.exitCode = 1;
			return;
		}

		if (!lookup.llmsPath) {
			printError(
				`${argv.package}@${lookup.version ?? "?"} does not ship an llms.txt (added in @expressots/core 4.3.0).`,
				`npm i ${argv.package}@latest`,
			);
			process.exitCode = 1;
			return;
		}

		// Raw text on stdout, nothing else: the output is meant to be piped.
		const text = fs.readFileSync(lookup.llmsPath, "utf8");
		const v5 = v5Project
			? v5Guidance(text, path.relative(process.cwd(), lookup.llmsPath))
			: undefined;
		process.stdout.write(v5 ?? text);
	},
});
