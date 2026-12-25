/**
 * Which proxies v4 believes. `this.setTrustProxy(1)` becomes `trustProxy: 1`
 * in the options of `serve()`, which stands in another file: only a value that
 * means the same there is moved. A setting nobody can move is reported, never
 * left out, since a rate limit would then count all clients as one.
 */

import type TS from "typescript";
import { short } from "./class-rules";
import type { Class } from "./classes";
import { type Project, UNKNOWN } from "./project";

const SETTER = "setTrustProxy";

/** A value for `main.ts`, and the names it needs there. */
export interface Carried {
	text: string;
	names: Array<{
		/** What the text says. */
		local: string;
		/** Where `main.ts` imports it from, if it does not have it. */
		from?: { file: TS.SourceFile; name: string };
	}>;
}

/** Why a value stays, and what to do. */
export interface Refused {
	why: string;
	fix: string;
}

/** Names the rewrite of `main.ts` may write itself. */
const WRITTEN =
	/^(app|application|v5App|main2?|start|startBoth|v4|v4App|v4Half|serve)$/;

/** What code does about proxies, once it runs. */
export interface Reached {
	setter: Array<TS.CallExpression>;
	/** `app.set("trust proxy", …)`, Express's own. */
	express: Array<TS.CallExpression>;
}

/** `x.setTrustProxy(…)` of v4's application, and not of a class of the project. */
export function isSetter(p: Project, node: TS.Node): node is TS.CallExpression {
	const { ts } = p;
	if (!ts.isCallExpression(node)) return false;
	const called = node.expression;
	let name: TS.Node;
	if (ts.isPropertyAccessExpression(called)) name = called.name;
	else if (ts.isElementAccessExpression(called))
		name = called.argumentExpression;
	else return false;
	if ((name as TS.Identifier | TS.StringLiteral).text !== SETTER)
		return false;
	const declared = p.declarationOf(name as TS.Expression);
	return !declared || !p.files.includes(declared.getSourceFile())
		? true
		: ts.isClassDeclaration(declared.parent) &&
				p.name(declared.parent) === "AppExpress";
}

/** Express's own setting: `set("trust proxy", 1)`, `enable("trust proxy")`. */
export function isExpressSetting(
	p: Project,
	node: TS.Node,
): node is TS.CallExpression {
	const { ts } = p;
	return (
		ts.isCallExpression(node) &&
		ts.isPropertyAccessExpression(node.expression) &&
		["set", "enable", "disable"].includes(node.expression.name.text) &&
		// `get("trust proxy")` and `set("trust proxy")` alone read it.
		(node.expression.name.text !== "set" || node.arguments.length > 1) &&
		/^trust proxy( fn)?$/.test(String(p.literal(node.arguments[0])))
	);
}

/** The calls code of the application gets to, also through its own methods and functions that are handed `this`. */
export function reached(p: Project, app: Class, code: TS.Node): Reached {
	const { ts } = p;
	const found: Reached = { setter: [], express: [] };
	const seen = new Set<TS.Node>();
	const isThis = (node: TS.Node): boolean =>
		node.kind === ts.SyntaxKind.ThisKeyword;
	const visit = (node: TS.Node): void => {
		if (isSetter(p, node)) found.setter.push(node);
		else if (isExpressSetting(p, node)) found.express.push(node);
		else if (ts.isCallExpression(node) && node.arguments.some(isThis)) {
			const { expression } = node;
			const called =
				ts.isPropertyAccessExpression(expression) &&
				["call", "apply", "bind"].includes(expression.name.text)
					? expression.expression
					: expression;
			const declared = p.declarationOf(called);
			if (declared && p.files.includes(declared.getSourceFile()))
				follow(p.madeBy(declared));
		} else if (
			ts.isPropertyAccessExpression(node) &&
			isThis(node.expression)
		) {
			const own = app.members.find(
				(one) => one.name?.getText() === node.name.text,
			);
			if (own) follow(own);
		}
	};
	const follow = (node: TS.Node): void => {
		if (seen.has(node)) return;
		seen.add(node);
		visit(node);
		p.walk(node, visit);
	};
	follow(code);
	return found;
}

