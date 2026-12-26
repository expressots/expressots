/**
 * `expressots generate` in a v5 project, as `projectApi()` says.
 *
 * The commands, aliases, path forms and file names are v4's; the code in
 * the files is the v5 API from the project's core. Imports are
 * relative, so no tsconfig path alias is added.
 */

import { ExpressoConfig } from "@expressots/shared";
import fs from "node:fs";
import * as nodePath from "node:path";
import {
	printError,
	printGenerateSuccess,
	printSuccess,
	printWarning,
} from "../../utils/cli-ui";
import {
	addEntryToCreateModule,
	addModuleToCreateApp,
	listedModules,
	relativeImport,
	type WiringResult,
} from "../../utils/v5-wiring";
import type { V5Import } from "../../utils/project-api";
import { eventClass } from "./event-class";
import {
	freeName,
	keepsName,
	planFiles,
	readProject,
	v5Answer,
} from "./free-name";
import { placeOf, type NewRoute } from "./route-order";
import {
	FileOutput,
	getFileNameWithoutExtension,
	getNameWithScaffoldPattern,
	resolveFile,
	writeTemplate,
} from "./command-utils";
import {
	anyCaseToCamelCase,
	anyCaseToKebabCase,
	anyCaseToPascalCase,
} from "./string-utils";
import { handlerOptions } from "./v4-names";

type V5Options = {
	/** What the code imports the v5 API from. */
	core: V5Import;
	event?: string;
	priority?: number;
};

/**
 * Where each schematic goes under `sourceRoot` by default. A service and
 * its parts go in a feature folder named by the path (`src/user/...`);
 * the rest keep v4's folders. `scaffoldSchematics` in the config wins.
 */
export const V5_FOLDERS: Record<string, string> = {
	service: "",
	controller: "",
	usecase: "",
	dto: "",
	module: "",
	provider: "providers",
	entity: "entities",
	interceptor: "interceptors",
	event: "events",
	handler: "events",
	guard: "guards",
};

/** Schematics v5 has no counterpart for, and what to use instead. */
export const V5_REFUSED: Record<string, string> = {
	middleware:
		"v5 takes micro middleware functions: createApp(..., { middleware }) for every route, or a route's own { middleware }. Use an interceptor for work around the handler.",
	config: "add the variable to the defineEnv() schema in src/env.ts, and read it with inject(ENV).",
};

const TEMPLATES = "../templates/v5";

/**
 * The controller's route: its folder path, ending with the resource's own
 * name. `billing/invoice` is `/billing/invoice`, so a later
 * `billing/payment` does not land on the same route. (v4 uses the folder
 * alone, `/billing`, and siblings collide.)
 */
export function routeOf(path: string, file: string): string {
	const segments = path.split("/").filter(Boolean);
	const name = anyCaseToKebabCase(getFileNameWithoutExtension(file));
	if (segments[segments.length - 1] !== name) segments.push(name);
	return segments.join("/");
}

/** What a schematic declares, by what follows the name. */
const DECLARES: Record<string, Array<string>> = {
	service: [
		"Controller",
		"UseCase",
		"ParamsSchema",
		"RequestSchema",
		"RequestDTO",
		"ResponseDTO",
	],
	controller: ["Controller"],
	usecase: ["UseCase"],
	dto: ["RequestSchema", "RequestDTO", "ResponseDTO"],
	provider: ["Provider"],
	entity: [""],
	interceptor: ["Interceptor"],
	handler: ["Handler"],
	guard: ["Guard"],
	event: [""],
	module: ["Module"],
};

/** The names a schematic's files declare for a name. */
const declaredBy =
	(schematic: string) =>
	(name: string): Array<string> =>
		(DECLARES[schematic] ?? []).map(
			(suffix) =>
				`${schematic === "guard" ? anyCaseToCamelCase(name) : name}${suffix}`,
		);

