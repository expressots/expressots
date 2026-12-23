/**
 * The name of a generated class: the short one, `Create` for `user/create`,
 * unless the project has it already or the file imports it. Shared by v4's
 * and v5's generators. A command that finds no free name writes nothing.
 */

import fs from "node:fs";
import * as nodePath from "node:path";
import { globSync } from "glob";
import { printError, printSuccess, printWarning } from "../../utils/cli-ui";
import { claimFile, type FileOutput } from "./command-utils";
import { anyCaseToKebabCase, anyCaseToPascalCase } from "./string-utils";

/**
 * A line that is only a comment: the examples in generated files name
 * classes that do not exist.
 */
const COMMENT_LINE = /^[ \t]*(?:\/\/|\*(?!\/)|\/\*(?!.*\*\/)).*$/gm;

/** What the project's files say, tests left out: each name, and its files. */
export type Project = {
	/** Classes, types and constants. */
	declared: Map<string, Array<string>>;
	/** The classes other files can import. */
	exported: Map<string, Array<string>>;
	/** The routes of `@controller()`, without slashes at the ends. */
	routes: Map<string, Array<string>>;
	/** What v5's routes answer, as in `GET /user/:`. */
	answers: Map<string, Array<string>>;
};

const routeKey = (route: string): string =>
	route.replace(/^\/+|\/+$/g, "").toLowerCase();

/** As v5 compares two routes: a parameter's name does not matter. */
const answerKey = (method: string, path: string): string =>
	`${method} /${path
		.split("/")
		.filter(Boolean)
		.map((part) => (part.startsWith(":") ? ":" : part))
		.join("/")}`;

/** Read the project's sources, once for a command. */
export function readProject(sourceRoot: string): Project {
	const project: Project = {
		declared: new Map(),
		exported: new Map(),
		routes: new Map(),
		answers: new Map(),
	};
	const add = (
		to: Map<string, Array<string>>,
		key: string,
		file: string,
	): void => {
		const files = to.get(key);
		if (!files) to.set(key, [file]);
		else if (!files.includes(file)) files.push(file);
	};
	for (const file of globSync(`${sourceRoot}/**/*.ts`, {
		ignore: ["**/node_modules/**", "**/*.{spec,test,d}.ts"],
		posix: true,
	}).sort()) {
		const source = fs.readFileSync(file, "utf8").replace(COMMENT_LINE, "");
		for (const [, name] of source.matchAll(
			/\b(?:class|const|interface|type)\s+([\w$]+)/g,
		))
			add(project.declared, name, file);
		for (const [, name] of source.matchAll(
			/\bexport\s+(?:abstract\s+)?class\s+([\w$]+)/g,
		))
			add(project.exported, name, file);
		for (const [, route] of source.matchAll(
			/@controller\(\s*["'`]([^"'`]*)["'`]/g,
		))
			add(project.routes, routeKey(route), file);
		let prefix = "";
		for (const [, what, path = ""] of source.matchAll(
			/@(controller|GET|POST|PUT|PATCH|DELETE)\((?:\s*["'`]([^"'`]*)["'`])?/g,
		)) {
			if (what === "controller") prefix = path;
			else
				add(
					project.answers,
					answerKey(what, `${prefix}/${path}`),
					file,
				);
		}
	}
	return project;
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
	return { name, short: last, instead, clash };
}

/** The files of a command, and their names. Nothing is written yet. */
export type Plan = { files: Array<FileOutput>; names: Array<Named> };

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
	const fronts = ["app", "api", "admin", "app2", "app3"];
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

/**
 * Plan a command, and make room for its files. When a name is taken and no
 * folder is left to put in front, the command stops before anything is
 * written, and names a path that works.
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
	const plan = await planOf(target);
	const clash = plan.names.find((one) => one.clash)?.clash;
	if (clash) {
		const why = clash.file
			? `${clash.name} is already in ${clash.file}`
			: `The file imports ${clash.name}, so it cannot declare it`;
		for (const path of otherTargets(schematic, target, clash)) {
			// The deepest path the generators take.
			if (path === target || path.split("/").length > 4) continue;
			const { files, names } = await planOf(path);
			if (names.some((one) => one.clash)) continue;
			if (files.some((one) => fs.existsSync(one.outputPath))) continue;
			const command = ["expressots g", schematic, path, ...rest]
				.filter(Boolean)
				.join(" ");
			printError(
				`${why}. Nothing was written. Take another name or folder: ${command}`,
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
 * v4's route: the short one, unless another controller has it. Then the
 * folders go in front of the resource's name: `/invoice/create`. The class
 * name has no part in it.
 *
 * @param short - `create` for `invoice/create` without a layout, `invoice`
 * in the opinionated one
 * @param name - The resource's own name in a route
 */
export function freeRoute(
	project: Project,
	out: FileOutput,
	short: string,
	name: string,
): string {
	const owner = (route: string): string | undefined =>
		other(project.routes.get(routeKey(route)), [out.outputPath]);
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
