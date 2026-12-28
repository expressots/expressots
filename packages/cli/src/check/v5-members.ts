/**
 * What the methods of a class change of the instance they run on, read from
 * its syntax: `this.n++`, `this.items.push(x)` and all that comes to the same.
 */

import type TS from "typescript";
import type { TypeScript } from "../upgrade/typescript";

/** One change, as `this.items.push(x)`. */
export interface Change {
	/** What is changed: `["items"]`, or `[]` for the instance itself. */
	object: Array<string>;
	/** The property that is set, where its name is in the source. */
	key?: string;
	/** The array method that changes it. */
	call?: string;
	/** `this.items.push()`. */
	text: string;
	at: string;
	/**
	 * What it says of whose the value is: `given` comes from a parameter of
	 * the method, `all` can only be of all requests, as a count or an entry
	 * by its key, and `empty` is a literal. Nothing where it cannot be told.
	 */
	value?: "given" | "all" | "empty";
	/** How a local variable takes its place, where one line does it. */
	local?: string;
}

/** A method, as its class has it. */
export interface SourceMember {
	name: string;
	at: string;
	isStatic: boolean;
	/** Whether it has `@GET()` or a sibling. */
	isRoute: boolean;
	/** Whether the constructor or a field calls it, before the freeze. */
	isOfConstructor: boolean;
	/** The names in its body, which a new variable cannot have. */
	names: Set<string>;
	changes: Array<Change>;
}

type Found<T> = Omit<T, "at"> & { node: TS.Node };

const MUTATORS = new Set([
	"push",
	"pop",
	"shift",
	"unshift",
	"splice",
	"sort",
	"reverse",
	"fill",
	"copyWithin",
]);

/** An expression without what TypeScript alone reads, and parentheses. */
function plain(ts: TypeScript, node: TS.Expression): TS.Expression {
	let at = node;
	while (
		ts.isParenthesizedExpression(at) ||
		ts.isAsExpression(at) ||
		ts.isNonNullExpression(at) ||
		ts.isSatisfiesExpression(at) ||
		ts.isTypeAssertionExpression(at)
	)
		at = at.expression;
	return at;
}

/** The names from `this` to a value; "" for one that is worked out. */
function pathOf(
	ts: TypeScript,
	expression: TS.Expression,
): Array<string> | undefined {
	const node = plain(ts, expression);
	if (node.kind === ts.SyntaxKind.ThisKeyword) return [];
	if (ts.isPropertyAccessExpression(node)) {
		// A #private field is not frozen.
		if (ts.isPrivateIdentifier(node.name)) return undefined;
		const before = pathOf(ts, node.expression);
		return before && [...before, node.name.text];
	}
	if (ts.isElementAccessExpression(node)) {
		const before = pathOf(ts, node.expression);
		const key = plain(ts, node.argumentExpression);
		return (
			before && [
				...before,
				ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)
					? key.text
					: "",
			]
		);
	}
	return undefined;
}

/** A path as code: `this.items[0]`. */
const written = (path: ReadonlyArray<string>): string =>
	path.reduce(
		(text, name) =>
			/^[A-Za-z_$][\w$]*$/.test(name)
				? `${text}.${name}`
				: `${text}[${/^\d+$/.test(name) ? name : name ? JSON.stringify(name) : "..."}]`,
		"this",
	);

/** Whether an identifier is a value, and no `.name` or `name:`. */
function isValue(ts: TypeScript, node: TS.Identifier): boolean {
	const { parent } = node;
	return !(
		(ts.isPropertyAccessExpression(parent) && parent.name === node) ||
		(ts.isPropertyAssignment(parent) && parent.name === node) ||
		(ts.isBindingElement(parent) && parent.propertyName === node)
	);
}

/**
 * Tells whether an expression has a value of the method's parameters in it, or
 * one made from them: `body.name`, and `name` after `const name = body.name`.
 */
