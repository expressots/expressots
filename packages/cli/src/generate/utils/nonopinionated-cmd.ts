import {
	anyCaseToCamelCase,
	anyCaseToKebabCase,
	anyCaseToPascalCase,
	anyCaseToUpperSnakeCase,
} from "./string-utils";
import { ExpressoConfig } from "@expressots/shared";

import { printGenerateSuccess, printWarning } from "../../utils/cli-ui";
import {
	detectProjectValidator,
	unvalidatedBodyHint,
	validatorFlags,
} from "./validator";
import { relativeImport } from "../../utils/v5-wiring";
import { eventClass } from "./event-class";
import {
	keepsName,
	freeName,
	freeRoute,
	planFiles,
	readProject,
} from "./free-name";
import {
	alsoDeclares,
	handlerOptions,
	writtenPriority,
	importedBy,
} from "./v4-names";
import {
	getFileNameWithoutExtension,
	getHttpMethod,
	resolveFile,
	writeTemplate,
} from "./command-utils";

/**
 * Additional options for v4.0 schematics
 */
type V4Options = {
	event?: string;
	priority?: number;
};

/**
 * What a schematic declares for a name. `suffix` is the schematic, or what
 * `scaffoldSchematics` calls it.
 */
function declaredBy(
	schematic: string,
	suffix: string,
	moduleName: string,
	name: string,
): Array<string> {
	const end = anyCaseToPascalCase(suffix);
	switch (schematic) {
		case "usecase":
			return [`${name}${suffix === "usecase" ? "UseCase" : end}`];
		case "dto":
			return [
				`${name}Request${end}Schema`,
				`${name}Request${end}`,
				`I${name}Request${end}`,
				`I${name}Response${end}`,
			];
		case "interceptor":
		case "handler":
		case "guard":
			return [`${name}${anyCaseToPascalCase(schematic)}`];
		case "controller":
		case "provider":
		case "entity":
		case "middleware":
		case "module":
			return [`${name}${end}`];
		default:
			return alsoDeclares(schematic, moduleName, name);
	}
}

/**
 * Process the non-opinionated command
 * @param schematic - The schematic
 * @param target - The target
 * @param method - The method
 * @param expressoConfig - The expresso config
 * @param v4Options - Additional options for v4.0 schematics
 */
