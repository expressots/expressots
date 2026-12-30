import {
	anyCaseToCamelCase,
	anyCaseToKebabCase,
	anyCaseToPascalCase,
	anyCaseToUpperSnakeCase,
} from "./string-utils";
import * as nodePath from "node:path";
import fs from "fs";
import { printGenerateSuccess, printWarning } from "../../utils/cli-ui";
import {
	detectProjectValidator,
	unvalidatedBodyHint,
	validatorFlags,
} from "./validator";
import {
	extractFirstWord,
	FileOutput,
	getFileNameWithoutExtension,
	getHttpMethod,
	getNameWithScaffoldPattern,
	checkPathStyle,
	PathStyle,
	resolveFile,
	schematicFolder,
	writeTemplate,
} from "./command-utils";
import { eventClass } from "./event-class";
import {
	keepsName,
	freeName,
	freeRoute,
	type Named,
	planFiles,
	readProject,
} from "./free-name";
import {
	alsoDeclares,
	handlerOptions,
	writtenPriority,
	importedBy,
} from "./v4-names";
import { addControllerToModule } from "../../utils/add-controller-to-module";
import { addModuleToContainerByPath } from "../../utils/add-module-to-container";
import {
	generatePathAlias,
	updateTsconfigPaths,
} from "../../utils/update-tsconfig-paths";
import { relativeImport } from "../../utils/v5-wiring";
import { ExpressoConfig } from "@expressots/shared";

/**
 * Additional options for v4.0 schematics
 */
type V4Options = {
	event?: string;
	priority?: number;
};

const dtoNames = (name: string): Array<string> => [
	`${name}RequestSchema`,
	`${name}RequestDTO`,
	`I${name}RequestDTO`,
	`I${name}ResponseDTO`,
];

/** What a schematic declares for a name. */
const DECLARES: Record<string, (name: string) => Array<string>> = {
	service: (name) => [
		`${name}Controller`,
		`${name}UseCase`,
		...dtoNames(name),
	],
	controller: (name) => [`${name}Controller`],
	usecase: (name) => [`${name}UseCase`],
	dto: dtoNames,
	provider: (name) => [`${name}Provider`],
	entity: (name) => [`${name}Entity`],
	middleware: (name) => [`${name}Middleware`],
	interceptor: (name) => [`${name}Interceptor`],
	handler: (name) => [`${name}Handler`],
	guard: (name) => [`${name}Guard`],
	module: (name) => [`${name}Module`],
};

/**
 * Process commands for opinionated service scaffolding
 * @param schematic - Resource to scaffold
 * @param target - Target path
 * @param method - HTTP method
 * @param expressoConfig - Expresso configuration [expressots.config.ts]
 * @param v4Options - Additional options for v4.0 schematics
 * @returns
 */