/** The HTTP decorator and what the route takes, by method. */
export function routeShape(method: string | undefined) {
	const m = (method ?? "get").toLowerCase();
	const isGet = !["post", "put", "patch", "delete"].includes(m);
	const isPost = m === "post";
	const isUpdate = m === "put" || m === "patch";
	const isDelete = m === "delete";
	const hasParams = isUpdate || isDelete;
	const hasBody = isPost || isUpdate;
	const hasResponse = !isDelete;
	const decorator = isGet ? "GET" : m.toUpperCase();
	const imports = [
		decorator,
		...(isPost ? ["StatusCode"] : []),
		"controller",
		"inject",
	];
	return {
		decorator,
		isGet,
		isPost,
		isUpdate,
		isDelete,
		hasParams,
		hasBody,
		hasResponse,
		hasSchema: hasParams || hasBody,
		imports: imports.join(", "),
	};
}

async function prepare(
	schematic: string,
	target: string,
	method: string,
	config: ExpressoConfig,
): Promise<FileOutput> {
	const configured =
		config.scaffoldSchematics?.[
			schematic as keyof NonNullable<ExpressoConfig["scaffoldSchematics"]>
		];
	const out = await resolveFile({
		schematic,
		target,
		method,
		expressoConfig: { ...config, opinionated: true },
		folder: configured ?? V5_FOLDERS[schematic] ?? "",
	});
	return { ...out, outputPath: nodePath.posix.normalize(out.outputPath) };
}

/** Tell the person what to add by hand when a file could not be edited. */
function printByHand(file: string, lines: Array<string>): void {
	printWarning(`Add this to ${file} by hand:`, "wiring");
	for (const line of lines) console.log(`    ${line}`);
}

function report(
	result: WiringResult,
	what: string,
	file: string,
	lines: Array<string>,
): void {
	if (result === "added") printSuccess(`${what} added to ${file}`, "wiring");
	else if (result === "present")
		printSuccess(`${what} is already in ${file}`, "wiring");
	else if (result === "conflict") {
		printWarning(
			`${file} already lists another ${what}. Rename one of them, then:`,
			"wiring",
		);
		for (const line of lines) console.log(`    ${line}`);
	} else printByHand(file, lines);
}

/**
 * The folder a module goes in: the nearest folder above the controller
 * named like the module (`src/user/` for `src/user/create/...`), else the
 * controller's own folder.
 */
function moduleFolder(
	controllerPath: string,
	moduleFile: string,
	sourceRoot: string,
): string {
	const root = nodePath.posix.normalize(sourceRoot);
	let dir = nodePath.posix.dirname(controllerPath);
	const own = dir;
	while (dir.startsWith(root) && dir !== root) {
		if (nodePath.posix.basename(dir) === moduleFile) return dir;
		dir = nodePath.posix.dirname(dir);
	}
	return own;
}

/** Add `XModule` to `createApp(...)` in the app file. */
async function wireIntoApp(
	moduleName: string,
	modulePath: string,
	sourceRoot: string,
	before?: string,
): Promise<void> {
	const appPath = nodePath.posix.join(sourceRoot, "app.ts");
	const importLine = `import { ${moduleName} } from "${relativeImport(appPath, modulePath)}";`;
	const lines = [
		importLine,
		before
			? `createApp([${moduleName}, ${before}, ...], ...)`
			: `createApp([..., ${moduleName}], ...)`,
	];
	if (!fs.existsSync(appPath)) {
		printByHand(appPath, lines);
		return;
	}
	const source = fs.readFileSync(appPath, "utf8");
	const edit = addModuleToCreateApp(source, moduleName, importLine, before);
	if (edit.result === "added") fs.writeFileSync(appPath, edit.source, "utf8");
	report(edit.result, moduleName, appPath, lines);
}

/** Add a class to `createModule([...])` in a module file. */
function wireIntoModule(
	entryName: string,
	entryPath: string,
	modulePath: string,
	before?: string,
): void {
	const importLine = `import { ${entryName} } from "${relativeImport(modulePath, entryPath)}";`;
	const source = fs.readFileSync(modulePath, "utf8");
	const edit = addEntryToCreateModule(source, entryName, importLine, before);
	if (edit.result === "added")
		fs.writeFileSync(modulePath, edit.source, "utf8");
	report(edit.result, entryName, modulePath, [
		importLine,
		before
			? `createModule([${entryName}, ${before}, ...])`
			: `createModule([..., ${entryName}])`,
	]);
}

/** The `*.module.ts` in a folder, if there is exactly one. */
function moduleIn(dir: string): string | undefined {
	if (!fs.existsSync(dir)) return undefined;
	const modules = fs.readdirSync(dir).filter((f) => f.endsWith(".module.ts"));
	return modules.length === 1
		? nodePath.posix.join(dir, modules[0])
		: undefined;
}

