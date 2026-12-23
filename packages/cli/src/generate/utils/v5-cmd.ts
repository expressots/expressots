/**
 * `expressots generate` in a v5 preview project (`preview: "v5"` in
 * `expressots.config.ts`).
 *
 * The commands, aliases, path forms and file names are v4's; the code in
 * the files is the v5 API from `@expressots/core/next`. Imports are
 * relative, so no tsconfig path alias is added.
 */

import { ExpressoConfig } from "@expressots/shared";
import fs from "node:fs";
import * as nodePath from "node:path";
import { globSync } from "glob";
import {
	printError,
	printGenerateSuccess,
	printSuccess,
	printWarning,
} from "../../utils/cli-ui";
import {
	addEntryToCreateModule,
	addModuleToCreateApp,
	relativeImport,
	type WiringResult,
} from "../../utils/v5-wiring";
import {
	FileOutput,
	getFileNameWithoutExtension,
	getNameWithScaffoldPattern,
	validateAndPrepareFile,
	writeTemplate,
} from "./command-utils";
import {
	anyCaseToCamelCase,
	anyCaseToKebabCase,
	anyCaseToPascalCase,
} from "./string-utils";

type V5Options = {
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
};

/** The classes, types and constants the project declares, tests left out. */
function declaredNames(sourceRoot: string, writes: Array<string>): Set<string> {
	const names = new Set<string>();
	const own = new Set(writes.map((file) => nodePath.resolve(file)));
	for (const file of globSync(`${sourceRoot}/**/*.ts`, {
		ignore: ["**/node_modules/**", "**/*.{spec,test,d}.ts"],
		posix: true,
	})) {
		// A file written again does not stand in its own way.
		if (own.has(nodePath.resolve(file))) continue;
		for (const [, name] of fs
			.readFileSync(file, "utf8")
			.matchAll(/\b(?:class|const|interface|type)\s+([\w$]+)/g))
			names.add(name);
	}
	return names;
}

/**
 * The name for the classes of `invoice/create`: `Create`, from the last word
 * as in v4, unless the project has a class of that name already, as
 * `user/create` gives. Then the folders go in front: `InvoiceCreate`.
 */
