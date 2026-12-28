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

/** Everything a method's body changes, its arrow functions' bodies too. */
function changesIn(
	ts: TypeScript,
	body: TS.Node,
	source: TS.SourceFile,
): Array<Found<Change>> {
	const found: Array<Found<Change>> = [];
	const set = (target: TS.Expression): void => {
		const node = plain(ts, target);
		if (ts.isArrayLiteralExpression(node))
			return node.elements.forEach((one) =>
				set(ts.isSpreadElement(one) ? one.expression : one),
			);
		if (ts.isObjectLiteralExpression(node))
			return node.properties.forEach((one) => {
				if (ts.isPropertyAssignment(one)) set(one.initializer);
				else if (ts.isSpreadAssignment(one)) set(one.expression);
			});
		// The default of a destructured value: `[this.a = 1] = list`. The
		// assignment in it is found when it is visited.
		const path = pathOf(ts, node);
		if (!path || path.length === 0) return;
		const text = written(path);
		const key = path.pop();
		found.push({ object: path, ...(key && { key }), text, node });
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
			set(node.left);
		else if (
			(ts.isPrefixUnaryExpression(node) ||
				ts.isPostfixUnaryExpression(node)) &&
			(node.operator === ts.SyntaxKind.PlusPlusToken ||
				node.operator === ts.SyntaxKind.MinusMinusToken)
		)
			set(node.operand);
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
		return [
			{
				name,
				node: one,
				isStatic,
				isOfConstructor: early.includes(`this.${name}`),
				changes: isStatic ? [] : changesIn(ts, one.body, source),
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