/** The module of a file. One that is not there yet will be created. */
function moduleAt(file: string): NonNullable<NewRoute["module"]> {
	const isNew = !fs.existsSync(file);
	const [first] = isNew ? [] : listedModules(fs.readFileSync(file, "utf8"));
	return { name: first?.name ?? "", isNew };
}

async function generateService(
	target: string,
	method: string,
	config: ExpressoConfig,
	core: V5Import,
): Promise<void> {
	const shape = routeShape(method);
	const project = readProject(config.sourceRoot);
	const plan = await planFiles(
		"service",
		target,
		[method],
		async (path) => {
			const files = await Promise.all(
				["service", "usecase", "dto"].map((part) =>
					prepare(part, path, method, config),
				),
			);
			const [first] = files;
			const writes = files.map((one) => one.outputPath);
			const route = `/${routeOf(first.path, first.file)}${shape.hasParams ? "/:id" : ""}`;
			const names = [
				freeName(project, {
					out: first,
					writes,
					declares: declaredBy("service"),
				}),
				v5Answer(project, shape.decorator, route, writes),
			];
			// The module: the feature's own, created on first use.
			// A feature folder that has one module already keeps it.
			const moduleFile =
				(await getNameWithScaffoldPattern(first.moduleName)) ??
				first.moduleName;
			const folder = moduleFolder(
				first.outputPath,
				moduleFile,
				config.sourceRoot,
			);
			const modulePath =
				moduleIn(folder) ??
				nodePath.posix.join(folder, `${moduleFile}.module.ts`);
			if (!fs.existsSync(modulePath))
				names.push(
					freeName(project, {
						out: { className: first.moduleName, path: "" },
						writes: [modulePath],
						declares: declaredBy("module"),
					}),
				);
			const place = placeOf(
				project,
				{
					method: shape.decorator,
					path: route,
					entry: `${names[0].name}Controller`,
					writes,
					module: moduleAt(modulePath),
				},
				nodePath.posix.join(config.sourceRoot, "app.ts"),
			);
			return { files, names, modulePath, place };
		},
		config.sourceRoot,
	);
	const { modulePath, place } = plan;
	const [c, u, d] = plan.files;
	const fileName = getFileNameWithoutExtension(c.file);
	const className = plan.names[0].name;
	const data = {
		...shape,
		core,
		method: shape.decorator,
		className,
		fileName,
		useCase: anyCaseToCamelCase(className),
		route: routeOf(c.path, c.file),
		dtoImports: shape.hasSchema || shape.hasResponse,
	};

	writeTemplate({
		outputPath: c.outputPath,
		template: { path: `${TEMPLATES}/controller-service.tpl`, data },
	});
	writeTemplate({
		outputPath: u.outputPath,
		template: {
			path: `${TEMPLATES}/usecase-service.tpl`,
			data: { ...data, dtoImports: shape.hasBody || shape.hasResponse },
		},
	});
	writeTemplate({
		outputPath: d.outputPath,
		template: { path: `${TEMPLATES}/dto-service.tpl`, data },
	});
	await printGenerateSuccess("controller", c.outputPath);
	await printGenerateSuccess("usecase", u.outputPath);
	await printGenerateSuccess("dto", d.outputPath);

	const moduleName = `${anyCaseToPascalCase(c.moduleName)}Module`;
	const controllerName = `${className}Controller`;

	if (fs.existsSync(modulePath)) {
		wireIntoModule(controllerName, c.outputPath, modulePath, place.before);
	} else {
		writeTemplate({
			outputPath: modulePath,
			template: {
				path: `${TEMPLATES}/module-service.tpl`,
				data: {
					core,
					className,
					moduleName: anyCaseToPascalCase(c.moduleName),
					path: relativeImport(modulePath, c.outputPath),
				},
			},
		});
		await printGenerateSuccess("module", modulePath);
		await wireIntoApp(
			moduleName,
			modulePath,
			config.sourceRoot,
			place.before,
		);
	}

	if (place.note) printWarning(place.note, "wiring");
	printWarning(
		"The route is behind the application's guards: without a caller it answers 401. Add { public: true } to its options to open it.",
		"guards",
	);
}

