import { printError } from "../utils/cli-ui";
import Compiler from "../utils/compiler";
import { projectApi } from "../utils/project-api";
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
	const config = await Compiler.loadConfig();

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
