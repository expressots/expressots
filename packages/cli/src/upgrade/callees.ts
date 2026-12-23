/**
 * What a call in the project runs: through names, imports, classes, base
 * classes, and the classes that implement an interface.
 */

import type TS from "typescript";
import type { Project } from "./project";

export interface Callees {
	/** The functions, and the classes that `new` makes. */
	made: Array<TS.Node>;
	/** Some of it is the project's, and is not found: a value in a list, an interface nothing implements. */
	isUnread?: boolean;
	/** The parameter that is called: whoever calls the function gives it. */
	given?: TS.ParameterDeclaration;
}

/** Where the project declares a name, and not a package or its types. */
export function ownOf(
	p: Project,
	name: TS.Expression,
): TS.Declaration | undefined {
	return own(p, p.declarationOf(name));
}

function own(
	p: Project,
	declared: TS.Declaration | undefined,
): TS.Declaration | undefined {
	const file = declared?.getSourceFile();
	return file && p.files.includes(file) && !file.isDeclarationFile
		? declared
		: undefined;
}

/** What a chain begins with: `app` of `app.tools("a").one`. Nothing where it picks from a list. */
function rootOf(p: Project, node: TS.Expression): TS.Expression | undefined {
	const { ts } = p;
	node = p.unwrap(node);
	while (!ts.isIdentifier(node)) {
		if (isRelativeRequire(p, node)) return undefined;
		if (
			ts.isPropertyAccessExpression(node) ||
			ts.isCallExpression(node) ||
			ts.isNewExpression(node)
		)
			node = p.unwrap(node.expression);
		else return undefined;
	}
	return node;
}

/** `require("./gate")` is the project's, `require("cors")` is not. */
function isRelativeRequire(p: Project, node: TS.Expression): boolean {
	const { ts } = p;
	return (
		ts.isCallExpression(node) &&
		node.expression.getText() === "require" &&
		!(
			node.arguments.length === 1 &&
			ts.isStringLiteralLike(node.arguments[0]) &&
			!/^[./]/.test(node.arguments[0].text)
		)
	);
}

/** The package a value comes from, or what made it: `doorman` of `const gate = doorman({ … })`. */
export function packageOf(p: Project, node: TS.Expression): string | undefined {
	const { ts } = p;
	const seen = new Set<TS.Node>();
	const named = (from: TS.Node | undefined): string | undefined =>
		from && ts.isStringLiteralLike(from) && !/^[./]/.test(from.text)
			? /^(@[^/]+\/)?[^/]+/.exec(from.text)?.[0]
			: undefined;
	for (;;) {
		node = p.unwrap(node);
		while (!ts.isIdentifier(node)) {
			if (
				ts.isCallExpression(node) &&
				node.expression.getText() === "require"
			)
				return named(node.arguments[0]);
			if (
				!ts.isPropertyAccessExpression(node) &&
				!ts.isCallExpression(node) &&
				!ts.isNewExpression(node)
			)
				return undefined;
			node = p.unwrap(node.expression);
		}
		if (seen.has(node)) return undefined;
		seen.add(node);
		// The import itself, whatever types the package has.
		let at: TS.Node | undefined =
			p.checker.getSymbolAtLocation(node)?.declarations?.[0];
		while (
			at &&
			!ts.isImportDeclaration(at) &&
			!ts.isImportEqualsDeclaration(at) &&
			!ts.isVariableDeclaration(at) &&
			!ts.isSourceFile(at)
		)
			at = at.parent;
		if (!at || ts.isSourceFile(at)) return undefined;
		if (ts.isImportDeclaration(at)) {
			const found = named(at.moduleSpecifier);
			if (found) return found;
			// A const of another file.
			const own = ownOf(p, node);
			if (!own || !ts.isVariableDeclaration(own) || !own.initializer)
				return undefined;
			node = own.initializer;
		} else if (ts.isImportEqualsDeclaration(at))
			return ts.isExternalModuleReference(at.moduleReference)
				? named(at.moduleReference.expression)
				: undefined;
		else if (at.initializer) node = at.initializer;
		else return undefined;
	}
}

