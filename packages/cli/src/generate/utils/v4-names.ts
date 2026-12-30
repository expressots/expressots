/** What both of v4's layouts declare and import in a generated file. */

import { anyCaseToCamelCase, anyCaseToKebabCase } from "./string-utils";
import { isIdentifier } from "./valid-name";

/** The names of an event's and a config's file. */
export function alsoDeclares(
	schematic: string,
	moduleName: string,
	name: string,
): Array<string> {
	if (schematic === "event") return [`${name}Event`];
	if (schematic !== "config") return [];
	// Two configs of a folder may share a constant, but not with an import,
	// and it has to be one.
	const constant = `${anyCaseToCamelCase(moduleName || name)}Config`;
	return [
		`${name}Config`,
		...(constant === "defineConfig" || !isIdentifier(constant)
			? [constant]
			: []),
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

/**
 * The priority to write into a handler, as text. Nothing where it is the
 * default: v5's is 0, v4's is 100.
 */
export const writtenPriority = (
	given: number | undefined,
	byDefault: number,
): string | false =>
	given !== undefined && given !== byDefault && String(given);

/** The options of a handler, for a command that is printed. */
export const handlerOptions = (
	schematic: string,
	{ event, priority }: { event?: string; priority?: number },
): Array<string> =>
	schematic === "handler"
		? [
				...(event ? [`--event ${anyCaseToKebabCase(event)}`] : []),
				...(priority === undefined ? [] : [`--priority ${priority}`]),
			]
		: [];