/** Whether Express's setting is switched off: `disable("trust proxy")`. */
export function trustsNone(p: Project, call: TS.CallExpression): boolean {
	return (
		(call.expression as TS.PropertyAccessExpression).name.text ===
			"disable" || [false, 0].includes(p.literal(call.arguments[1]) as 0)
	);
}

/** What a call stands behind, inside the function or the class it is in. */
export function conditionsOf(
	p: Project,
	call: TS.Node,
	app: Class,
): Array<TS.Node> {
	const { ts } = p;
	const found: Array<TS.Node> = [];
	for (
		let node = call;
		node.parent && node !== app && !ts.isFunctionLike(node);
		node = node.parent
	) {
		const { parent } = node;
		if (
			(ts.isIfStatement(parent) ||
				ts.isSwitchStatement(parent) ||
				ts.isWhileStatement(parent) ||
				ts.isDoStatement(parent) ||
				ts.isForOfStatement(parent) ||
				ts.isForInStatement(parent)) &&
			parent.expression !== node
		)
			found.unshift(parent.expression);
		else if (ts.isCaseClause(parent) && parent.expression !== node)
			found.unshift(parent.expression);
		else if (
			ts.isConditionalExpression(parent) &&
			parent.condition !== node
		)
			found.unshift(parent.condition);
		else if (
			ts.isBinaryExpression(parent) &&
			parent.right === node &&
			["&&", "||", "??"].includes(parent.operatorToken.getText())
		)
			found.unshift(parent.left);
		else if (ts.isForStatement(parent) && parent.condition)
			found.unshift(parent.condition);
	}
	return found;
}

/** The code a line runs itself, without that of the functions it makes. */
function runs(
	p: Project,
	node: TS.Node,
	is: (node: TS.Node) => boolean,
): boolean {
	let found = is(node);
	p.walk(node, (one) => {
		if (found || p.ts.isFunctionLike(one)) return false;
		found = is(one);
		return !found;
	});
	return found;
}

/** Whether what follows a line may not run: `if (a) return;` */
export function exits(p: Project, node: TS.Node): boolean {
	const { ts } = p;
	return runs(
		p,
		node,
		(one) => ts.isReturnStatement(one) || ts.isThrowStatement(one),
	);
}

/**
 * Whether a line changes something: it assigns or deletes.
 *
 * @param isAnyCall - So may what it calls, but for `console`.
 */
export function changes(
	p: Project,
	node: TS.Node,
	isAnyCall: boolean,
): boolean {
	const { ts } = p;
	const { SyntaxKind: Kind } = ts;
	return runs(
		p,
		node,
		(one) =>
			(ts.isBinaryExpression(one) &&
				one.operatorToken.kind >= Kind.FirstAssignment &&
				one.operatorToken.kind <= Kind.LastAssignment) ||
			((ts.isPrefixUnaryExpression(one) ||
				ts.isPostfixUnaryExpression(one)) &&
				[Kind.PlusPlusToken, Kind.MinusMinusToken].includes(
					one.operator,
				)) ||
			ts.isDeleteExpression(one) ||
			(isAnyCall &&
				(ts.isNewExpression(one) ||
					ts.isTaggedTemplateExpression(one) ||
					(ts.isCallExpression(one) &&
						!/^console\b/.test(one.expression.getText())))),
	);
}

/** Names every file has, which say nothing of what a value is made from. */
const COMMON = /^(undefined|process|env|this|Number|String|Boolean|parseInt)$/;

/**
 * What a line that sets the proxies, or may change them, is made from: the
 * names and texts in it. None in `this.setTrustProxy(1)`, which is the same
 * whatever ran before.
 */