/**
 * Generate one schematic in a v5 project.
 *
 * @returns the file written
 */
export async function v5Process(
	schematic: string,
	target: string,
	method: string,
	config: ExpressoConfig,
	options: V5Options,
): Promise<string> {
	if (V5_REFUSED[schematic]) {
		printError(
			`No ${schematic} in a v5 project: ${V5_REFUSED[schematic]}`,
			schematic,
		);
		process.exit(1);
	}

	if (schematic === "service") {
		await generateService(target, method, config, options.core);
		return target;
	}

	const project = readProject(config.sourceRoot);
	const event =
		schematic === "handler"
			? await eventClass(project, options.event, true, (path) =>
					prepare("event", path, method, config),
				)
			: undefined;
	const plan = await planFiles(
		schematic,
		target,
		[method, ...handlerOptions(schematic, options)],
		async (path) => {
			const file = await prepare(schematic, path, method, config);
			const named = freeName(project, {
				// Others refer to an event and a module by the name given.
				out:
					schematic === "module"
						? {
								className: file.moduleName || file.className,
								path: "",
							}
						: keepsName(schematic)
							? { className: file.className, path: "" }
							: file,
				writes: [file.outputPath],
				declares: declaredBy(schematic),
				imports: event ? ["EventHandler", event.name] : [],
			});
			if (schematic !== "controller")
				return { files: [file], names: [named] };
			const route = `/${routeOf(file.path, file.file)}`;
			const { decorator } = routeShape(method);
			const writes = [file.outputPath];
			const module = moduleIn(nodePath.posix.dirname(file.outputPath));
			return {
				files: [file],
				names: [named, v5Answer(project, decorator, route, writes)],
				place: placeOf(
					project,
					{
						method: decorator,
						path: route,
						entry: `${named.name}Controller`,
						writes,
						module: module ? moduleAt(module) : undefined,
					},
					nodePath.posix.join(config.sourceRoot, "app.ts"),
				),
			};
		},
		config.sourceRoot,
	);
	const [f] = plan.files;
	const { name } = plan.names[0];
	const write = (template: string, data: Record<string, string | boolean>) =>
		writeTemplate({
			outputPath: f.outputPath,
			template: {
				path: `${TEMPLATES}/${template}`,
				data: { core: options.core, ...data },
			},
		});

	switch (schematic) {
		case "controller":
			write("controller.tpl", {
				className: name,
				method: routeShape(method).decorator,
				route: routeOf(f.path, f.file),
			});
			break;
		case "usecase":
			write("usecase.tpl", { className: name });
			break;
		case "dto":
			write("dto.tpl", { className: name });
			break;
		case "provider":
			write("provider.tpl", { className: name });
			break;
		case "entity":
			write("entity.tpl", { className: name });
			break;
		case "module":
			write("module.tpl", {
				moduleName: name,
			});
			break;
		case "interceptor":
			write("interceptor.tpl", { className: name });
			break;
		case "event":
			write("event.tpl", { className: name });
			break;
		case "handler":
			write("handler.tpl", {
				className: name,
				eventName: event!.name,
				eventPath: relativeImport(f.outputPath, event!.file),
				priority: String(options.priority ?? 10),
			});
			break;
		case "guard":
			write("guard.tpl", {
				guardName: `${anyCaseToCamelCase(name)}Guard`,
			});
			break;
		default:
			printError(`Unknown schematic: ${schematic}`, schematic);
			process.exit(1);
	}

	await printGenerateSuccess(schematic, f.outputPath);

	// A controller or a handler works only once a module lists it.
	if (schematic === "controller" || schematic === "handler") {
		const entry = `${name}${schematic === "controller" ? "Controller" : "Handler"}`;
		const module = moduleIn(nodePath.posix.dirname(f.outputPath));
		if (module)
			wireIntoModule(entry, f.outputPath, module, plan.place?.before);
		else printByHand("a module", [`createModule([..., ${entry}])`]);
		if (plan.place?.note) printWarning(plan.place.note, "wiring");
	}
	if (schematic === "module") {
		printByHand(nodePath.posix.join(config.sourceRoot, "app.ts"), [
			`createApp([..., ${name}Module], ...)`,
		]);
	}

	return f.file;
}
