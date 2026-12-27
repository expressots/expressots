/**
 * Classes with a custom scope, read from the source files. 5.0 refuses to
 * start with one (EXP4013): it has one instance for the whole application,
 * and its name suggests one for each tenant or user.
 */

import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { globSync } from "glob";
import type TS from "typescript";
import type { TypeScript } from "../upgrade/typescript";
import { type CheckWarning, TEST_FILE } from "./unlisted";

/** A class registered with a scope of the project's own. */
export interface CustomScope {
	name: string;
	scope: string;
	/** Relative to the folder it was looked for in. */
	file: string;
	line: number;
	/** The last line of what registers it. */
	end: number;
}

/** What the framework's own error says to do. */
export const SCOPE_FIX =
	"with @provideSingleton(), and pass the tenant's or user's id in each call. Keep no user's or customer's data in a field.";
export const SCOPE_WHY =
	"a custom scope has one instance for its name, not one for each value such as each tenant.";
const BUILT_IN = new Set(["Singleton", "Transient", "Request"]);
const MAY_HAVE =
	/\b(provideInScope|Provider|ProviderManager|scope|inScope|CreateModule)\b/;
const mayHave = (text: string): boolean =>
	text.includes("@expressots/") && MAY_HAVE.test(text);
/** `new ProviderManager()`, one from the container, or the application's own. */
const MANAGER =
	/^new ProviderManager\([^()]*\)$|\.get\(\s*ProviderManager\s*\)$|^[\w$.]+\.Provider$/;