export function wordsOf(
	p: Project,
	line: { node: TS.Node; own?: TS.CallExpression },
): ReadonlySet<string> {
	const { ts } = p;
	const words = new Set<string>();
	const visit = (node: TS.Node): void => {
		if (ts.isIdentifier(node) || (ts.isStringLiteral(node) && !line.own))
			if (!COMMON.test(node.text)) words.add(node.text);
		if (
			ts.isElementAccessExpression(node) &&
			ts.isStringLiteral(node.argumentExpression)
		)
			words.add(node.argumentExpression.text);
	};
	for (const node of line.own?.arguments ?? [line.node]) {
		visit(node);
		p.walk(node, visit);
	}
	return words;
}

/** The value of a call as `main.ts` can say it, or why it cannot. */
export class TrustValue {
	private readonly names = new Map<string, Carried["names"][number]>();
	private readonly changes: Array<{ node: TS.Node; text: string }> = [];

	private constructor(
		private readonly p: Project,
		private readonly value: TS.Expression,
		private readonly main: TS.SourceFile,
		private readonly calls: ReadonlyArray<TS.CallExpression>,
	) {}

	/** @param calls - Every call of the setter in the application's hooks. */
	static read(
		p: Project,
		call: TS.CallExpression,
		main: TS.SourceFile,
		calls: ReadonlyArray<TS.CallExpression>,
	): Carried | Refused {
		const [value] = call.arguments;
		if (call.arguments.length !== 1 || p.ts.isSpreadElement(value))
			return {
				why: "It does not have one value.",
				fix: "Give it the number of proxies in front of the application, or their addresses, as in this.setTrustProxy(1).",
			};
		return new TrustValue(p, value, main, calls).carried();
	}

