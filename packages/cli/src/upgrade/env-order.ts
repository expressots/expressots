/**
 * What reads `process.env` while its file is loaded. In v4 `main.ts` loads the
 * application's files and then calls `loadEnvSync()`, so such a read sees the
 * shell's variables alone. v5 builds the application on import, so `.env` is
 * read first, and a constant may get another value than it had.
 */

import type TS from "typescript";
import type { Project } from "./project";

/** Every line of the files that reads `process.env`, itself or by a call, before anything else runs. */
export function readsOnLoad(
	p: Project,
	files: Iterable<TS.SourceFile>,
	/** What `main.ts` runs from here on finds `.env` loaded in both. */
	until: TS.Node,
): Array<TS.Node> {
	const { ts } = p;
	const found = new Map<string, TS.Node>();

	/** `process`, `globalThis.process`, `import node from "node:process"`, and a const of one. */
	const isProcess = (one: TS.Expression, deep = 0): boolean => {
		const node = p.unwrap(one);
		if (/^((globalThis|global)\.)?process$/.test(node.getText()))
			return true;
		// `ns.default` of `import * as ns`
		if (ts.isPropertyAccessExpression(node))
			return node.name.text === "default" && isProcess(node.expression);
		if (ts.isCallExpression(node))
			return /^require\(["'](node:)?process["']\)$/.test(node.getText());
		if (!ts.isIdentifier(node) || deep > 9) return false;
		const from = p.checker.getSymbolAtLocation(node)?.declarations?.[0];
		if (!from) return false;
		if (ts.isVariableDeclaration(from))
			return !!from.initializer && isProcess(from.initializer, deep + 1);
		return (
			(ts.isImportClause(from) ||
				ts.isNamespaceImport(from) ||
				(ts.isImportSpecifier(from) &&
					(from.propertyName ?? from.name).text === "default") ||
				ts.isImportEqualsDeclaration(from)) &&
			isOfProcess(from)
		);
	};
	/** Whether an import is of Node's own module. */
	const isOfProcess = (from: TS.Node): boolean => {
		let at = from;
		while (!ts.isImportDeclaration(at) && !ts.isImportEqualsDeclaration(at))
			at = at.parent;
		const module = ts.isImportDeclaration(at)
			? at.moduleSpecifier
			: ts.isExternalModuleReference(at.moduleReference)
				? at.moduleReference.expression
				: undefined;
		return /^["'](node:)?process["']$/.test(module?.getText() ?? "");
	};
	const isEnv = (node: TS.Node): boolean => {
		if (ts.isPropertyAccessExpression(node))
			return node.name.text === "env" && isProcess(node.expression);
		if (ts.isElementAccessExpression(node))
			return (
				isProcess(node.expression) &&
				(!ts.isStringLiteralLike(node.argumentExpression) ||
					node.argumentExpression.text === "env")
			);
		// const { env } = process
		if (ts.isBindingElement(node)) {
			const { parent } = node.parent;
			return (
				(node.propertyName ?? node.name).getText() === "env" &&
				ts.isVariableDeclaration(parent) &&
				!!parent.initializer &&
				isProcess(parent.initializer)
			);
		}
		// import { env } from "node:process"
		if (!ts.isIdentifier(node) || ts.isImportSpecifier(node.parent))
			return false;
		const from = p.checker.getSymbolAtLocation(node)?.declarations?.[0];
		return (
			from !== undefined &&
			ts.isImportSpecifier(from) &&
			(from.propertyName ?? from.name).text === "env" &&
			isOfProcess(from)
		);
	};
	/** `process.env.X = "1"` sets it. */
	const isSet = (node: TS.Node): boolean => {
		const { parent } = node;
		const target =
			(ts.isPropertyAccessExpression(parent) ||
				ts.isElementAccessExpression(parent)) &&
			parent.expression === node
				? parent
				: node;
		return (
			ts.isBinaryExpression(target.parent) &&
			target.parent.left === target &&
			target.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
		);
	};

	/** Whether code that runs now reads it. `say` is told where. */
	const run = (
		code: TS.Node,
		seen: Set<TS.Node>,
		say?: (node: TS.Node) => void,
	): boolean => {
		let reads = false;
		const hit = (node: TS.Node): void => {
			reads = true;
			say?.(node);
		};
		const visit = (node: TS.Node): void => {
			if (node === until) return;
			if (ts.isTypeNode(node) || ts.isImportDeclaration(node)) return;
			if (isEnv(node)) {
				if (!isSet(node)) hit(node);
				return;
			}
			if (ts.isFunctionLike(node)) {
				// Its decorators run now, and its body later.
				if (ts.canHaveDecorators(node))
					ts.getDecorators(node)?.forEach(visit);
				return;
			}
			if (
				ts.isPropertyDeclaration(node) &&
				!node.modifiers?.some(
					({ kind }) => kind === ts.SyntaxKind.StaticKeyword,
				)
			) {
				ts.getDecorators(node)?.forEach(visit);
				return;
			}
			if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
				const called = p.unwrap(node.expression);
				const declared =
					ts.isArrowFunction(called) ||
					ts.isFunctionExpression(called)
						? called
						: madeBy(called);
				if (declared && !seen.has(declared)) {
					seen.add(declared);
					if (runs(declared, seen)) hit(node);
				}
			}
			ts.forEachChild(node, visit);
		};
		visit(code);
		return reads;
	};
	/** The function or class of the project a name stands for. */
	const madeBy = (called: TS.Expression): TS.Node | undefined => {
		const declared = p.declarationOf(called);
		if (!declared || !p.files.includes(declared.getSourceFile()))
			return undefined;
		return p.madeBy(declared);
	};
	/** Whether calling a function, or making a class, reads it. */
	const runs = (made: TS.Node, seen: Set<TS.Node>): boolean => {
		if (ts.isClassLike(made))
			return made.members.some((member) =>
				ts.isConstructorDeclaration(member)
					? member.body !== undefined && run(member.body, seen)
					: ts.isPropertyDeclaration(member) &&
						member.initializer !== undefined &&
						run(member.initializer, seen),
			);
		const { body } = made as TS.FunctionLikeDeclaration;
		return ts.isFunctionLike(made) && body !== undefined && run(body, seen);
	};

	for (const file of files)
		for (const statement of file.statements) {
			if (statement === until) break;
			run(statement, new Set(), (node) => {
				const { line } = p.place(node);
				const key = `${file.fileName}:${line}`;
				if (!found.has(key)) found.set(key, node);
			});
		}
	return [...found.values()];
}

/** Whether code, or what it names in the project, uses what one of these reads gives. */
export function reaches(
	p: Project,
	from: ReadonlyArray<TS.Node>,
	read: TS.Node,
): boolean {
	const { ts } = p;
	const seen = new Set<TS.Node>();
	let reached = false;
	const visit = (node: TS.Node): boolean => {
		if (reached || ts.isTypeNode(node)) return false;
		if (node === read) reached = true;
		else if (ts.isIdentifier(node)) follow(p.declarationOf(node));
		return !reached;
	};
	const follow = (declared: TS.Node | undefined): void => {
		if (
			!declared ||
			seen.has(declared) ||
			ts.isSourceFile(declared) ||
			!p.files.includes(declared.getSourceFile())
		)
			return;
		seen.add(declared);
		// `const { STRICT } = process.env`
		let whole = declared;
		while (
			ts.isBindingElement(whole) ||
			ts.isObjectBindingPattern(whole) ||
			ts.isArrayBindingPattern(whole)
		)
			whole = whole.parent;
		if (visit(whole)) p.walk(whole, visit);
	};
	for (const node of from) follow(node);
	return reached;
}