/** The controllers of all these files. */
export function controllersIn(texts: ReadonlyArray<string>): Set<string> {
	return new Set(
		texts.flatMap((text) =>
			[
				...text.matchAll(
					/@controller\((?:(?!\bclass\s)[\s\S])*\bclass\s+(\w+)/g,
				),
			].map(([, name]) => name),
		),
	);
}

/** The files an entry point loads. Nothing where the entry point is not there. */
export function loadedFrom(
	ts: TypeScript,
	entry: string,
	options: TS.CompilerOptions,
): Set<string> | undefined {
	if (!ts.sys.fileExists(entry)) return undefined;
	const found = new Set([ts.sys.resolvePath(entry)]);
	for (const file of found)
		for (const { fileName } of ts.preProcessFile(
			ts.sys.readFile(file) ?? "",
			true,
			true,
		).importedFiles) {
			const { resolvedModule } = ts.resolveModuleName(
				fileName,
				file,
				options,
				ts.sys,
			);
			if (
				resolvedModule &&
				!resolvedModule.isExternalLibraryImport &&
				!resolvedModule.resolvedFileName.endsWith(".d.ts")
			)
				found.add(ts.sys.resolvePath(resolvedModule.resolvedFileName));
		}
	return found;
}

/** The custom scopes a file writes out. One it works out when it runs is not seen. */
export function customScopesIn(
	ts: TypeScript,
	fileName: string,
	text: string,
	/** Made anew for each request, whatever scope they are given. */
	controllers: ReadonlySet<string> = new Set(),
): Array<CustomScope> {
	if (!mayHave(text)) return [];
	const file = ts.createSourceFile(
		fileName,
		text,
		ts.ScriptTarget.Latest,
		true,
	);
	const names = new Map<string, string>();
	const constants = new Map<string, string>();
	const managers = new Set<string>();
	const found = new Map<string, CustomScope>();
	const textOf = (node?: TS.Node): string | undefined =>
		node && ts.isStringLiteralLike(node)
			? node.text
			: node && ts.isIdentifier(node)
				? constants.get(node.text)
				: undefined;
	const add = (name: string, scope: string | undefined, node: TS.Node) => {
		if (scope === undefined || BUILT_IN.has(scope)) return;
		if (controllers.has(name)) return;
		const lineOf = (at: number): number =>
			file.getLineAndCharacterOfPosition(at).line + 1;
		// A class once, however many ways give it the scope.
		if (!found.has(name))
			found.set(name, {
				name,
				scope,
				file: fileName,
				line: lineOf(node.getStart(file)),
				end: lineOf(node.end),
			});
	};
	const nameOf = (node: TS.Expression): string =>
		ts.isStringLiteralLike(node) ? node.text : node.getText(file);
	/** What `bind(X).to(Y)` registers; nothing where the chain begins otherwise. */
	const boundIn = (chain: TS.Expression): string | undefined => {
		let to: string | undefined;
		for (let node = chain; ts.isCallExpression(node);) {
			const { expression, arguments: args } = node;
			const isMember = ts.isPropertyAccessExpression(expression);
			const name = isMember ? expression.name.text : nameOf(expression);
			if (name === "bind" || name === "rebind")
				return to ?? (args[0] && nameOf(args[0]));
			if (name === "to" && args[0]) to = nameOf(args[0]);
			if (!isMember) return undefined;
			node = expression.expression;
		}
		return undefined;
	};
	const isManager = (node: TS.Expression): boolean =>
		MANAGER.test(node.getText(file)) ||
		managers.has(node.getText(file).replace(/^this\./, ""));
	const called = (node: TS.CallExpression): string | undefined =>
		ts.isIdentifier(node.expression)
			? names.get(node.expression.text)
			: undefined;
	const visit = (node: TS.Node): void => {
		if (
			(ts.isVariableDeclaration(node) ||
				ts.isPropertyDeclaration(node) ||
				ts.isParameter(node)) &&
			(node.type?.getText(file) === "ProviderManager" ||
				(node.initializer &&
					MANAGER.test(node.initializer.getText(file))))
		)
			managers.add(node.name.getText(file));
		if (
			ts.isImportDeclaration(node) &&
			ts.isStringLiteral(node.moduleSpecifier) &&
			node.moduleSpecifier.text.startsWith("@expressots/")
		) {
			const bindings = node.importClause?.namedBindings;
			if (bindings && ts.isNamedImports(bindings))
				for (const one of bindings.elements)
					names.set(
						one.name.text,
						(one.propertyName ?? one.name).text,
					);
		} else if (
			ts.isVariableDeclaration(node) &&
			ts.isIdentifier(node.name) &&
			node.initializer &&
			ts.isStringLiteralLike(node.initializer) &&
			node.parent.flags & ts.NodeFlags.Const
		)
			constants.set(node.name.text, node.initializer.text);
		else if (ts.isClassDeclaration(node))
			for (const { expression } of ts.getDecorators(node) ?? []) {
				if (!ts.isCallExpression(expression)) continue;
				const name = node.name?.text ?? "default";
				const [first, second] = expression.arguments;
				const which = called(expression);
				if (which === "provideInScope")
					add(name, textOf(second), expression);
				else if (which === "scope")
					add(name, textOf(first), expression);
				else if (
					which === "Provider" &&
					first &&
					ts.isObjectLiteralExpression(first)
				)
					for (const one of first.properties)
						if (
							ts.isPropertyAssignment(one) &&
							one.name.getText(file) === "scope"
						)
							add(name, textOf(one.initializer), expression);
			}
		else if (ts.isCallExpression(node)) {
			const { expression, arguments: args } = node;
			if (called(node) === "CreateModule") {
				if (args[0] && ts.isArrayLiteralExpression(args[0]))
					for (const one of args[0].elements)
						if (ts.isIdentifier(one))
							add(one.text, textOf(args[1]), node);
			} else if (ts.isPropertyAccessExpression(expression)) {
				const { name, expression: target } = expression;
				if (name.text === "inScope") {
					const bound = boundIn(target);
					if (bound) add(bound, textOf(args[0]), node);
				} else if (
					name.text === "register" &&
					args.length > 1 &&
					isManager(target)
				)
					add(
						nameOf(args[args.length - 2]),
						textOf(args[args.length - 1]),
						node,
					);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return [...found.values()];
}

/** Those of every file the entry point loads, or of the folder without one. */
export function findCustomScopes(
	projectRoot: string,
	sourceRoot: string,
	entryPoint: string,
): Array<CustomScope> {
	const folder = join(projectRoot, sourceRoot);
	const texts = globSync("**/*.{ts,tsx,mts,cts}", {
		cwd: folder,
		ignore: ["**/node_modules/**"],
		absolute: true,
	})
		.sort()
		.filter((file) => !TEST_FILE.test(relative(folder, file)))
		.map((file) => ({ file, text: readFileSync(file, "utf8") }));
	if (!texts.some(({ text }) => mayHave(text))) return [];
	/* eslint-disable @typescript-eslint/no-require-imports */
	const { loadTypeScript } =
		require("../upgrade/typescript") as typeof import("../upgrade/typescript");
	const { readTsconfig } =
		require("../upgrade/project") as typeof import("../upgrade/project");
	/* eslint-enable @typescript-eslint/no-require-imports */
	const ts = loadTypeScript(projectRoot);
	const controllers = controllersIn(texts.map(({ text }) => text));
	const found = texts.flatMap(({ file, text }) =>
		customScopesIn(
			ts,
			relative(projectRoot, file).replace(/\\/g, "/"),
			text,
			controllers,
		),
	);
	if (found.length === 0) return found;
	// v4 does not know a class whose file nothing imports.
	const loaded = loadedFrom(
		ts,
		join(folder, `${entryPoint}.ts`),
		readTsconfig(ts, projectRoot).options,
	);
	return found.filter(
		({ file }) =>
			!loaded || loaded.has(ts.sys.resolvePath(join(projectRoot, file))),
	);
}

/** One warning that names every class. 5.0 refuses to start with them. */
export function customScopeWarning(
	root: string,
	sourceRoot: string,
	entryPoint: string,
): CheckWarning | undefined {
	let scopes: Array<CustomScope>;
	try {
		scopes = findCustomScopes(root, sourceRoot, entryPoint);
	} catch {
		// Without the project's TypeScript: 5.0 still says it at the start.
		return undefined;
	}
	if (scopes.length === 0) return undefined;
	const isOne = scopes.length === 1;
	return {
		code: "EXP4013",
		summary: `ExpressoTS 5 refuses to start with ${isOne ? "this class: it has" : "these classes: they have"} a custom scope, so one instance is shared by all requests and all users.`,
		why: SCOPE_WHY,
		fix: `register ${isOne ? "it" : "each"} ${SCOPE_FIX}`,
		controllers: scopes.map(({ name, scope, file, line }) => ({
			name: `${name} (scope ${JSON.stringify(scope)})`,
			file,
			line,
		})),
	};
}