/** Whether a value comes from a package, or from JavaScript itself, by its name. */
export function isFromPackage(p: Project, node: TS.Expression): boolean {
	const { ts } = p;
	const seen = new Set<TS.Node>();
	for (;;) {
		const root = rootOf(p, node);
		if (!root || seen.has(root)) return false;
		seen.add(root);
		const declared = p.declarationOf(root);
		// A package without types has an import and nothing else.
		if (!declared) return root.getText() !== "undefined";
		if (!own(p, declared)) return true;
		if (ts.isImportClause(declared) || ts.isImportSpecifier(declared))
			return true;
		if (!ts.isVariableDeclaration(declared)) return false;
		if (!declared.initializer) return isAmbient(p, declared);
		node = declared.initializer;
	}
}

function isAmbient(p: Project, node: TS.Declaration): boolean {
	return (
		(p.ts.getCombinedModifierFlags(node) & p.ts.ModifierFlags.Ambient) !== 0
	);
}

const none = (): Callees => ({ made: [] });
const unread = (): Callees => ({ made: [], isUnread: true });
const both = (all: ReadonlyArray<Callees>): Callees => ({
	made: all.flatMap(({ made }) => made),
	isUnread: all.some(({ isUnread }) => isUnread),
	given: all.find(({ given }) => given)?.given,
});

/** What calling this value runs. What a package made runs nothing of the project but what it was given. */
export function calleesOf(
	p: Project,
	callee: TS.Expression,
	seen: ReadonlySet<TS.Node> = new Set(),
): Callees {
	const { ts } = p;
	const node = p.unwrap(callee);
	if (seen.has(node)) return none();
	const all = new Set(seen).add(node);
	const again = (one: TS.Expression) => calleesOf(p, one, all);
	if (ts.isFunctionLike(node) || ts.isClassLike(node))
		return { made: [node] };
	if (node.kind === ts.SyntaxKind.SuperKeyword) {
		const above = baseOf(p, enclosingClass(p, node));
		return above ? again(above) : none();
	}
	if (ts.isConditionalExpression(node))
		return both([again(node.whenTrue), again(node.whenFalse)]);
	if (ts.isBinaryExpression(node))
		return both([again(node.left), again(node.right)]);
	if (ts.isPropertyAccessExpression(node)) {
		// `check.call(this, req)`
		if (/^(call|apply)$/.test(node.name.text) && !ownOf(p, node))
			return again(node.expression);
	}
	if (ts.isCallExpression(node)) {
		const { expression, arguments: args } = node;
		if (
			ts.isPropertyAccessExpression(expression) &&
			expression.name.text === "bind"
		)
			return again(expression.expression);
		// `promisify(check)` of a package runs what it is given.
		if (isFromPackage(p, expression))
			return both(args.filter((arg) => isFunction(p, arg)).map(again));
		// What a function of the project gives back.
		const makers = again(expression);
		return both([
			{ made: [], isUnread: makers.isUnread || !!makers.given },
			...makers.made.flatMap((maker) => {
				const given = returnsOf(p, maker);
				return given.length > 0 ? given.map(again) : [unread()];
			}),
		]);
	}
	if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
		const declared = p.declarationOf(node);
		if (!declared) return isOfLiteral(p, node) ? unread() : none();
		return declaredBy(p, declared, all);
	}
	// `handlers[0]`
	return isFromPackage(p, node) ? none() : unread();
}