	private carried(): Carried | Refused {
		const { p, value } = this;
		const literal = p.literal(value);
		if (!isUsable(literal) || value.getText() === "undefined")
			return {
				why: `v4 refuses the value ${short(value.getText())} when it starts, as v5 does.`,
				fix: 'Give the number of proxies in front of the application, or their addresses, as in this.setTrustProxy(["10.0.0.0/8"]). To trust none, write false.',
			};
		const refused = this.visit(value);
		if (refused) return refused;
		const start = value.getStart();
		let text = value.getText();
		for (const { node, text: to } of [...this.changes].reverse())
			text =
				text.slice(0, node.getStart() - start) +
				to +
				text.slice(node.end - start);
		if (!/\/[/*]|`/.test(text))
			text = text
				.replace(/([[(])\s*\n\s*/g, "$1")
				.replace(/,?\s*\n\s*([\])])/g, "$1")
				// A spread keeps its space.
				.replace(/\s*\n\s*\.(?!\.)/g, ".")
				.replace(/\s*\n\s*/g, " ");
		return { text, names: [...this.names.values()] };
	}

	private visit(node: TS.Node): Refused | undefined {
		const { p } = this;
		const { ts } = p;
		const { SyntaxKind: Kind } = ts;
		if (ts.isTypeNode(node)) return this.type(node);
		if (ts.isIdentifier(node)) return this.name(node);
		if (ts.isPropertyAccessExpression(node))
			return this.visit(node.expression);
		if (ts.isParameter(node))
			return ts.isIdentifier(node.name) && !node.initializer
				? node.type && this.type(node.type)
				: this.refuse(node);
		if (ts.isCallExpression(node)) {
			const called =
				p.checker.getResolvedSignature(node)?.declaration ?? undefined;
			if (!called || !p.isLanguage(called)) return this.refuse(node);
		} else if (ts.isBinaryExpression(node)) {
			const { kind } = node.operatorToken;
			if (kind >= Kind.FirstAssignment && kind <= Kind.LastAssignment)
				return this.refuse(node);
		} else if (ts.isPrefixUnaryExpression(node)) {
			if (
				[Kind.PlusPlusToken, Kind.MinusMinusToken].includes(
					node.operator,
				)
			)
				return this.refuse(node);
		} else if (ts.isArrowFunction(node)) {
			if (node.modifiers?.length || ts.isBlock(node.body))
				return this.refuse(node);
		} else if (
			!(
				ts.isToken(node) &&
				node.kind !== Kind.ThisKeyword &&
				node.kind !== Kind.SuperKeyword
			) &&
			!ts.isTemplateExpression(node) &&
			!ts.isTemplateSpan(node) &&
			!ts.isArrayLiteralExpression(node) &&
			!ts.isSpreadElement(node) &&
			!ts.isConditionalExpression(node) &&
			!ts.isParenthesizedExpression(node) &&
			!ts.isAsExpression(node) &&
			!(ts.isSatisfiesExpression?.(node) ?? false) &&
			!ts.isNonNullExpression(node) &&
			!ts.isElementAccessExpression(node) &&
			!ts.isTypeOfExpression(node)
		)
			return this.refuse(node);
		let refused: Refused | undefined;
		ts.forEachChild(node, (child) => {
			refused ??= this.visit(child);
		});
		return refused;
	}

	/** Types only the language has: `as string[]`, `as const`. */
	private type(node: TS.TypeNode): Refused | undefined {
		let isOwn = true;
		const visit = (one: TS.Node): void => {
			if (this.p.ts.isIdentifier(one))
				isOwn &&= /^(const|Array|ReadonlyArray)$/.test(one.text);
			this.p.ts.forEachChild(one, visit);
		};
		visit(node);
		return isOwn ? undefined : this.refuse(node);
	}

	private name(node: TS.Identifier): Refused | undefined {
		const { p, value, main } = this;
		const { ts, checker } = p;
		if (node.text === "undefined") return undefined;
		const declared = p.declarationOf(node);
		if (!declared) return this.refuse(node);
		const from = declared.getSourceFile();
		if (from === value.getSourceFile() && isWithin(declared, value))
			return undefined;
		if (
			p.isLanguage(declared) ||
			(node.text === "process" && !p.files.includes(from))
		) {
			// An import of "node:process" is no global.
			const symbol = checker.getSymbolAtLocation(node)!;
			return symbol.flags & ts.SymbolFlags.Alias ||
				this.inMain(node.text)?.declarations?.some(
					(one) => one.getSourceFile() === main,
				)
				? this.refuse(node)
				: undefined;
		}
		if (
			!p.files.includes(from) ||
			!ts.isVariableDeclaration(declared) ||
			!ts.isIdentifier(declared.name) ||
			!(ts.getCombinedNodeFlags(declared) & ts.NodeFlags.Const) ||
			!ts.isSourceFile(declared.parent.parent.parent)
		)
			return this.refuse(node);

		// `main.ts` may have it already, under a name of its own.
		const known = checker
			.getSymbolsInScope(
				main.endOfFileToken,
				ts.SymbolFlags.Value | ts.SymbolFlags.Alias,
			)
			.find(
				(symbol) =>
					symbol.declarations?.[0]?.getSourceFile() === main &&
					this.resolved(symbol) === declared,
			);
		if (known) return this.use(node, { local: known.name });

		const module = checker.getSymbolAtLocation(from);
		const exported =
			module &&
			checker
				.getExportsOfModule(module)
				.find(
					(symbol) =>
						symbol.name !== "default" &&
						this.resolved(symbol) === declared,
				);
		if (exported) {
			if (WRITTEN.test(node.text) || this.usesName(node.text))
				return {
					why: `${p.path(main)} uses the name ${node.text} for something else.`,
					fix: `Give the const ${node.text} of ${p.path(from)} another name.`,
				};
			return this.use(node, {
				local: node.text,
				from: { file: from, name: exported.name },
			});
		}
		const written = declared.initializer && p.unwrap(declared.initializer);
		if (written && this.isWrittenOut(written, declared)) {
			const text = written.getText();
			this.changes.push({
				node,
				text: ts.isPropertyAccessExpression(node.parent)
					? `(${text})`
					: text,
			});
			return undefined;
		}
		return {
			why: `${p.path(main)} cannot import ${node.text}, which ${p.path(from)} does not export by name.`,
			fix: `Write export const ${declared.name.text} in ${p.path(from)}.`,
		};
	}

	private use(
		node: TS.Identifier,
		name: Carried["names"][number],
	): undefined {
		this.names.set(name.local, name);
		if (name.local !== node.text)
			this.changes.push({ node, text: name.local });
	}

	/** A value that is the same wherever it is written. A list may change, so only the calls may use it. */
	private isWrittenOut(
		node: TS.Expression,
		declared: TS.VariableDeclaration,
	): boolean {
		const { p, calls } = this;
		const { ts } = p;
		if (
			ts.isStringLiteral(node) ||
			ts.isNumericLiteral(node) ||
			node.kind === ts.SyntaxKind.FalseKeyword ||
			node.kind === ts.SyntaxKind.TrueKeyword
		)
			return true;
		if (
			!ts.isArrayLiteralExpression(node) ||
			!node.elements.every(ts.isStringLiteral)
		)
			return false;
		return usesOf(p, declared).every((use) =>
			calls.some((call) => isWithin(use, call)),
		);
	}

	private resolved(symbol: TS.Symbol): TS.Declaration | undefined {
		const { ts, checker } = this.p;
		return (
			symbol.flags & ts.SymbolFlags.Alias
				? checker.getAliasedSymbol(symbol)
				: symbol
		).valueDeclaration;
	}

	private inMain(name: string): TS.Symbol | undefined {
		const { ts, checker } = this.p;
		return checker
			.getSymbolsInScope(
				this.main.endOfFileToken,
				ts.SymbolFlags.Value | ts.SymbolFlags.Alias,
			)
			.find((symbol) => symbol.name === name);
	}

	private usesName(name: string): boolean {
		const { ts } = this.p;
		let found = false;
		this.p.walk(this.main, (node) => {
			found ||=
				ts.isIdentifier(node) &&
				node.text === name &&
				!(
					(ts.isPropertyAccessExpression(node.parent) ||
						ts.isPropertyAssignment(node.parent)) &&
					node.parent.name === node
				);
		});
		return found;
	}

	private refuse(node: TS.Node): Refused {
		return {
			why: `${short(node.getText())} may not mean the same in ${this.p.path(this.main)}.`,
			fix: `Write the value in the call, as in this.setTrustProxy(1), from process.env, as in this.setTrustProxy(Number(process.env.PROXIES ?? 0)), or as a const that a file exports.`,
		};
	}
}