function givenIn(
	ts: TypeScript,
	method: TS.MethodDeclaration | TS.AccessorDeclaration,
): (node: TS.Node) => boolean {
	const names = new Set(["arguments"]);
	/** Adds what a binding declares, but for `env`, which all requests share. */
	const bind = (name: TS.BindingName, isInput: boolean): void => {
		if (ts.isIdentifier(name)) names.add(name.text);
		else
			for (const one of name.elements) {
				if (ts.isOmittedExpression(one)) continue;
				const key = one.propertyName ?? one.name;
				if (isInput && ts.isIdentifier(key) && key.text === "env")
					continue;
				bind(one.name, false);
			}
	};
	const isGiven = (node: TS.Node): boolean => {
		if (ts.isIdentifier(node))
			return names.has(node.text) && isValue(ts, node);
		if (
			ts.isPropertyAccessExpression(node) &&
			ts.isIdentifier(node.expression) &&
			inputs.has(node.expression.text) &&
			node.name.text === "env"
		)
			return false;
		return (
			ts.forEachChild(node, (one) => isGiven(one) || undefined) ?? false
		);
	};
	/** Parameters that are not taken apart: `(input) => input.body`. */
	const inputs = new Set<string>();
	for (const { name } of method.parameters) {
		bind(name, true);
		if (ts.isIdentifier(name)) inputs.add(name.text);
	}
	const visit = (node: TS.Node): void => {
		if (
			ts.isVariableDeclaration(node) &&
			node.initializer &&
			isGiven(node.initializer)
		)
			bind(
				node.name,
				ts.isIdentifier(node.initializer) &&
					inputs.has(node.initializer.text),
			);
		else if (
			ts.isForOfStatement(node) &&
			ts.isVariableDeclarationList(node.initializer) &&
			isGiven(node.expression)
		)
			node.initializer.declarations.forEach(({ name }) =>
				bind(name, false),
			);
		else if (
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
			node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
			isGiven(node.right)
		) {
			const add = (one: TS.Node): void => {
				// `found.name = body.name` makes `found` one of them too.
				if (ts.isIdentifier(one) && isValue(ts, one))
					names.add(one.text);
				ts.forEachChild(one, add);
			};
			add(node.left);
		} else if (ts.isCallExpression(node) && isGiven(node)) {
			// `body.items.forEach((item) => ...)`, and `list.push(body)`.
			for (const one of node.arguments)
				if (ts.isArrowFunction(one) || ts.isFunctionExpression(one))
					one.parameters.forEach(({ name }) => bind(name, false));
			const callee = plain(ts, node.expression);
			if (
				ts.isPropertyAccessExpression(callee) &&
				ts.isIdentifier(callee.expression) &&
				MUTATORS.has(callee.name.text)
			)
				names.add(callee.expression.text);
		}
		ts.forEachChild(node, visit);
	};
	// Until nothing is added: a loop can use a name above where it is set.
	for (let size = 0; size !== names.size;) {
		size = names.size;
		if (method.body) visit(method.body);
	}
	return isGiven;
}

/** What a value is, as `Change` says it. */
function valueOf(
	ts: TypeScript,
	{ target, right, operator }: Assigned,
	isGiven: (node: TS.Node) => boolean,
	source: TS.SourceFile,
): Change["value"] {
	const node = plain(ts, target);
	const key =
		ts.isElementAccessExpression(node) &&
		plain(ts, node.expression).kind !== ts.SyntaxKind.ThisKeyword
			? plain(ts, node.argumentExpression)
			: undefined;
	const isKeyed = key && !ts.isLiteralExpression(key);
	// An entry by the caller's own key is one of many: a cache.
	if (isKeyed && isGiven(key)) return "all";
	// `this.n++` and `delete this.user`.
	if (!right) return isKeyed || operator !== undefined ? "all" : undefined;

	const value = plain(ts, right);
	const given = isGiven(value);
	const { SyntaxKind } = ts;
	const isPlain =
		operator === SyntaxKind.EqualsToken ||
		operator === SyntaxKind.QuestionQuestionEqualsToken ||
		operator === SyntaxKind.BarBarEqualsToken ||
		operator === SyntaxKind.AmpersandAmpersandEqualsToken;
	const reads = (one: TS.Node): boolean =>
		(ts.isExpression(one) &&
			one.getText(source) === node.getText(source)) ||
		(ts.forEachChild(one, (each) => reads(each) || undefined) ?? false);
	if (!isPlain || reads(value)) {
		if (!given) return "all";
		// `[...this.items, body]` is a list of all, `{ ...this.user, name }`
		// may be one caller's.
		return ts.isArrayLiteralExpression(value) ? "all" : undefined;
	}
	if (given) return isKeyed ? undefined : "given";
	if (isKeyed) return "all";
	return ts.isLiteralExpression(value) ||
		(ts.isArrayLiteralExpression(value) && value.elements.length === 0) ||
		(ts.isObjectLiteralExpression(value) &&
			value.properties.length === 0) ||
		["true", "false", "null", "undefined"].includes(value.getText(source))
		? "empty"
		: undefined;
}