export async function nonOpinionatedProcess(
	schematic: string,
	target: string,
	method: string,
	expressoConfig: ExpressoConfig,
	v4Options: V4Options = {},
): Promise<string> {
	const { sourceRoot } = expressoConfig;
	const resolve = (part: string, path: string) =>
		resolveFile({
			schematic: part,
			target: path,
			method,
			expressoConfig,
		});
	const project = readProject(sourceRoot);
	const event =
		schematic === "handler"
			? await eventClass(project, v4Options.event, false, (path) =>
					resolve("event", path),
				)
			: undefined;
	const parts =
		schematic === "service"
			? ["controller", "usecase", "dto", "module"]
			: [schematic];
	// The files of a service share one name, so all are known before the
	// first is written.
	const plan = await planFiles(
		schematic,
		target,
		[method, ...handlerOptions(schematic, v4Options)],
		async (path) => {
			const files = await Promise.all(
				parts.map((part) => resolve(part, path)),
			);
			const name = freeName(project, {
				out: keepsName(schematic)
					? { className: files[0].className, path: "" }
					: files[0],
				writes: files.map((one) => one.outputPath),
				declares: (word) =>
					parts.flatMap((part, i) =>
						declaredBy(
							part,
							files[i].schematic,
							files[i].moduleName,
							word,
						),
					),
				imports:
					schematic === "guard"
						? ["IGuard"]
						: parts.flatMap((part) =>
								importedBy(part, event?.name),
							),
			});
			return { files, names: [name] };
		},
		sourceRoot,
	);
	const className = plan.names[0].name;
	for (const [i, part] of parts.entries()) {
		const f = plan.files[i];
		const word = f.className.toLowerCase();
		switch (part) {
			case "usecase":
				await generateUseCase(
					f.outputPath,
					className,
					f.moduleName,
					f.path,
					f.fileName,
					f.schematic,
				);
				await printGenerateSuccess(f.schematic, f.file);
				break;
			case "controller":
				await generateController(
					f.outputPath,
					className,
					freeRoute(
						project,
						f,
						word,
						word,
						method,
						// A delete takes no id here, in a service either.
						false,
					),
					method,
					f.file,
					f.schematic,
				);
				await printGenerateSuccess(f.schematic, f.file);
				break;
			case "dto":
				await generateDTO(
					f.outputPath,
					className,
					f.moduleName,
					f.path,
					f.schematic,
				);
				await printGenerateSuccess(f.schematic, f.file);
				break;
			case "provider":
				await generateProvider(
					f.outputPath,
					className,
					f.moduleName,
					f.path,
					f.schematic,
				);
				await printGenerateSuccess(f.schematic, f.file);
				break;
			case "entity":
				await generateEntity(
					f.outputPath,
					className,
					f.moduleName,
					f.path,
					f.schematic,
				);
				await printGenerateSuccess(f.schematic, f.file);
				break;
			case "middleware":
				await generateMiddleware(
					f.outputPath,
					className,
					f.moduleName,
					f.path,
					f.schematic,
				);
				await printGenerateSuccess(f.schematic, f.file);
				break;
			case "module":
				await generateModule(
					f.outputPath,
					className,
					f.moduleName,
					f.path,
					f.schematic,
				);
				await printGenerateSuccess(f.schematic, f.file);
				break;
			// NEW v4.0 schematics
			case "interceptor":
				await generateInterceptor(
					f.outputPath,
					className,
					v4Options.priority ?? 10,
				);
				await printGenerateSuccess("interceptor", f.file);
				break;
			case "event":
				await generateEvent(f.outputPath, className);
				await printGenerateSuccess("event", f.file);
				break;
			case "handler":
				await generateHandler(
					f.outputPath,
					className,
					event!.name,
					relativeImport(f.outputPath, event!.file),
					writtenPriority(v4Options.priority, 100),
				);
				await printGenerateSuccess("handler", f.file);
				break;
			case "guard":
				await generateGuard(f.outputPath, className);
				await printGenerateSuccess("guard", f.file);
				break;
			case "config":
				await generateConfig(f.outputPath, className, f.moduleName);
				await printGenerateSuccess("config", f.file);
				break;
		}
	}

	return plan.files[parts.length - 1].file;
}

/* Generate Resource */
/**
 * Generate a use case
 * @param outputPath - The output path
 * @param className - The class name
 * @param moduleName - The module name
 * @param path - The path
 * @param template - The template
 */
async function generateUseCase(
	outputPath: string,
	className: string,
	moduleName: string,
	path: string,
	fileName: string,
	schematic: string,
	template?: string,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: template
				? template
				: "../templates/nonopinionated/usecase.tpl",
			data: {
				className,
				moduleName,
				path,
				fileName,
				schematic:
					schematic === "usecase"
						? "UseCase"
						: anyCaseToPascalCase(schematic),
			},
		},
	});
}

/**
 * Generate a controller
 * @param outputPath - The output path
 * @param className - The class name
 * @param route - The route
 * @param method - The method
 * @param file - The file
 */
async function generateController(
	outputPath: string,
	className: string,
	route: string,
	method: string,
	file: string,
	schematic: string,
): Promise<void> {
	const templateBasedMethod = "../templates/nonopinionated/controller.tpl";
	writeTemplate({
		outputPath,
		template: {
			path: templateBasedMethod,
			data: {
				className,
				fileName: getFileNameWithoutExtension(file),
				useCase: anyCaseToCamelCase(className),
				route,
				construct: anyCaseToKebabCase(className),
				// Without one the class is empty, and waits for its routes.
				method: method ? getHttpMethod(method) : "",
				schematic: anyCaseToPascalCase(schematic),
			},
		},
	});
}

