/**
 * The name of a generated class: the short one, `Create` for `user/create`,
 * unless the project has it already or the file imports it. Shared by v4's
 * and v5's generators. A command that finds no free name writes nothing.
 */

import fs from "node:fs";
import * as nodePath from "node:path";
import { globSync } from "glob";
import { printError, printSuccess, printWarning } from "../../utils/cli-ui";
import { claimFile, getHttpMethod, type FileOutput } from "./command-utils";
import { anyCaseToKebabCase, anyCaseToPascalCase } from "./string-utils";
import type { Place } from "./route-order";
import { typeScriptOf, v4Controllers } from "./v4-routes";
import { isIdentifier, isUnsafe, nameError, otherNames } from "./valid-name";

/**
 * A line that is only a comment: the examples in generated files name
 * classes that do not exist.
 */
const COMMENT_LINE = /^[ \t]*(?:\/\/|\*(?!\/)|\/\*(?!.*\*\/)).*$/gm;

/** A route of v5, as the source has it. */
export type V5Route = {
	method: string;
	path: string;
	name: string;
	file: string;
};

/** What the project's files say, tests left out: each name, and its files. */
export type Project = {
	/** Classes, types and constants. */
	declared: Map<string, Array<string>>;
	/** The classes other files can import. */
	exported: Map<string, Array<string>>;
	/** The files with a `@controller()`. */
	controllers: Array<string>;
	/**
	 * What the routes answer: v5's as `GET /user/:`, v4's as `Get /user/:`,
	 * once `readV4Routes()` has read them.
	 */
	answers: Map<string, Array<string>>;
	/** v5's routes, with the class that has each. */
	routes: Array<V5Route>;
	/** Every file that was read. */
	files: Array<string>;
	/** The prefixes of the v4 controllers that cannot be read. */
	prefixes: Map<string, Array<string>>;
};

/** As v5 compares two routes: a parameter's name does not matter. */
const answerKey = (method: string, path: string): string =>
	`${method} /${path
		.split("/")
		.filter(Boolean)
		.map((part) => part.replace(/:.+/, ":"))
		.join("/")}`;

/** Express does not look at the case. */
const v4Key = (method: string, path: string): string =>
	answerKey(method, path.toLowerCase());

const add = (
	to: Map<string, Array<string>>,
	key: string,
	file: string,
): void => {
	const files = to.get(key);
	if (!files) to.set(key, [file]);
	else if (!files.includes(file)) files.push(file);
};

