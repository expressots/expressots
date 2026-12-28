/**
 * What the v4 controllers of a file answer, read from its source with the
 * project's own TypeScript.
 */

import type TS from "typescript";
import type { TypeScript } from "../../upgrade/typescript";

/** A v4 controller, as far as its source tells. */
export type V4Controller = {
	prefix: string;
	/**
	 * Its routes, the prefix in front of each path. Without them it cannot be
	 * read, and may answer anything under its prefix.
	 */
	routes?: Array<{ method: string; path: string }>;
};

/** `@Get` and the others, by the word v5 shares with them (`@GET`). */
const METHODS = new Map(
	["Get", "Post", "Put", "Patch", "Delete", "Head", "All"].map((one) => [
		one.toLowerCase(),
		one,
	]),
);

/** The project's TypeScript or the CLI's, or none that can read decorators. */
export function typeScriptOf(root: string): TypeScript | undefined {
	// Loaded here, so that no other command loads upgrade's code.
	const { loadTypeScript } =
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		require("../../upgrade/typescript") as typeof import("../../upgrade/typescript");
	try {
		return loadTypeScript(root);
	} catch {
		return undefined;
	}
}

export function v4Controllers(
	ts: TypeScript,
	text: string,
): Array<V4Controller> {
	const file = ts.createSourceFile(
		"source.ts",
		text,
		ts.ScriptTarget.Latest,
		true,
	);
	// What the file calls the framework's decorators, and its namespaces.
	const names = new Map<string, string>();
	const namespaces = new Set<string>();
	for (const statement of file.statements) {
		if (
			!ts.isImportDeclaration(statement) ||
			!ts.isStringLiteral(statement.moduleSpecifier) ||
			!statement.moduleSpecifier.text.startsWith("@expressots/")
		)
			continue;
		const bindings = statement.importClause?.namedBindings;
		if (!bindings) continue;
		if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
		else
			for (const one of bindings.elements)
				names.set(one.name.text, (one.propertyName ?? one.name).text);
	}
	const decoratorsOf = (node: TS.Node) =>
		(ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []).map(
			({ expression }) => {
				const call = ts.isCallExpression(expression)
					? expression
					: undefined;
				const callee = call?.expression ?? expression;
				const name =
					ts.isPropertyAccessExpression(callee) &&
					namespaces.has(callee.expression.getText(file))
						? callee.name.text
						: names.get(callee.getText(file));
				return { callee, name, path: call?.arguments[0] };
			},
		);
	/** A path as it is written, or none when it is worked out. */
	const pathOf = (path: TS.Expression | undefined): string | undefined => {
		if (!path) return "";
		return ts.isStringLiteralLike(path) ? path.text : undefined;
	};

	const routesOf = (
		node: TS.ClassLikeDeclaration,
		prefix: string,
	): V4Controller["routes"] => {
		const base = node.heritageClauses
			?.find((one) => one.token === ts.SyntaxKind.ExtendsKeyword)
			?.types[0].expression.getText(file);
		// Another base class may have routes. v3's has none.
		if (base && base !== "BaseController") return undefined;
		if (decoratorsOf(node).some((one) => one.name === "Version"))
			return undefined;
		const routes: Array<{ method: string; path: string }> = [];
		for (const member of node.members) {
			const decorators = decoratorsOf(member);
			const own = decorators.filter((one) =>
				METHODS.has(one.name?.toLowerCase() ?? ""),
			);
			for (const { name, path } of own) {
				// The pattern of `:id(\\d+)` does not matter to the match.
				const given = pathOf(path)?.replace(/(:\w+)\([^()]*\)/g, "$1");
				// `*` and `{/:id}` match more than one path.
				if (given === undefined || /[*{}()?+]/.test(given))
					return undefined;
				routes.push({
					method: METHODS.get(name!.toLowerCase())!,
					path: `${prefix}/${given}`,
				});
			}
			const unknown = decorators.some(
				({ name }) =>
					name === "Version" ||
					name === "Method" ||
					(own.length === 0 && !name),
			);
			if (unknown && ts.isMethodDeclaration(member)) return undefined;
		}
		// One without a route is waiting for them.
		return routes.length > 0 ? routes : undefined;
	};

	const found: Array<V4Controller> = [];
	const visit = (node: TS.Node): void => {
		if (ts.isClassLike(node)) {
			const own = decoratorsOf(node).find(
				({ name, callee }) =>
					(name ?? callee.getText(file)) === "controller",
			);
			const prefix = own && pathOf(own.path);
			if (prefix !== undefined)
				found.push({ prefix, routes: routesOf(node, prefix) });
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return found;
}