/**
 * Generate a DTO
 * @param outputPath - The output path
 * @param className - The class name
 * @param moduleName - The module name
 * @param path - The path
 */
async function generateDTO(
	outputPath: string,
	className: string,
	moduleName: string,
	path: string,
	schematic: string,
): Promise<void> {
	const validator = detectProjectValidator();
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/dto.tpl",
			data: {
				className,
				moduleName,
				path,
				schematic: anyCaseToPascalCase(schematic),
				...validatorFlags(validator),
			},
		},
	});
	const hint = unvalidatedBodyHint(validator);
	if (hint) printWarning(hint, "dto");
}

/**
 * Generate a provider
 * @param outputPath - The output path
 * @param className - The class name
 * @param moduleName - The module name
 * @param path - The path
 */
async function generateProvider(
	outputPath: string,
	className: string,
	moduleName: string,
	path: string,
	schematic: string,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/provider.tpl",
			data: {
				className,
				moduleName,
				path,
				schematic: anyCaseToPascalCase(schematic),
			},
		},
	});
}

/**
 * Generate an entity
 * @param outputPath - The output path
 * @param className - The class name
 * @param moduleName - The module name
 * @param path - The path
 */
async function generateEntity(
	outputPath: string,
	className: string,
	moduleName: string,
	path: string,
	schematic: string,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/entity.tpl",
			data: {
				className,
				moduleName,
				path,
				schematic: anyCaseToPascalCase(schematic),
			},
		},
	});
}

/**
 * Generate a middleware
 * @param outputPath - The output path
 * @param className - The class name
 * @param moduleName - The module name
 * @param path - The path
 */
async function generateMiddleware(
	outputPath: string,
	className: string,
	moduleName: string,
	path: string,
	schematic: string,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/middleware.tpl",
			data: {
				className,
				moduleName,
				path,
				schematic: anyCaseToPascalCase(schematic),
			},
		},
	});
}

/**
 * Generate a module
 * @param outputPath - The output path
 * @param className - The class name
 * @param moduleName - The module name
 * @param path - The path
 */
async function generateModule(
	outputPath: string,
	className: string,
	moduleName: string,
	path: string,
	schematic: string,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/module.tpl",
			data: {
				className,
				moduleName: className
					? anyCaseToPascalCase(className)
					: anyCaseToPascalCase(moduleName),
				path,
				schematic: anyCaseToPascalCase(schematic),
			},
		},
	});
}

// NEW v4.0 Schematic Generators

/**
 * Generate an interceptor
 */
async function generateInterceptor(
	outputPath: string,
	className: string,
	priority: number,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/interceptor.tpl",
			data: {
				className: anyCaseToPascalCase(className),
				priority: priority.toString(),
			},
		},
	});
}

/**
 * Generate an event
 */
async function generateEvent(
	outputPath: string,
	className: string,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/event.tpl",
			data: {
				className: anyCaseToPascalCase(className),
			},
		},
	});
}

/**
 * Generate an event handler
 */
async function generateHandler(
	outputPath: string,
	className: string,
	eventName: string,
	eventPath: string,
	priority: string | false,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/handler.tpl",
			data: {
				className: anyCaseToPascalCase(className),
				eventName,
				eventPath,
				priority,
			},
		},
	});
}

/**
 * Generate a guard
 */
async function generateGuard(
	outputPath: string,
	className: string,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/guard.tpl",
			data: {
				className: anyCaseToPascalCase(className),
			},
		},
	});
}

/**
 * Generate a config module
 */
async function generateConfig(
	outputPath: string,
	className: string,
	moduleName: string,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/nonopinionated/config.tpl",
			data: {
				className: anyCaseToPascalCase(className),
				moduleName: anyCaseToCamelCase(moduleName || className),
				envPrefix: anyCaseToUpperSnakeCase(className),
			},
		},
	});
}