/** What a declaration of the project runs once it is called. */
function declaredBy(
	p: Project,
	declared: TS.Declaration,
	seen: ReadonlySet<TS.Node>,
): Callees {
	const { ts, checker } = p;
	if (!own(p, declared) || seen.has(declared)) return none();
	const all = new Set(seen).add(declared);
	if (ts.isClassLike(declared)) return { made: [declared] };
	if (ts.isShorthandPropertyAssignment(declared)) {
		const value =
			checker.getShorthandAssignmentValueSymbol(
				declared,
			)?.valueDeclaration;
		return value ? declaredBy(p, value, all) : unread();
	}
	if (ts.isBindingElement(declared)) {
		// `const { check } = service`
		const from = declared.parent;
		const key = (declared.propertyName ?? declared.name).getText();
		const held =
			ts.isObjectBindingPattern(from) &&
			checker.getTypeAtLocation(from).getProperty(key)?.valueDeclaration;
		if (held && held !== declared) return declaredBy(p, held, all);
		const { parent } = from;
		return ts.isVariableDeclaration(parent) &&
			parent.initializer &&
			isFromPackage(p, parent.initializer)
			? none()
			: unread();
	}
	if (
		ts.isVariableDeclaration(declared) ||
		ts.isPropertyDeclaration(declared) ||
		ts.isPropertyAssignment(declared)
	)
		return declared.initializer
			? calleesOf(p, declared.initializer, all)
			: isAmbient(p, declared)
				? none()
				: unread();
	if (ts.isExportAssignment(declared))
		return calleesOf(p, declared.expression, all);
	if (ts.isParameter(declared))
		return ts.isParameterPropertyDeclaration(declared, declared.parent)
			? unread()
			: { made: [], given: declared };
	// An overload has its code elsewhere.
	const symbol =
		"name" in declared
			? checker.getSymbolAtLocation(declared.name as TS.Node)
			: undefined;
	const written = [
		...(symbol?.declarations ?? [declared]),
		...overridesOf(p, declared),
	].filter((one) => ts.isFunctionLike(one) || ts.isPropertyDeclaration(one));
	const parts = written.flatMap((one): Array<Callees> => {
		if (ts.isPropertyDeclaration(one)) return [declaredBy(p, one, all)];
		return (one as TS.FunctionLikeDeclaration).body
			? [{ made: [one] }]
			: [];
	});
	return parts.length > 0
		? both(parts)
		: isAmbient(p, declared)
			? none()
			: unread();
}

/** What a function gives back, as its code says it. */
export function returnsOf(p: Project, made: TS.Node): Array<TS.Expression> {
	const { ts } = p;
	const body = ts.isFunctionLike(made)
		? (made as TS.FunctionLikeDeclaration).body
		: undefined;
	if (!body) return [];
	if (!ts.isBlock(body)) return [body as TS.Expression];
	const given: Array<TS.Expression> = [];
	p.walk(body, (one) => {
		if (ts.isFunctionLike(one)) return false;
		if (ts.isReturnStatement(one) && one.expression)
			given.push(one.expression);
		return true;
	});
	return given;
}

/** The functions a property runs when it is read or set: `get user() { … }`. */
export function accessorsOf(
	p: Project,
	node: TS.PropertyAccessExpression,
): Array<TS.Node> {
	const declared = ownOf(p, node);
	return declared && p.ts.isAccessor(declared)
		? (p.checker
				.getSymbolAtLocation(declared.name)
				?.declarations?.filter(p.ts.isAccessor) ?? [])
		: [];
}

/**
 * Whether the function a parameter stands for is read elsewhere: with the
 * call that gives it, or not at all, as a package gives it. One in a list of
 * the project is not: `hooks.forEach((hook) => hook(req))`.
 */
export function isGivenKnown(
	p: Project,
	given: TS.ParameterDeclaration,
	seen: ReadonlySet<TS.Node>,
	within: TS.Node,
): boolean {
	const { ts } = p;
	const { parent: made } = given;
	const call = made.parent;
	if (
		ts.isCallExpression(call) &&
		ts.isPropertyAccessExpression(call.expression) &&
		call.arguments.some((arg) => arg === (made as TS.Node)) &&
		!ownOf(p, call.expression)
	)
		return isFromPackage(p, call.expression);
	let at: TS.Node | undefined = made;
	while (at && at !== within) at = at.parent;
	return !!at || seen.has(made);
}

/** Whether a value can be called. */
export function isFunction(p: Project, node: TS.Expression): boolean {
	return p.checker.getTypeAtLocation(node).getCallSignatures().length > 0;
}