/** An assignment to one target; `++` has no value, `delete` no operator. */
interface Assigned {
	target: TS.Expression;
	right?: TS.Expression;
	operator?: TS.SyntaxKind;
}

/** A name for a variable that the method does not have yet. */
export const freeName = (name: string, names: ReadonlySet<string>): string => {
	const own = /^[A-Za-z_$][\w$]*$/.test(name) ? name : "value";
	return names.has(own) ? `own${own[0].toUpperCase()}${own.slice(1)}` : own;
};

/** Everything a method's body changes, its arrow functions' bodies too. */
function changesIn(
	ts: TypeScript,
	method: TS.MethodDeclaration | TS.AccessorDeclaration,
	names: ReadonlySet<string>,
	source: TS.SourceFile,
): Array<Found<Change>> {
	const { body } = method;
	if (!body) return [];
	const isGiven = givenIn(ts, method);
	const found: Array<Found<Change>> = [];
	/** The one line that sets a variable where this one sets a property. */
	const localOf = (
		target: TS.Expression,
		{ right, operator }: Omit<Assigned, "target">,
		name = "",
	): string | undefined => {
		const line = target.parent.parent;
		const text = target.getText(source);
		if (
			!right ||
			operator !== ts.SyntaxKind.EqualsToken ||
			!ts.isExpressionStatement(line) ||
			line.parent !== body ||
			// Read before it is set: a `const` there cannot be read yet.
			source.text.slice(body.pos, line.getStart(source)).includes(text) ||
			right.getText(source).includes(text)
		)
			return undefined;
		const value = plain(ts, right);
		if (ts.isIdentifier(value) && value.text !== "undefined")
			return `take out "${line.getText(source)}", and write ${value.text} in place of ${text}`;
		const own = freeName(name, names);
		return `write "const ${own} =" in place of "${text} =", and ${own} in place of ${text} after it`;
	};
	const set = (
		target: TS.Expression,
		how: Omit<Assigned, "target"> = {},
	): void => {
		const node = plain(ts, target);
		if (ts.isArrayLiteralExpression(node))
			return node.elements.forEach((one) =>
				set(ts.isSpreadElement(one) ? one.expression : one, how),
			);
		if (ts.isObjectLiteralExpression(node))
			return node.properties.forEach((one) => {
				if (ts.isPropertyAssignment(one)) set(one.initializer, how);
				else if (ts.isSpreadAssignment(one)) set(one.expression, how);
			});
		// The default of a destructured value: `[this.a = 1] = list`. The
		// assignment in it is found when it is visited.
		const path = pathOf(ts, node);
		if (!path || path.length === 0) return;
		const text = written(path);
		const key = path.pop();
		const value = valueOf(ts, { target, ...how }, isGiven, source);
		const local = localOf(target, how, key);
		found.push({
			object: path,
			...(key && { key }),
			text,
			node,
			...(value && { value }),
			...(local && { local }),
		});
	};
	const visit = (node: TS.Node): void => {
		// These have a `this` of their own.
		if (
			ts.isClassLike(node) ||
			(ts.isFunctionLike(node) && !ts.isArrowFunction(node))
		)
			return;
		if (
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
			node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
		)
			set(node.left, {
				right: node.right,
				operator: node.operatorToken.kind,
			});
		else if (
			(ts.isPrefixUnaryExpression(node) ||
				ts.isPostfixUnaryExpression(node)) &&
			(node.operator === ts.SyntaxKind.PlusPlusToken ||
				node.operator === ts.SyntaxKind.MinusMinusToken)
		)
			set(node.operand, { operator: node.operator });
		else if (ts.isDeleteExpression(node)) set(node.expression);
		else if (ts.isCallExpression(node)) {
			const callee = plain(ts, node.expression);
			const [first] = node.arguments;
			if (callee.getText(source) === "Object.assign" && first) {
				const object = pathOf(ts, first);
				if (object)
					found.push({
						object,
						text: `Object.assign(${written(object)}, ...)`,
						node,
						...(object.length === 0 &&
							node.arguments.slice(1).some(isGiven) && {
								value: "given" as const,
							}),
						...assignLocal(
							object,
							freeName(object[object.length - 1] ?? "own", names),
						),
					});
			} else if (
				ts.isPropertyAccessExpression(callee) &&
				MUTATORS.has(callee.name.text)
			) {
				const object = pathOf(ts, callee.expression);
				if (object && object.length > 0)
					found.push({
						object,
						call: callee.name.text,
						value: "all",
						text: `${written(object)}.${callee.name.text}()`,
						node,
					});
			}
		}
		ts.forEachChild(node, visit);
	};
	ts.forEachChild(body, visit);
	return found;
}

