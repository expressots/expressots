/**
 * The controllers of a v5 project that its application does not serve. v5
 * keeps no list of the classes it loaded, and nobody imports a forgotten
 * file, so they are read from the source files and compared with what
 * `describe()` lists.
 */

import { readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { globSync } from "glob";
import type TS from "typescript";
import type { TypeScript } from "../upgrade/typescript";

/** The controllers an application serves, as the loader reports them. */
export interface ListedControllers {
	/** Of every module, a name once for each controller that has it. */
	names: Array<string>;
	/** Of every controller with a route: its name and the file it is in. */
	files: Array<{ name: string; file: string }>;
}

/** A controller written in a source file. */
export interface SourceController {
	name: string;
	/** Relative to the folder the command runs in. */
	file: string;
	line: number;
	/** The name is worked out when it runs; `name` is the best there is. */
	computed?: true;
}

/** What `check` reports without failing. */
export interface CheckWarning {
	/** As in the list of framework errors, where the warning has one. */
	code?: string;
	summary: string;
	/** Where it is written, as `src/users/user.module.ts:4`, if that is known. */
	file?: string;
	/** Always there in the CLI's own; the framework's may leave them out. */
	why?: string;
	fix?: string;
	/** Of EXP4002. */
	controllers?: Array<SourceController>;
}

/**
 * v5's names, from the root or `/next`. In a project with v4's core the root
 * has neither `controller` nor `defineController`: v4's is in adapter-express.
 */
const PACKAGE = /^@expressots\/core(\/next)?$/;
export const TEST_FILE =
	/(^|[\\/])(tests?|__tests__|__mocks__)[\\/]|[.-](spec|test)\.[cm]?tsx?$|\.d\.[cm]?ts$/;

/** What a file calls these names of the package, `controller` and `defineController` unless others are given. */
export function importedNames(
	ts: TypeScript,
	file: TS.SourceFile,
	wanted: ReadonlyArray<string> = ["controller", "defineController"],
): Map<string, string> {
	const names = new Map<string, string>();
	for (const statement of file.statements) {
		if (
			!ts.isImportDeclaration(statement) ||
			!ts.isStringLiteral(statement.moduleSpecifier) ||
			!PACKAGE.test(statement.moduleSpecifier.text)
		)
			continue;
		const bindings = statement.importClause?.namedBindings;
		if (!bindings) continue;
		for (const imported of ts.isNamespaceImport(bindings)
			? wanted.map((name) => [`${bindings.name.text}.${name}`, name])
			: bindings.elements.map((one) => [
					one.name.text,
					(one.propertyName ?? one.name).text,
				]))
			names.set(imported[0], imported[1]);
	}
	return names;
}

/** The controllers a file declares at its top level, v5's alone. */
export function controllersIn(
	ts: TypeScript,
	fileName: string,
	text: string,
): Array<SourceController> {
	const file = ts.createSourceFile(
		fileName,
		text,
		ts.ScriptTarget.Latest,
		true,
	);
	const names = importedNames(ts, file);
	const found: Array<SourceController> = [];
	const calls = (node: TS.Node, name: string): node is TS.CallExpression =>
		ts.isCallExpression(node) &&
		names.get(node.expression.getText(file)) === name;
	const add = (node: TS.Node, name: string, computed: boolean): void => {
		const { line } = file.getLineAndCharacterOfPosition(
			node.getStart(file),
		);
		found.push({
			name,
			file: fileName,
			line: line + 1,
			...(computed && { computed }),
		});
	};

	const visit = (node: TS.Node, variable?: string): void => {
		if (ts.isClassDeclaration(node)) {
			const isController = ts
				.getDecorators(node)
				?.some((one) => calls(one.expression, "controller"));
			// Nobody can list an abstract class: its subclasses are.
			const isAbstract = node.modifiers?.some(
				(one) => one.kind === ts.SyntaxKind.AbstractKeyword,
			);
			if (isController && !isAbstract)
				add(node.name ?? node, node.name?.text ?? "default", false);
			return;
		}
		// What a function makes is known only once something calls it.
		if (ts.isFunctionLike(node) || ts.isClassExpression(node)) return;
		if (calls(node, "defineController")) {
			const [prefix, spec] = node.arguments;
			const given =
				spec && ts.isObjectLiteralExpression(spec)
					? spec.properties.find(
							(one) => one.name?.getText(file) === "name",
						)
					: undefined;
			const hasSpread =
				!spec ||
				!ts.isObjectLiteralExpression(spec) ||
				spec.properties.some(ts.isSpreadAssignment);
			const name =
				given && ts.isPropertyAssignment(given)
					? given.initializer
					: given;
			if (name && ts.isStringLiteralLike(name))
				add(node, name.text, false);
			else if (
				!name &&
				!hasSpread &&
				prefix &&
				ts.isStringLiteralLike(prefix)
			)
				add(node, `defineController(${prefix.text})`, false);
			else add(node, variable ?? "defineController()", true);
			return;
		}
		const own =
			ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
				? node.name.text
				: variable;
		ts.forEachChild(node, (child) => visit(child, own));
	};
	ts.forEachChild(file, (node) => visit(node));
	return found;
}

/** Every v5 controller in the source files of a folder, tests left out. */
export function findControllers(
	folder: string,
	projectRoot: string,
	cwd: string,
): Array<SourceController> {
	const texts = globSync("**/*.{ts,tsx,mts,cts}", {
		cwd: folder,
		ignore: "**/node_modules/**",
	})
		.filter((file) => !TEST_FILE.test(file))
		.sort()
		.map((file) => join(folder, file))
		.map((file) => ({ file, text: readFileSync(file, "utf8") }))
		// Most files have none: only the others are parsed.
		.filter(
			({ text }) =>
				text.includes("@expressots/core") &&
				/\bcontroller\b|\bdefineController\b/.test(text),
		);
	if (texts.length === 0) return [];
	// Loaded here, so that no other command loads upgrade's code.
	const { loadTypeScript } =
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		require("../upgrade/typescript") as typeof import("../upgrade/typescript");
	const ts = loadTypeScript(projectRoot);
	return texts.flatMap(({ file, text }) =>
		controllersIn(ts, relative(cwd, file).replace(/\\/g, "/"), text),
	);
}

/** One spelling for a file, from `describe()` or from the disk. */
function fileKey(cwd: string, file: string): string {
	let path = file;
	try {
		// From an ES module's frame, a URL: a space in it is %20.
		path = decodeURIComponent(file);
	} catch {
		// A name with a bare % in it: as it is.
	}
	return (isAbsolute(path) ? path : resolve(cwd, path)).replace(/\\/g, "/");
}

/**
 * The controllers in the source files that the application does not list.
 * Two may share a name, so the file decides. Where that cannot tell them
 * apart, nothing is said: a wrong warning costs more than a missing one.
 */
export function unlistedControllers(
	inSource: Array<SourceController>,
	listed: ListedControllers,
	cwd: string,
): Array<SourceController> {
	const served = listed.files.map(({ name, file }) => ({
		name,
		file: fileKey(cwd, file),
	}));
	const isServed = (one: SourceController): boolean =>
		served.some(
			(entry) =>
				entry.file === fileKey(cwd, one.file) &&
				(one.computed || entry.name === one.name),
		);
	const count = (names: Array<string>, name: string): number =>
		names.filter((entry) => entry === name).length;
	const found = inSource.filter(isServed).map((one) => one.name);
	return inSource.filter(
		(one) =>
			!isServed(one) &&
			// More are listed than were found: one without routes, or whose
			// file is not known. It may be this one.
			(one.computed ||
				count(listed.names, one.name) <= count(found, one.name)),
	);
}

/** The warning for controllers in no module, if there are any. */
export function unlistedWarning(
	controllers: Array<SourceController>,
): CheckWarning | undefined {
	if (controllers.length === 0) return undefined;
	const names = controllers.map((one) => one.name).join(", ");
	const isOne = controllers.length === 1;
	return {
		code: "EXP4002",
		summary: `${names} ${isOne ? "is" : "are"} in no module of this application, so ${isOne ? "its" : "their"} routes answer 404.`,
		why: "A warning, not a failure: the project may hold another application that lists what this one does not.",
		fix: `Add ${isOne ? names : "each"} to a createModule([...]), and that module to createApp([...]).`,
		controllers: controllers.map(({ name, file, line }) => ({
			name,
			file,
			line,
		})),
	};
}