export async function opinionatedProcess(
	schematic: string,
	target: string,
	method: string,
	expressoConfig: ExpressoConfig,
	v4Options: V4Options = {},
): Promise<string> {
	const { sourceRoot, scaffoldSchematics } = expressoConfig;
	const resolve = (part: string, path: string): Promise<FileOutput> =>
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
	const isService = schematic === "service";
	// The files of a service share one name, so all are known before the
	// first is written.
	const plan = await planFiles(
		schematic,
		target,
		[method, ...handlerOptions(schematic, v4Options)],
		async (path) => {
			const files = await Promise.all(
				(isService
					? ["service", "usecase", "dto", "module"]
					: [schematic]
				).map((part) => resolve(part, path)),
			);
			const writes = files.map((one) => one.outputPath);
			const [first] = files;
			const names = [
				freeName(project, {
					// A module is named after the feature, not after its file.
					out:
						schematic === "module"
							? { className: first.moduleName, path: "" }
							: keepsName(schematic)
								? { className: first.className, path: "" }
								: first,
					writes,
					declares:
						DECLARES[schematic] ??
						((name) =>
							alsoDeclares(schematic, first.moduleName, name)),
					imports:
						schematic === "guard"
							? ["IGuard"]
							: importedBy(schematic, event?.name),
				}),
			];
			if (!isService) return { files, names, module: undefined };
			const module = await serviceModule(files[3], checkPathStyle(path));
			// A module the feature has already keeps its name.
			if (!fs.existsSync(module.outputPath)) {
				module.named = freeName(project, {
					out: module,
					writes: [module.outputPath],
					declares: (name) => [`${name}Module`],
					imports: importedBy("module"),
				});
				names.push(module.named);
			}
			return { files, names, module };
		},
		sourceRoot,
	);
	const [f, u, d] = plan.files;
	const className = plan.names[0].name;
	// `/user` for `user/create`, and `/user/create` when another controller
	// answers this method there.
	const route = (): string =>
		freeRoute(
			project,
			f,
			f.path.replace(/\/$/, ""),
			anyCaseToKebabCase(f.fileName),
			method,
			isService,
		);
	switch (schematic) {
		case "service": {
			await generateControllerService(
				f.outputPath,
				className,
				route(),
				method,
				f.file,
			);

			await generateUseCaseService(
				u.outputPath,
				className,
				method,
				u.moduleName,
				u.path,
				u.fileName,
			);

			await generateDTO(d.outputPath, className, d.moduleName, d.path);

			const module = plan.module!;
			await writeServiceModule(module, f.outputPath, className);

			await printGenerateSuccess("controller", f.file);
			await printGenerateSuccess("usecase", f.file);
			await printGenerateSuccess("dto", f.file);
			await printGenerateSuccess("module", module.file);
			break;
		}
		case "usecase":
			await generateUseCase(
				f.outputPath,
				className,
				f.moduleName,
				f.path,
				f.fileName,
			);
			await printGenerateSuccess(schematic, f.file);
			break;
		case "controller":
			await generateController(
				f.outputPath,
				className,
				route(),
				method,
				f.file,
			);
			await printGenerateSuccess(schematic, f.file);
			break;
		case "dto":
			await generateDTO(f.outputPath, className, f.moduleName, f.path);
			await printGenerateSuccess(schematic, f.file);
			break;
		case "provider":
			await generateProvider(
				f.outputPath,
				className,
				f.moduleName,
				f.path,
			);
			await printGenerateSuccess(schematic, f.file);
			break;
		case "entity":
			await generateEntity(f.outputPath, className, f.moduleName, f.path);
			await printGenerateSuccess(schematic, f.file);
			break;
		case "middleware":
			await generateMiddleware(
				f.outputPath,
				className,
				f.moduleName,
				f.path,
			);
			await printGenerateSuccess(schematic, f.file);
			break;
		case "module":
			await generateModule(f.outputPath, className, className, f.path);
			await printGenerateSuccess(schematic, f.file);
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
				await eventImport(
					f.outputPath,
					event!.file,
					sourceRoot,
					schematicFolder("event", scaffoldSchematics) ?? "events",
				),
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

	return f.file;
}

/* Generate Resource */

/**
 * Generate a controller service
 * @param outputPath - The output path
 * @param className - The class name
 * @param moduleName - The module name
 * @param route - The route
 * @param method - The method
 * @param file - The file
 */
async function generateControllerService(
	outputPath: string,
	className: string,
	route: string,
	method: string,
	file: string,
): Promise<void> {
	let templateBasedMethod = "";

	switch (method) {
		case "put":
			templateBasedMethod =
				"../templates/opinionated/controller-service-put.tpl";
			break;
		case "patch":
			templateBasedMethod =
				"../templates/opinionated/controller-service-patch.tpl";
			break;
		case "post":
			templateBasedMethod =
				"../templates/opinionated/controller-service-post.tpl";
			break;
		case "delete":
			templateBasedMethod =
				"../templates/opinionated/controller-service-delete.tpl";
			break;
		default:
			templateBasedMethod =
				"../templates/opinionated/controller-service-get.tpl";
			break;
	}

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
				method: getHttpMethod(method),
				// The body is validated with the library the project has.
				...validatorFlags(detectProjectValidator()),
			},
		},
	});
}

/**
 * Generate a use case
 * @param outputPath - The output path
 * @param className - The class name
 * @param moduleName - The module name
 * @param path - The path
 * @param template - The template
 */
async function generateUseCaseService(
	outputPath: string,
	className: string,
	method: string,
	moduleName: string,
	path: string,
	fileName: string,
): Promise<void> {
	let templateBasedMethod = "";

	switch (method) {
		case "put":
			templateBasedMethod =
				"../templates/opinionated/usecase-service.tpl";
			break;
		case "patch":
			templateBasedMethod =
				"../templates/opinionated/usecase-service.tpl";
			break;
		case "post":
			templateBasedMethod =
				"../templates/opinionated/usecase-service.tpl";
			break;
		case "delete":
			templateBasedMethod =
				"../templates/opinionated/usecase-service-delete.tpl";
			break;
		default:
			templateBasedMethod = "../templates/opinionated/usecase.tpl";
			break;
	}
	writeTemplate({
		outputPath,
		template: {
			path: templateBasedMethod,
			data: {
				className,
				moduleName,
				path,
				fileName,
			},
		},
	});
}

