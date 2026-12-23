/**
 * v4's guards and interceptors put on a class by a call and no decorator:
 * `RequireRoles("admin")(target)`, in a helper. A statement that names the
 * class, as `lock(MyController)`, is followed from the class. Where the class
 * comes another way, as in `all.forEach(lock)`, nobody sees whose it is.
 */

import type TS from "typescript";
import type { Class } from "./classes";
import type { Project } from "./project";

const GUARDS = /^(Require\w+|UseGuards|UseInterceptors)$/;

/** Where one is applied, and no class of the container is named. */
export function unnamedTargets(
	p: Project,
	/** The classes v4's container makes. */
	made: ReadonlyArray<Class>,
	/** The application and its auth provider have rules of their own. */
	apart: ReadonlyArray<Class | undefined>,
): Array<TS.Identifier> {
	const { ts } = p;
	const found = new Set<TS.Identifier>();
	const seen = new Set<TS.Node>();
	let uses: Map<TS.Node, Array<TS.Identifier>> | undefined;

	/** Every place in the project that uses a name, by what declares it. */
	const usesOf = (declared: TS.Node): ReadonlyArray<TS.Identifier> => {
		if (!uses) {
			uses = new Map();
			for (const name of names()) {
				const from = p.declarationOf(name);
				if (!from) continue;
				if (!uses.has(from)) uses.set(from, []);
				uses.get(from)!.push(name);
			}
		}
		return uses.get(declared) ?? [];
	};
	const names = (): Array<TS.Identifier> => {
		const all: Array<TS.Identifier> = [];
		for (const file of p.files)
			if (p.isSource(file))
				p.walk(file, (node) => {
					if (ts.isImportDeclaration(node)) return false;
					if (
						ts.isTypeNode(node) &&
						!ts.isExpressionWithTypeArguments(node)
					)
						return false;
					if (ts.isIdentifier(node)) all.push(node);
					return true;
				});
		return all;
	};
	const namesMade = (statement: TS.Node): boolean => {
		let isNamed = false;
		p.walk(statement, (node) => {
			const named = ts.isIdentifier(node) && p.classOf(node);
			if (named && made.includes(named)) isNamed = true;
			return !isNamed;
		});
		return isNamed;
	};

	const trace = (name: TS.Identifier): void => {
		if (seen.has(name)) return;
		seen.add(name);
		let statement: TS.Node = name;
		let isLater = false;
		let isGiven = false;
		while (!ts.isSourceFile(statement.parent)) {
			const { parent } = statement;
			if (ts.isDecorator(statement) || ts.isExportSpecifier(statement))
				return;
			if (ts.isFunctionLike(statement)) isLater = true;
			if (
				(ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
				parent.expression !== statement
			)
				isGiven = true;
			statement = parent;
		}
		const from = statement;
		const follow = (declared: TS.Node): number => {
			const others = usesOf(declared).filter(
				(one) =>
					one.getSourceFile() !== from.getSourceFile() ||
					one.pos < from.pos ||
					one.end > from.end,
			);
			others.forEach(trace);
			return others.length;
		};
		if (ts.isClassDeclaration(from)) {
			if (apart.includes(from)) return;
			if (isLater && !made.includes(from)) follow(from);
			else found.add(name);
			return;
		}
		if (namesMade(from)) return;
		if (ts.isFunctionDeclaration(from) || ts.isExportAssignment(from))
			follow(from);
		else if (ts.isVariableStatement(from)) {
			let count = 0;
			p.walk(from, (node) => {
				if (ts.isVariableDeclaration(node) || ts.isBindingElement(node))
					count += follow(node);
				return !ts.isFunctionLike(node);
			});
			// `const done = all.map(lock)`: it runs, whoever reads it.
			if (count === 0 && isGiven && !isLater) found.add(name);
		} else found.add(name);
	};

	for (const name of names()) {
		const { parent } = name;
		// `core.RequireRoles`
		const isMember =
			ts.isPropertyAccessExpression(parent) && parent.name === name;
		const origin = p.origin(isMember ? parent : name);
		if (origin?.api === "v4" && GUARDS.test(origin.name)) trace(name);
	}
	return [...found];
}
