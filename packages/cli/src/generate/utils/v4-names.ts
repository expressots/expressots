/** What both of v4's layouts declare and import in a generated file. */

import { anyCaseToCamelCase, anyCaseToKebabCase } from "./string-utils";

/** The names of an event's and a config's file. */
export function alsoDeclares(
	schematic: string,
	moduleName: string,
	name: string,
): Array<string> {
	if (schematic === "event") return [`${name}Event`];
	if (schematic !== "config") return [];
	// Two configs of a folder may share a constant, but not with an import.
	const constant = `${anyCaseToCamelCase(moduleName || name)}Config`;
	return [
		`${name}Config`,
		...(constant === "defineConfig" ? [constant] : []),
	];
}

/** The names a schematic's file imports that a class could be given too. */
export function importedBy(schematic: string, event = ""): Array<string> {
	switch (schematic) {
		case "module":
			return ["ContainerModule", "CreateModule"];
		case "middleware":
			return ["ExpressoMiddleware", "NextFunction"];
		case "interceptor":
			return ["IInterceptor"];
		case "handler":
			return ["IEventHandler", event];
		case "config":
			return ["defineConfig"];
		default:
			return [];
	}
}

/** The options of a handler, for a command that is printed. */
export const handlerOptions = (
	schematic: string,
	{ event, priority = 10 }: { event?: string; priority?: number },
): Array<string> =>
	schematic === "handler"
		? [
				...(event ? [`--event ${anyCaseToKebabCase(event)}`] : []),
				...(priority === 10 ? [] : [`--priority ${priority}`]),
			]
		: [];