/** Where a file uses what it declares, apart from the declaration. */
export function usesOf(
	p: Project,
	declared: TS.VariableDeclaration,
): Array<TS.Identifier> {
	const { ts } = p;
	const found: Array<TS.Identifier> = [];
	p.walk(declared.getSourceFile(), (node) => {
		if (
			!ts.isIdentifier(node) ||
			node === declared.name ||
			node.text !== declared.name.getText()
		)
			return;
		const symbol = ts.isShorthandPropertyAssignment(node.parent)
			? p.checker.getShorthandAssignmentValueSymbol(node.parent)
			: p.checker.getSymbolAtLocation(node);
		if (symbol?.valueDeclaration === declared) found.push(node);
	});
	return found;
}

export function isWithin(node: TS.Node, outer: TS.Node): boolean {
	return (
		node.getSourceFile() === outer.getSourceFile() &&
		outer.pos <= node.pos &&
		node.end <= outer.end
	);
}

/** Whether `setTrustProxy()` may take it, as far as the code says. */
function isUsable(value: unknown): boolean {
	return (
		value === UNKNOWN ||
		value === false ||
		(typeof value === "number" &&
			Number.isSafeInteger(value) &&
			value >= 0) ||
		(Array.isArray(value) &&
			value.every((one) => one === UNKNOWN || typeof one === "string"))
	);
}