/** Whether code written in this place runs with what is around it: `list.map((one) => …)`, `(() => …)()`. */
export function runsHere(p: Project, made: TS.Node): boolean {
	const { ts } = p;
	let at = made;
	while (
		ts.isParenthesizedExpression(at.parent) ||
		ts.isAwaitExpression(at.parent) ||
		ts.isAsExpression(at.parent) ||
		ts.isPropertyAssignment(at.parent) ||
		ts.isObjectLiteralExpression(at.parent) ||
		ts.isArrayLiteralExpression(at.parent)
	)
		at = at.parent;
	return ts.isCallExpression(at.parent) || ts.isNewExpression(at.parent);
}

/** Code of a function or a class that runs when it is called, or made. */
export function codeOf(p: Project, made: TS.Node): Array<TS.Node> {
	const { ts } = p;
	if (!ts.isClassLike(made)) {
		const { body, parameters } = made as TS.FunctionLikeDeclaration;
		return [
			...parameters.flatMap(({ initializer }) => initializer ?? []),
			...(body ? [body] : []),
		];
	}
	const maker = made.members.find(
		(one): one is TS.ConstructorDeclaration =>
			ts.isConstructorDeclaration(one) && !!one.body,
	);
	const above = baseOf(p, made);
	return [
		...made.members.flatMap((one) =>
			ts.isPropertyDeclaration(one) &&
			one.initializer &&
			!one.modifiers?.some(
				({ kind }) => kind === ts.SyntaxKind.StaticKeyword,
			)
				? one.initializer
				: [],
		),
		...(maker
			? codeOf(p, maker)
			: above
				? calleesOf(p, above).made.flatMap((one) =>
						one === made ? [] : codeOf(p, one),
					)
				: []),
	];
}

/** Whether a value is part of an object written in the project: `table.check`, of `const table: any = { … }`. */
function isOfLiteral(p: Project, node: TS.Expression): boolean {
	const { ts } = p;
	const root = ts.isPropertyAccessExpression(node) && rootOf(p, node);
	const declared = root && ownOf(p, root);
	return (
		!!declared &&
		ts.isVariableDeclaration(declared) &&
		!!declared.initializer &&
		ts.isObjectLiteralExpression(p.unwrap(declared.initializer))
	);
}

function enclosingClass(
	p: Project,
	node: TS.Node,
): TS.ClassLikeDeclaration | undefined {
	let at: TS.Node | undefined = node;
	while (at && !p.ts.isClassLike(at)) at = at.parent;
	return at as TS.ClassLikeDeclaration | undefined;
}

function baseOf(
	p: Project,
	made: TS.ClassLikeDeclaration | undefined,
): TS.Expression | undefined {
	return made?.heritageClauses?.find(
		({ token }) => token === p.ts.SyntaxKind.ExtendsKeyword,
	)?.types[0]?.expression;
}

/** The classes of the project by what they extend or implement. */
const heirs = new WeakMap<
	Project,
	Map<TS.Node, Array<TS.ClassLikeDeclaration>>
>();

function heirsOf(p: Project): Map<TS.Node, Array<TS.ClassLikeDeclaration>> {
	const { ts } = p;
	const known = heirs.get(p);
	if (known) return known;
	const found = new Map<TS.Node, Array<TS.ClassLikeDeclaration>>();
	for (const file of p.files)
		if (!file.isDeclarationFile)
			p.walk(file, (node) => {
				if (ts.isClassLike(node) || ts.isInterfaceDeclaration(node))
					for (const clause of node.heritageClauses ?? [])
						for (const { expression } of clause.types) {
							const above = p.declarationOf(expression);
							if (above)
								found.set(above, [
									...(found.get(above) ?? []),
									node as TS.ClassLikeDeclaration,
								]);
						}
				return true;
			});
	heirs.set(p, found);
	return found;
}

/** The same member in every class below. */
function overridesOf(
	p: Project,
	member: TS.Declaration,
	seen = new Set<TS.Node>(),
): Array<TS.Declaration> {
	const holder = member.parent;
	const name = "name" in member ? (member.name as TS.Node).getText() : "";
	const visit = (above: TS.Node): Array<TS.Declaration> =>
		(heirsOf(p).get(above) ?? []).flatMap((heir) => {
			if (seen.has(heir)) return [];
			seen.add(heir);
			return [
				...heir.members.filter((one) => one.name?.getText() === name),
				...visit(heir),
			];
		});
	return visit(holder);
}