/**
 * Generate a use case
 * @param outputPath - The output path
 * @param className - The class name
 * @param moduleName - The module name
 * @param path - The path
 * @param fileName - The file name
 */
async function generateUseCase(
	outputPath: string,
	className: string,
	moduleName: string,
	path: string,
	fileName: string,
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/opinionated/usecase.tpl",
			data: {
				className,
				moduleName,
				path,
				fileName,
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
): Promise<void> {
	const templateBasedMethod =
		"../templates/opinionated/controller-service.tpl";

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
				method: getHttpMethod(method),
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
): Promise<void> {
	const validator = detectProjectValidator();
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/opinionated/dto.tpl",
			data: {
				className,
				moduleName,
				path,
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
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/opinionated/provider.tpl",
			data: {
				className,
				moduleName,
				path,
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
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/opinionated/entity.tpl",
			data: {
				className,
				moduleName,
				path,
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
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/opinionated/middleware.tpl",
			data: {
				className,
				moduleName,
				path,
			},
		},
	});
}

/** The module a service is listed in: one for each feature. */
type ServiceModule = {
	file: string;
	outputPath: string;
	folderToScaffold: string;
	/** The feature, and the folders that can go in front of it. */
	className: string;
	path: string;
	/** The name, for a module that does not exist yet. */
	named?: Named;
};

/**
 * Where the module of a service goes.
 * - `user-create` (sugar): `user/user.module.ts`, for all of the feature
 * - `user/create` (nested): `user.module.ts`, beside the feature's folder
 * - `user` (single): `user/user.module.ts`, beside the controller
 * @param m - The file of a module on its own, for the same path
 * @param pathStyle - Path command style [sugar, nested, single]
 */
async function serviceModule(
	m: FileOutput,
	pathStyle: PathStyle,
): Promise<ServiceModule> {
	const { path, folderToScaffold, moduleName } = m;
	const isNested = pathStyle === PathStyle.Nested;
	const isSingle = pathStyle === PathStyle.Single;
	const className = isNested ? nodePath.basename(path, "/") : moduleName;
	const name = isNested
		? className
		: isSingle
			? await extractFirstWord(m.file)
			: await getNameWithScaffoldPattern(moduleName);
	const file = `${name}.module.ts`;
	const folder = nodePath.join(folderToScaffold, path, isSingle ? "" : "..");
	return {
		file,
		outputPath: nodePath.join(folder, file).replace(/\\/g, "/"),
		folderToScaffold,
		className,
		path: isNested ? path : "",
	};
}

/** List a service's controller in its module, which is created on first use. */
async function writeServiceModule(
	module: ServiceModule,
	controllerFile: string,
	className: string,
): Promise<void> {
	const { outputPath, folderToScaffold, named } = module;
	const controllerPath = relativeImport(outputPath, controllerFile);
	if (!named) {
		await addControllerToModule(
			outputPath,
			`${className}Controller`,
			controllerPath,
		);
		return;
	}

	writeTemplate({
		outputPath,
		template: {
			path: "../templates/opinionated/module-service.tpl",
			data: {
				className,
				moduleName: named.name,
				path: controllerPath,
			},
		},
	});

	await addModuleToContainerByPath(
		`${named.name}Module`,
		outputPath,
		folderToScaffold,
		// The folder's name, `useCases` for `src/useCases`.
		nodePath.basename(folderToScaffold),
	);
}

/** How a handler imports its event: by the alias of the events' folder. */
async function eventImport(
	handlerFile: string,
	eventFile: string,
	sourceRoot: string,
	folder: string,
): Promise<string> {
	const inFolder = nodePath.posix.relative(
		nodePath.posix.join(sourceRoot, folder),
		eventFile,
	);
	if (inFolder.startsWith(".."))
		return relativeImport(handlerFile, eventFile);
	await updateTsconfigPaths(folder, sourceRoot);
	return `${generatePathAlias(folder)}/${inFolder.replace(/\.ts$/, "")}`;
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
): Promise<void> {
	writeTemplate({
		outputPath,
		template: {
			path: "../templates/opinionated/module.tpl",
			data: {
				className,
				moduleName: anyCaseToPascalCase(moduleName),
				path,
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
			path: "../templates/opinionated/interceptor.tpl",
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
			path: "../templates/opinionated/event.tpl",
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
			path: "../templates/opinionated/handler.tpl",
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
			path: "../templates/opinionated/guard.tpl",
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
			path: "../templates/opinionated/config.tpl",
			data: {
				className: anyCaseToPascalCase(className),
				moduleName: anyCaseToCamelCase(moduleName || className),
				envPrefix: anyCaseToUpperSnakeCase(className),
			},
		},
	});
}