/** Read the project's sources, once for a command. */
export function readProject(sourceRoot: string): Project {
	const project: Project = {
		declared: new Map(),
		exported: new Map(),
		controllers: [],
		answers: new Map(),
		routes: [],
		files: [],
		prefixes: new Map(),
	};
	for (const file of globSync(`${sourceRoot}/**/*.ts`, {
		ignore: ["**/node_modules/**", "**/*.{spec,test,d}.ts"],
		posix: true,
	}).sort()) {
		const source = fs.readFileSync(file, "utf8").replace(COMMENT_LINE, "");
		project.files.push(file);
		for (const [, name] of source.matchAll(
			/\b(?:class|const|interface|type)\s+([\w$]+)/g,
		))
			add(project.declared, name, file);
		for (const [, name] of source.matchAll(
			/\bexport\s+(?:abstract\s+)?class\s+([\w$]+)/g,
		))
			add(project.exported, name, file);
		if (/@(?:[\w$]+\.)?controller\(/.test(source))
			project.controllers.push(file);
		let prefix = "";
		let name = "";
		for (const [, what, path = "", className] of source.matchAll(
			/@(controller|GET|POST|PUT|PATCH|DELETE)\((?:\s*["'`]([^"'`]*)["'`])?|\bclass\s+([\w$]+)/g,
		)) {
			if (className) name = className;
			else if (what === "controller") prefix = path;
			else {
				const whole = `/${prefix}/${path}`
					.replace(/\/{2,}/g, "/")
					.replace(/(.)\/$/, "$1");
				add(project.answers, answerKey(what, whole), file);
				project.routes.push({ method: what, path: whole, name, file });
			}
		}
	}
	return project;
}

/** Read what v4's controllers answer. Only a new controller needs it. */
function readV4Routes(project: Project): void {
	if (project.controllers.length === 0) return;
	const ts = typeScriptOf(process.cwd());
	for (const file of project.controllers) {
		const source = fs.readFileSync(file, "utf8");
		const controllers = ts
			? v4Controllers(ts, source)
			: [...source.matchAll(/@controller\(\s*["'`]([^"'`]*)["'`]/g)].map(
					([, prefix]) => ({ prefix, routes: undefined }),
				);
		for (const { prefix, routes } of controllers) {
			if (!routes) add(project.prefixes, v4Key("", prefix), file);
			for (const { method, path } of routes ?? [])
				add(project.answers, v4Key(method, path), file);
		}
	}
}

/** The first of the files that this command does not write again. */
function other(
	files: Array<string> | undefined,
	writes: Array<string>,
): string | undefined {
	const own = new Set(writes.map((file) => nodePath.resolve(file)));
	return files?.find((file) => !own.has(nodePath.resolve(file)));
}

/** What to name, and what the name may not be. */
export type Naming = {
	/** The word the name is made of, and the folders that can go in front. */
	out: Pick<FileOutput, "className" | "path">;
	/** Every file the command writes. */
	writes: Array<string>;
	/** What those files declare, for a name. */
	declares: (name: string) => Array<string>;
	/** What they import: a file cannot declare such a name. */
	imports?: Array<string>;
};

/** A name that cannot be used: `file` has it, or the generated file imports it. */
type Clash = { name: string; file?: string };

export type Named = {
	name: string;
	/** The name without a folder in front. */
	short: string;
	/** What the files declare for it that is no name in TypeScript. */
	invalid?: string;
	/** Why the short name was not taken. */
	instead?: Clash;
	/** Why this one cannot be used either: no folder is left. */
	clash?: Clash;
};

/**
 * The name for the classes of `invoice/create`: `Create`, from the last word,
 * unless one of its names is taken, as after `user/create`. Then the folders
 * go in front, the nearest first: `InvoiceCreate`.
 */
export function freeName(project: Project, naming: Naming): Named {
	const { out, writes, declares, imports = [] } = naming;
	const clashOf = (name: string): Clash | undefined => {
		for (const one of declares(name)) {
			if (imports.includes(one)) return { name: one };
			const file = other(project.declared.get(one), writes);
			if (file) return { name: one, file };
		}
		return undefined;
	};
	const last = anyCaseToPascalCase(out.className);
	const folders = out.path
		.split("/")
		.filter(Boolean)
		.map((folder) => anyCaseToPascalCase(folder));
	// The feature's own folder, `create/create.controller.ts`, adds nothing.
	if (folders[folders.length - 1] === last) folders.pop();
	const instead = clashOf(last);
	let name = last;
	let clash = instead;
	while (clash && folders.length > 0) {
		name = `${folders.pop()}${name}`;
		clash = clashOf(name);
	}
	// `--`: no class can be named after nothing.
	const invalid = name
		? declares(name).find((one) => !isIdentifier(one))
		: "a class without a name";
	return { name, short: last, invalid, instead, clash };
}

/** The files of a command, and their names. Nothing is written yet. */
export type Plan = {
	files: Array<FileOutput>;
	names: Array<Named>;
	/** Where its route goes. With `refuse`, nothing is written. */
	place?: Place;
};

/**
 * Others refer to an event and a config by the name that was given: no folder
 * goes in front.
 */
export const keepsName = (schematic: string): boolean =>
	schematic === "event" || schematic === "config";

/** Other paths to try for one whose name is taken, the best first. */
function otherTargets(
	schematic: string,
	target: string,
	clash: Clash,
): Array<string> {
	const parts = target.split("/").filter(Boolean);
	const folders = parts.slice(0, -1);
	const last = anyCaseToKebabCase(parts[parts.length - 1]);
	const fronts = ["app", "admin", "api", "app2", "app3"];
	if (keepsName(schematic)) {
		return [...[...folders].reverse(), ...fronts].map((front) =>
			[...folders, `${anyCaseToKebabCase(front)}-${last}`].join("/"),
		);
	}
	const found: Array<string> = [];
	// `create-user` has the feature last: `user-create`.
	if (!clash.file) {
		const separator = parts.length > 1 ? "/" : "-";
		const [first, ...rest] = parts.length > 1 ? parts : last.split("-");
		found.push([...rest, first].join(separator));
	}
	// The other spelling of a feature joins the module the feature has.
	if (parts.length === 2) found.push(parts.join("-"));
	else if (parts.length === 1) found.push(last.replace("-", "/"));
	return [...found, ...fronts.map((front) => `${front}/${parts.join("/")}`)];
}

/** The deepest path the generators take. */
const MAX_DEPTH = 4;

/** Whether a planned path can be offered in place of one that was refused. */
const isFree = ({ files, names }: Plan): boolean =>
	!names.some((one) => one.clash || one.invalid) &&
	!files.some((one) => fs.existsSync(one.outputPath));

/**
 * Plan a command, and make room for its files. When a name is taken and no
 * folder is left to put in front, the command stops before anything is
 * written, and names a path that works. So it does when no class or file can
 * be made of the name.
 *
 * @param schematic - What is generated
 * @param target - The path that was given
 * @param rest - The rest of the command, for the message
 * @param planOf - Plans a path, and writes nothing
 * @param sourceRoot - The folder of the sources, for a path alias
 */
export async function planFiles<P extends Plan>(
	schematic: string,
	target: string,
	rest: Array<string | undefined>,
	planOf: (target: string) => Promise<P>,
	sourceRoot: string,
): Promise<P> {
	const commandFor = (path: string): string =>
		["expressots g", schematic, path, ...rest].filter(Boolean).join(" ");
	const refuseName = async (made?: string): Promise<never> => {
		let command: string | undefined;
		for (const path of otherNames(schematic, target)) {
			if (path.split("/").length > MAX_DEPTH) continue;
			if (!isFree(await planOf(path))) continue;
			command = commandFor(path);
			break;
		}
		throw nameError(schematic, target, made, command);
	};
	if (isUnsafe(target)) await refuseName();
	const plan = await planOf(target);
	const invalid = plan.names.find((one) => one.invalid)?.invalid;
	if (invalid) await refuseName(invalid);
	const clash = plan.names.find((one) => one.clash)?.clash;
	if (clash) {
		const why = clash.file
			? `${clash.name} is already in ${clash.file}`
			: `The file imports ${clash.name}, so it cannot declare it`;
		for (const path of otherTargets(schematic, target, clash)) {
			if (path === target || path.split("/").length > MAX_DEPTH) continue;
			if (!isFree(await planOf(path))) continue;
			printError(
				`${why}. Nothing was written. Take another name or folder: ${commandFor(path)}`,
				schematic,
			);
			process.exit(1);
		}
		printError(
			`${why}. Nothing was written. Take another name.`,
			schematic,
		);
		process.exit(1);
	}
	if (plan.place?.refuse) {
		printError(plan.place.refuse, schematic);
		process.exit(1);
	}
	for (const file of plan.files) await claimFile(file, sourceRoot);
	for (const { name, short, instead } of plan.names) {
		if (!instead) continue;
		const why = instead.file
			? `${short} is taken in this project`
			: `The file imports ${instead.name}`;
		printSuccess(`${why}: the name is ${name}`, schematic);
	}
	return plan;
}

/**
 * v5's route has every folder in it, so none is left to put in front. The
 * application does not start with two that answer one request (EXP1009): one
 * that is taken is refused, as a class name is.
 */
export function v5Answer(
	project: Project,
	method: string,
	path: string,
	writes: Array<string>,
): Named {
	const name = `${method} ${path}`;
	const file = other(project.answers.get(answerKey(method, path)), writes);
	return { name, short: name, clash: file ? { name, file } : undefined };
}

/**
 * v4's route: the short one, unless another controller answers the same
 * method there, or cannot be read. Then the folders go in front of the
 * resource's name: `/invoice/create`. The class name has no part in it.
 *
 * @param short - `create` for `invoice/create` without a layout, `invoice`
 * in the opinionated one
 * @param name - The resource's own name in a route
 * @param method - What the new controller answers
 * @param isService - Whether it is a service's: a delete takes an id
 */
export function freeRoute(
	project: Project,
	out: FileOutput,
	short: string,
	name: string,
	method: string,
	isService: boolean,
): string {
	readV4Routes(project);
	const verb = getHttpMethod(method);
	const end = isService && verb === "Delete" ? "/:id" : "";
	const owner = (route: string): string | undefined =>
		other(
			[
				...(project.answers.get(v4Key(verb, route + end)) ?? []),
				...(project.answers.get(v4Key("All", route + end)) ?? []),
				...(project.prefixes.get(v4Key("", route)) ?? []),
			],
			[out.outputPath],
		);
	const first = owner(short);
	if (!first) return short;
	const folders = out.path.split("/").filter(Boolean);
	const own = folders[folders.length - 1] ?? "";
	if (anyCaseToPascalCase(own) === out.className) folders.pop();
	const route = [...folders, name].join("/");
	const second = owner(route);
	if (second)
		printWarning(
			`${second} has the route /${route} too: change one of them`,
			"route",
		);
	else
		printSuccess(
			`${first} has the route /${short}: this one is /${route}`,
			"route",
		);
	return route;
}