function freeName(
	schematic: string,
	out: FileOutput,
	sourceRoot: string,
	writes: Array<string>,
): string {
	const last = anyCaseToPascalCase(out.className);
	const declares = DECLARES[schematic];
	if (!declares) return last;
	const taken = declaredNames(sourceRoot, writes);
	const isTaken = (name: string): boolean =>
		declares.some((suffix) =>
			taken.has(
				`${schematic === "guard" ? anyCaseToCamelCase(name) : name}${suffix}`,
			),
		);
	const folders = routeOf(out.path, out.file).split("/").slice(0, -1);
	let name = last;
	while (isTaken(name) && folders.length > 0)
		name = `${anyCaseToPascalCase(folders.pop() as string)}${name}`;
	if (name !== last)
		printSuccess(
			`${last} is taken in this project: the name is ${name}`,
			schematic,
		);
	return name;
}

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
	const out = await validateAndPrepareFile({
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
): Promise<void> {
	const appPath = nodePath.posix.join(sourceRoot, "app.ts");
	const importLine = `import { ${moduleName} } from "${relativeImport(appPath, modulePath)}";`;
	const lines = [importLine, `createApp([..., ${moduleName}], ...)`];
	if (!fs.existsSync(appPath)) {
		printByHand(appPath, lines);
		return;
	}
	const source = fs.readFileSync(appPath, "utf8");
	const edit = addModuleToCreateApp(source, moduleName, importLine);
	if (edit.result === "added") fs.writeFileSync(appPath, edit.source, "utf8");
	report(edit.result, moduleName, appPath, lines);
}

/** Add a class to `createModule([...])` in a module file. */
function wireIntoModule(
	entryName: string,
	entryPath: string,
	modulePath: string,
): void {
	const importLine = `import { ${entryName} } from "${relativeImport(modulePath, entryPath)}";`;
	const source = fs.readFileSync(modulePath, "utf8");
	const edit = addEntryToCreateModule(source, entryName, importLine);
	if (edit.result === "added")
		fs.writeFileSync(modulePath, edit.source, "utf8");
	report(edit.result, entryName, modulePath, [
		importLine,
		`createModule([..., ${entryName}])`,
	]);
}

/** The `*.module.ts` in a folder, if there is exactly one. */
function moduleIn(dir: string): string | undefined {
	const modules = fs.readdirSync(dir).filter((f) => f.endsWith(".module.ts"));
	return modules.length === 1
		? nodePath.posix.join(dir, modules[0])
		: undefined;
}

/**
 * Find the file that declares an event class, so the handler can import
 * it: `<kebab-name>.event.ts` anywhere under `sourceRoot`.
 */
function findEventFile(
	eventName: string,
	sourceRoot: string,
	fallbackFolder: string,
): string {
	const file = `${anyCaseToKebabCase(eventName)}.event.ts`;
	const found = globSync(`${sourceRoot}/**/${file}`, {
		ignore: "**/node_modules/**",
		posix: true,
	});
	if (found.length === 1) return found[0];
	return nodePath.posix.join(fallbackFolder, file);
}

async function generateService(
	target: string,
	method: string,
	config: ExpressoConfig,
): Promise<void> {
	const shape = routeShape(method);
	const c = await prepare("service", target, method, config);
	const u = await prepare("usecase", target, method, config);
	const d = await prepare("dto", target, method, config);
	const fileName = getFileNameWithoutExtension(c.file);
	const className = freeName("service", c, config.sourceRoot, [
		c.outputPath,
		u.outputPath,
		d.outputPath,
	]);
	const data = {
		...shape,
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

	// The module: the feature's own, created on first use.
	// A feature folder that has one module already keeps it.
	const moduleFile =
		(await getNameWithScaffoldPattern(c.moduleName)) ?? c.moduleName;
	const folder = moduleFolder(c.outputPath, moduleFile, config.sourceRoot);
	const modulePath =
		moduleIn(folder) ??
		nodePath.posix.join(folder, `${moduleFile}.module.ts`);
	const moduleName = `${anyCaseToPascalCase(c.moduleName)}Module`;
	const controllerName = `${className}Controller`;

	if (fs.existsSync(modulePath)) {
		wireIntoModule(controllerName, c.outputPath, modulePath);
	} else {
		writeTemplate({
			outputPath: modulePath,
			template: {
				path: `${TEMPLATES}/module-service.tpl`,
				data: {
					className,
					moduleName: anyCaseToPascalCase(c.moduleName),
					path: relativeImport(modulePath, c.outputPath),
				},
			},
		});
		await printGenerateSuccess("module", modulePath);
		await wireIntoApp(moduleName, modulePath, config.sourceRoot);
	}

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
	options: V5Options = {},
): Promise<string> {
	if (V5_REFUSED[schematic]) {
		printError(
			`No ${schematic} in a v5 preview project: ${V5_REFUSED[schematic]}`,
			schematic,
		);
		process.exit(1);
	}

	if (schematic === "service") {
		await generateService(target, method, config);
		return target;
	}

	const f = await prepare(schematic, target, method, config);
	const name = freeName(schematic, f, config.sourceRoot, [f.outputPath]);
	const write = (template: string, data: Record<string, string | boolean>) =>
		writeTemplate({
			outputPath: f.outputPath,
			template: { path: `${TEMPLATES}/${template}`, data },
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
				moduleName: anyCaseToPascalCase(f.moduleName || name),
			});
			break;
		case "interceptor":
			write("interceptor.tpl", { className: name });
			break;
		case "event":
			write("event.tpl", { className: name });
			break;
		case "handler": {
			const eventName = anyCaseToPascalCase(options.event ?? "MyEvent");
			const eventFile = findEventFile(
				eventName,
				config.sourceRoot,
				nodePath.posix.join(config.sourceRoot, V5_FOLDERS.event),
			);
			write("handler.tpl", {
				className: name,
				eventName,
				eventPath: relativeImport(f.outputPath, eventFile),
				priority: String(options.priority ?? 10),
			});
			if (!fs.existsSync(eventFile)) {
				printWarning(
					`${eventFile} does not exist yet: expressots g ev ${anyCaseToKebabCase(eventName)}`,
					"handler",
				);
			}
			break;
		}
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
		if (module) wireIntoModule(entry, f.outputPath, module);
		else printByHand("a module", [`createModule([..., ${entry}])`]);
	}
	if (schematic === "module") {
		printByHand(nodePath.posix.join(config.sourceRoot, "app.ts"), [
			`createApp([..., ${anyCaseToPascalCase(f.moduleName || name)}Module], ...)`,
		]);
	}

	return f.file;
}