/** `Object.assign()` into a variable, and not into what is frozen. */
const assignLocal = (
	object: ReadonlyArray<string>,
	name: string,
): { local: string } => {
	const of = written(object);
	return {
		local: `write "const ${name} = Object.assign({}, ${object.length > 0 ? `${of}, ` : ""}...)" in place of "Object.assign(${of}, ...)", and ${name} in place of ${of} for what it sets`,
	};
};

/** The methods of a class. Whether one has a route the caller knows. */
export function membersOf(
	ts: TypeScript,
	node: TS.ClassLikeDeclaration,
	source: TS.SourceFile,
): Array<
	Found<Omit<SourceMember, "changes" | "isRoute">> & {
		node: TS.ClassElement;
		changes: Array<Found<Change>>;
	}
> {
	// What runs before createApp() freezes the instance.
	const early = node.members
		.filter(
			(one) =>
				ts.isConstructorDeclaration(one) ||
				ts.isPropertyDeclaration(one),
		)
		.map((one) => one.getText(source))
		.join("\n");
	return node.members.flatMap((one) => {
		if (
			!(
				ts.isMethodDeclaration(one) ||
				ts.isGetAccessor(one) ||
				ts.isSetAccessor(one)
			) ||
			!one.body
		)
			return [];
		const name = one.name.getText(source);
		const isStatic =
			one.modifiers?.some(
				(each) => each.kind === ts.SyntaxKind.StaticKeyword,
			) ?? false;
		const names = new Set<string>();
		const add = (each: TS.Node): void => {
			if (ts.isIdentifier(each) && isValue(ts, each))
				names.add(each.text);
			ts.forEachChild(each, add);
		};
		one.parameters.forEach(add);
		add(one.body);
		return [
			{
				name,
				node: one,
				names,
				isStatic,
				isOfConstructor: early.includes(`this.${name}`),
				changes: isStatic ? [] : changesIn(ts, one, names, source),
			},
		];
	});
}

/** The fields of a class as a class that keeps their state can declare them. */
export function fieldsOf(
	ts: TypeScript,
	node: TS.ClassLikeDeclaration,
	source: TS.SourceFile,
): Map<string, string> {
	const fields = new Map<string, string>();
	for (const one of node.members) {
		if (!ts.isPropertyDeclaration(one)) continue;
		const name = one.name.getText(source);
		let value = one.initializer && plain(ts, one.initializer);
		let type = one.type?.getText(source);
		// `Object.freeze([])`: the state is what was frozen.
		if (
			value &&
			ts.isCallExpression(value) &&
			value.expression.getText(source) === "Object.freeze"
		) {
			type ??= value.typeArguments?.[0]?.getText(source);
			value = value.arguments[0];
		}
		type = type
			?.replace(/^readonly\s+/, "")
			.replace(/^ReadonlyArray</, "Array<")
			.replace(/^Readonly<(.*)>$/s, "$1");
		if (
			!type &&
			value &&
			ts.isArrayLiteralExpression(value) &&
			value.elements.length === 0
		)
			type = "Array<unknown>";
		const text = value?.getText(source);
		const isPlain =
			text === undefined ||
			(text.length <= 40 && !/\n|\bthis\b|\binject\b/.test(text));
		fields.set(
			name,
			text === undefined
				? `${name}?: ${type ?? "unknown"};`
				: `${name}${type ? `: ${type}` : ""} = ${isPlain ? text : "..."};`,
		);
	}
	return fields;
}
