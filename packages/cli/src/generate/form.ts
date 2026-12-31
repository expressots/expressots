import { Pattern } from "@expressots/shared";
import { printError } from "../utils/cli-ui";
import Compiler from "../utils/compiler";
import { projectApi } from "../utils/project-api";
import { ProjectError } from "../utils/project-error";
import { nonOpinionatedProcess } from "./utils/nonopinionated-cmd";
import { opinionatedProcess } from "./utils/opinionated-cmd";
import { v5Process } from "./utils/v5-cmd";

/**
 * Create a template props
 * @param schematic
 * @param path
 * @param method
 * @param event - Event class name (for handler generation)
 * @param priority - Priority for interceptors/handlers, when one was given
 */
type CreateTemplateProps = {
	schematic: string;
	path: string;
	method: string;
	event?: string;
	priority?: number;
};

/**
 * Create a template based on the schematic
 * @param schematic - the schematic to create
 * @param path - the path to create the schematic
 * @param method - the http method
 * @returns the file created
 */
export const createTemplate = async ({
	schematic,
	path: target,
	method,
	event,
	priority,
}: CreateTemplateProps) => {
	// yargs makes NaN of `--priority abc`, and a list of two of them.
	if (priority !== undefined && !Number.isFinite(priority))
		throw new ProjectError({
			summary: "--priority takes one number. Nothing was written.",
			fix: `expressots generate ${schematic} ${target} --priority 5`,
		});
	const config = await Compiler.loadConfig();
	const patterns: Array<unknown> = Object.values(Pattern);
	const { scaffoldPattern } = config;
	if (!patterns.includes(scaffoldPattern))
		throw new ProjectError({
			summary: scaffoldPattern
				? `The scaffoldPattern "${scaffoldPattern}" of expressots.config.ts is none that generate knows. Nothing was written.`
				: "expressots.config.ts has no scaffoldPattern. Nothing was written.",
			fix: `set scaffoldPattern to one of ${patterns.map((one) => `"${one}"`).join(", ")}.`,
		});

	const project = projectApi(config);
	if (project.api === "unknown") {
		printError(`${project.why} ${project.fix}`, schematic);
		process.exit(1);
	}

	let returnFile = "";
	if (project.api === "v5") {
		returnFile = await v5Process(schematic, target, method, config, {
			core: project.coreImport,
			event,
			priority,
		});
	} else if (config.opinionated) {
		returnFile = await opinionatedProcess(
			schematic,
			target,
			method,
			config,
			{ event, priority },
		);
	} else {
		returnFile = await nonOpinionatedProcess(
			schematic,
			target,
			method,
			config,
			{ event, priority },
		);
	}

	return returnFile;
};
