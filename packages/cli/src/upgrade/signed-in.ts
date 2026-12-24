/**
 * `isAuthenticated()` in a v4 guard. In v5 there is a principal where
 * `authenticate()` returned one, so the question is `principal !== undefined`.
 * That holds only where v4's method asks nothing else, and where the guard
 * asks before it reads: v4 has a principal for an anonymous caller too.
 */

import type TS from "typescript";
import { calleesOf, returnsOf } from "./callees";
import { short } from "./class-rules";
import type { Class, Classes } from "./classes";
import { type Project, UNKNOWN } from "./project";
import { authRules, madeOf, presenceOf } from "./roles";

const NAME = "isAuthenticated";

/** `await context.principal.isAuthenticated()`, with the `!` before it. */
export interface Question {
	node: TS.Expression;
	call: TS.CallExpression;
	/** What v5 asks in its place. */
	v5: string;
}

/** What a guard does with an anonymous caller, by its own code. */
export interface CallerReading {
	questions: ReadonlyArray<Question>;
	/** `isAuthenticated()` where its answer is not awaited, or not asked of the caller by name. */
	unread: ReadonlyArray<TS.Node>;
	/** The first read of the principal that an anonymous caller reaches. */
	early?: TS.Node;
	/** Whether the guard refuses every anonymous caller. */
	refuses: boolean;
}

const readings = new WeakMap<TS.Node, CallerReading>();

/** Read a guard's `canActivate`. */
export function readGuard(p: Project, method: TS.MethodDeclaration) {
	const known = readings.get(method) ?? new GuardReader(p, method).read();
	readings.set(method, known);
	return known;
}

class GuardReader {
	private readonly questions: Array<Question> = [];
	private readonly unread: Array<TS.Node> = [];
	private readonly context?: TS.Symbol;
	/** The names of the principal: a destructured one, and each `const user = context.principal`. */
	private readonly callers = new Set<TS.Symbol>();

	// What one run through the code finds.
	private isThere = false;
	private asksThere?: TS.Node;
	private early?: TS.Node;
	private answers: Array<boolean | undefined> = [];
	private values = new Map<TS.Symbol, boolean | undefined>();

	constructor(
		private readonly p: Project,
		private readonly method: TS.MethodDeclaration,
	) {
		const { ts } = p;
		const [context] = method.parameters;
		if (!context) return;
		if (ts.isObjectBindingPattern(context.name)) {
			for (const { name, propertyName } of context.name.elements)
				if ((propertyName ?? name).getText() === "principal")
					this.callers.add(this.symbol(name)!);
		} else this.context = this.symbol(context.name);
		p.walk(method, (node) => {
			if (
				ts.isVariableDeclaration(node) &&
				ts.isIdentifier(node.name) &&
				ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const &&
				node.initializer &&
				this.isCaller(node.initializer)
			)
				this.callers.add(this.symbol(node.name)!);
		});
	}

	read(): CallerReading {
		const { method, questions, unread } = this;
		this.find();
		if (questions.length === 0 && unread.length === 0)
			return { questions, unread, refuses: false };
		// v4's anonymous caller has a principal, and v5's has none.
		const v4 = this.run(method.body!, true);
		const v5 = this.run(method.body!, false);
		const other = v4.refuses && v5.refuses ? undefined : v5.asksThere;
		// Where the code asks of itself whether there is a principal, the two
		// go different ways.
		const early = v5.early ?? other;
		return { questions, unread, early, refuses: v5.refuses };
	}

	/** Every `isAuthenticated` of the class that is a principal's. */
	private find(): void {
		const { p, method } = this;
		const { ts, checker } = p;
		p.walk(method.parent, (node) => {
			if (!ts.isPropertyAccessExpression(node) || node.name.text !== NAME)
				return;
			const isCaller = this.isCaller(node.expression);
			const call = node.parent;
			if (
				isCaller &&
				ts.isCallExpression(call) &&
				call.expression === node
			) {
				const question = this.question(call);
				if (question) {
					this.questions.push(question);
					return;
				}
			}
			const type = checker.getTypeAtLocation(node.expression);
			// Another class may have a method of that name.
			if (
				isCaller ||
				type.flags & ts.TypeFlags.Any ||
				type.getProperty("isInRole")
			)
				this.unread.push(node);
		});
	}

	/** The question with its `await` and each `!`, where its answer is what counts. */
	private question(call: TS.CallExpression): Question | undefined {
		const { ts } = this.p;
		let node: TS.Expression = call;
		while (this.isWrap(node.parent)) node = node.parent;
		if (ts.isAwaitExpression(node.parent)) node = node.parent;
		else if (!this.isReturned(node)) return undefined;
		let isAsked = true;
		for (let at = node; ;) {
			while (ts.isParenthesizedExpression(at.parent)) at = at.parent;
			const { parent } = at;
			if (
				!ts.isPrefixUnaryExpression(parent) ||
				parent.operator !== ts.SyntaxKind.ExclamationToken
			)
				break;
			isAsked = !isAsked;
			node = at = parent;
		}
		const caller = this.p
			.unwrap((call.expression as TS.PropertyAccessExpression).expression)
			.getText();
		if (this.isTest(node))
			return { node, call, v5: `${isAsked ? "" : "!"}${caller}` };
		const v5 = `${caller} ${isAsked ? "!==" : "==="} undefined`;
		return { node, call, v5: this.binds(node.parent) ? `(${v5})` : v5 };
	}

	/** What says nothing about a value: `(a)`, `a!`, `a as T`. */
	private isWrap(node: TS.Node): node is TS.ParenthesizedExpression {
		const { ts } = this.p;
		return (
			ts.isParenthesizedExpression(node) ||
			ts.isAsExpression(node) ||
			ts.isNonNullExpression(node)
		);
	}

	/** Whether what `canActivate` returns is this promise: v4 awaits it. */
	private isReturned(node: TS.Node): boolean {
		const { ts } = this.p;
		const { parent } = node;
		if (ts.isReturnStatement(parent)) {
			let at: TS.Node = parent;
			while (!ts.isFunctionLike(at)) at = at.parent;
			return at === this.method;
		}
		return (
			(this.isWrap(parent) ||
				(ts.isConditionalExpression(parent) &&
					parent.condition !== node) ||
				(ts.isBinaryExpression(parent) &&
					parent.right === node &&
					this.isLogical(parent))) &&
			this.isReturned(parent)
		);
	}

	private isLogical({ operatorToken }: TS.BinaryExpression): boolean {
		const { SyntaxKind } = this.p.ts;
		return (
			operatorToken.kind === SyntaxKind.AmpersandAmpersandToken ||
			operatorToken.kind === SyntaxKind.BarBarToken
		);
	}

	/** Whether only yes or no is asked of a value: in `if ()`, before `?`, after `!`. */
	private isTest(node: TS.Node): boolean {
		const { ts } = this.p;
		const { parent } = node;
		return (
			ts.isIfStatement(parent) ||
			(ts.isConditionalExpression(parent) && parent.condition === node) ||
			(ts.isPrefixUnaryExpression(parent) &&
				parent.operator === ts.SyntaxKind.ExclamationToken) ||
			((ts.isParenthesizedExpression(parent) ||
				(ts.isBinaryExpression(parent) && this.isLogical(parent))) &&
				this.isTest(parent))
		);
	}

	/** Whether what is around it would take part of `a !== undefined`. */
	private binds(parent: TS.Node): boolean {
		const { ts } = this.p;
		return ts.isBinaryExpression(parent)
			? !this.isLogical(parent) &&
					parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken
			: ts.isAsExpression(parent) ||
					ts.isAwaitExpression(parent) ||
					ts.isVoidExpression(parent) ||
					ts.isTypeOfExpression(parent) ||
					(ts.isSatisfiesExpression?.(parent) ?? false);
	}

	// ── What an anonymous caller meets ─────────────────────────────────

	private run(body: TS.Block, isThere: boolean) {
		this.isThere = isThere;
		this.asksThere = this.early = undefined;
		this.answers = [];
		this.values = new Map();
		// The end of the method answers nothing, which refuses.
		this.statement(body);
		return {
			early: this.early as TS.Node | undefined,
			asksThere: this.asksThere as TS.Node | undefined,
			refuses: this.answers.every((answer) => answer === false),
		};
	}

	/** Follow a statement; gives whether the next one is reached. */
	private statement(node: TS.Statement): boolean {
		const { ts } = this.p;
		if (ts.isBlock(node))
			return node.statements.every((one) => this.statement(one));
		if (ts.isIfStatement(node)) {
			const test = this.value(node.expression, true);
			const then = test !== false && this.statement(node.thenStatement);
			const other =
				test !== true &&
				(!node.elseStatement || this.statement(node.elseStatement));
			return then || other;
		}
		if (ts.isReturnStatement(node)) {
			this.answers.push(
				node.expression ? this.value(node.expression) : false,
			);
			return false;
		}
		if (ts.isThrowStatement(node)) {
			this.value(node.expression);
			return false;
		}
		if (ts.isVariableStatement(node)) {
			for (const { name, initializer } of node.declarationList
				.declarations) {
				if (!initializer) continue;
				if (
					ts.isIdentifier(name) &&
					this.callers.has(this.symbol(name)!)
				)
					continue;
				const value = this.value(initializer);
				if (
					ts.isIdentifier(name) &&
					node.declarationList.flags & ts.NodeFlags.Const
				)
					this.values.set(this.symbol(name)!, value);
			}
			return true;
		}
		if (ts.isTryStatement(node)) {
			const { tryBlock, catchClause, finallyBlock } = node;
			const tried = this.statement(tryBlock);
			const caught = !!catchClause && this.statement(catchClause.block);
			const ended = !finallyBlock || this.statement(finallyBlock);
			return (tried || caught) && ended;
		}
		if (ts.isExpressionStatement(node)) {
			this.value(node.expression);
			return true;
		}
		// A loop or a switch: all of it may run.
		this.all(node);
		return true;
	}

	/** Everything below a node, in whatever order. */
	private all(node: TS.Node, isInner = this.p.ts.isFunctionLike(node)): void {
		const { ts } = this.p;
		ts.forEachChild(node, (child) => {
			if (ts.isTypeNode(child)) return;
			if (ts.isReturnStatement(child) && !isInner)
				this.answers.push(undefined);
			if (ts.isExpression(child)) this.value(child);
			else this.all(child, isInner || ts.isFunctionLike(child));
		});
	}

	/** What an expression gives for an anonymous caller, or nothing where that is not known. */
	private value(node: TS.Expression, isTest = false): boolean | undefined {
		const { p } = this;
		const { ts } = p;
		node = p.unwrap(node);
		if (this.isCaller(node)) {
			if (isTest) {
				this.asksThere ??= node;
				return this.isThere;
			}
			this.early ??= node;
			return undefined;
		}
		if (this.questions.some(({ call }) => call === node)) return false;
		if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
		if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
		if (ts.isIdentifier(node)) return this.values.get(this.symbol(node)!);
		if (
			ts.isPrefixUnaryExpression(node) &&
			node.operator === ts.SyntaxKind.ExclamationToken
		) {
			const value = this.value(node.operand, true);
			return value === undefined ? undefined : !value;
		}
		if (ts.isConditionalExpression(node)) {
			const test = this.value(node.condition, true);
			const then =
				test === false ? undefined : this.value(node.whenTrue, isTest);
			const other =
				test === true ? undefined : this.value(node.whenFalse, isTest);
			return test === undefined
				? then === other
					? then
					: undefined
				: test
					? then
					: other;
		}
		if (ts.isBinaryExpression(node)) return this.binary(node, isTest);
		if (ts.isCallExpression(node)) {
			const verdict =
				ts.isPropertyAccessExpression(node.expression) &&
				p.origin(node.expression.expression)?.name === "GuardResult" &&
				node.expression.name.text;
			if (verdict === "allow") return true;
			if (verdict === "deny") return false;
			if (
				/^(Boolean|Promise\.resolve)$/.test(
					node.expression.getText(),
				) &&
				node.arguments.length === 1
			)
				return this.value(
					node.arguments[0],
					node.expression.getText() === "Boolean",
				);
		}
		this.all(node);
		return undefined;
	}

	private binary(
		node: TS.BinaryExpression,
		isTest: boolean,
	): boolean | undefined {
		const { SyntaxKind } = this.p.ts;
		const { left, right, operatorToken } = node;
		const { kind } = operatorToken;
		if (this.isLogical(node)) {
			// The value that the left side alone decides with.
			const ends = kind === SyntaxKind.BarBarToken;
			const first = this.value(left, true);
			if (first === ends) return ends;
			const second = this.value(right, isTest);
			return first === undefined && second !== ends ? undefined : second;
		}
		const isSame =
			kind === SyntaxKind.EqualsEqualsEqualsToken ||
			kind === SyntaxKind.EqualsEqualsToken;
		if (
			!isSame &&
			kind !== SyntaxKind.ExclamationEqualsEqualsToken &&
			kind !== SyntaxKind.ExclamationEqualsToken
		) {
			this.value(left);
			this.value(right);
			return undefined;
		}
		const isNothing = /^(undefined|null)$/.test(right.getText());
		const first = this.value(left, isNothing);
		if (isNothing)
			return this.isCaller(left) ? first !== isSame : undefined;
		const second = this.value(right);
		return first === undefined || second === undefined
			? undefined
			: (first === second) === isSame;
	}

	/** Whether this is the principal: `context.principal`, or a name for it. */
	private isCaller(node: TS.Expression): boolean {
		const { ts } = this.p;
		node = this.p.unwrap(node);
		if (ts.isIdentifier(node)) {
			const symbol = this.symbol(node);
			return !!symbol && this.callers.has(symbol);
		}
		return (
			ts.isPropertyAccessExpression(node) &&
			node.name.text === "principal" &&
			this.context !== undefined &&
			this.symbol(this.p.unwrap(node.expression)) === this.context
		);
	}

	private symbol(node: TS.Node): TS.Symbol | undefined {
		const { ts, checker } = this.p;
		return ts.isShorthandPropertyAssignment(node.parent)
			? checker.getShorthandAssignmentValueSymbol(node.parent)
			: checker.getSymbolAtLocation(node);
	}
}

/** Why `isAuthenticated()` is not known to ask only whether there is a caller. */
export interface Doubt {
	why: string;
	fix: string;
}

const TAKE_AWAY =
	"Or use @RequireAuthentication(), and take the call out of the guard.";

/** What v4's `isAuthenticated()` asks, by the principals that `getUser()` returns. */
export class Provider {
	private known?: { doubt?: Doubt };
	/** Where `getUser()` gives no principal at all: a guard that asks one fails, and v4 refuses. */
	private nothing?: TS.Node;

	constructor(
		private readonly p: Project,
		private readonly classes: Classes,
		private readonly provider: Class | undefined,
	) {}

	/** The reason to leave a guard that asks, if there is one. */
	doubt({ refuses }: CallerReading): Doubt | undefined {
		this.known ??= { doubt: this.read() };
		if (this.known.doubt || refuses || !this.nothing)
			return this.known.doubt;
		return {
			why: `the guard lets an anonymous caller in, but v4 refuses one for whom getUser() gives \`${this.nothing.getText()}\` and no principal`,
			fix: `Return a principal whose isAuthenticated() answers false in its place. ${TAKE_AWAY}`,
		};
	}

	private read(): Doubt | undefined {
		const { p, classes, provider } = this;
		const { ts } = p;
		if (!provider)
			return {
				why: "upgrade does not find the AuthProvider that answers it",
				fix: `Name it in the application's own code: setupAuthorizationForExpress(container, {}, this.Middleware, YourAuthProvider). ${TAKE_AWAY}`,
			};
		const [rule] = authRules(p).rules;
		if (rule) return asksMore(rule.code);
		let isSet: TS.Node | undefined;
		for (const file of p.files)
			if (p.isSource(file))
				p.walk(file, (node) => {
					if (
						ts.isBinaryExpression(node) &&
						node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
						ts.isPropertyAccessExpression(node.left) &&
						node.left.name.text === NAME
					)
						isSet = node;
				});
		if (isSet) return unreadable(isSet);
		const getUser = [provider, ...classes.bases(provider)]
			.map((one) => classes.method(one, "getUser"))
			.find((one) => one !== undefined);
		if (!getUser) return unreadable(provider.name ?? provider);
		return this.returned(getUser, new Set());
	}

	private returned(made: TS.Node, seen: Set<TS.Node>): Doubt | undefined {
		const returns = returnsOf(this.p, made);
		return returns.length === 0
			? unreadable(made)
			: this.each(returns, seen);
	}

	private each(
		values: ReadonlyArray<TS.Expression>,
		seen: Set<TS.Node>,
	): Doubt | undefined {
		for (const value of values) {
			const doubt = this.value(value, seen);
			if (doubt) return doubt;
		}
		return undefined;
	}

	/** Follow a value that `getUser()` returns to where it is made. */
	private value(node: TS.Expression, seen: Set<TS.Node>): Doubt | undefined {
		const { p } = this;
		const { ts } = p;
		node = p.unwrap(node);
		if (seen.has(node)) return undefined;
		seen.add(node);
		if (
			node.kind === ts.SyntaxKind.NullKeyword ||
			node.getText() === "undefined"
		) {
			this.nothing ??= node;
			return undefined;
		}
		if (ts.isConditionalExpression(node))
			return this.each([node.whenTrue, node.whenFalse], seen);
		if (
			ts.isBinaryExpression(node) &&
			(node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
				node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
		)
			return this.each([node.left, node.right], seen);
		if (ts.isObjectLiteralExpression(node)) return this.object(node);
		if (ts.isNewExpression(node)) return this.made(node);
		if (ts.isCallExpression(node)) {
			const { made, isUnread, given } = calleesOf(p, node.expression);
			if (isUnread || given || made.length === 0) return unreadable(node);
			for (const one of made) {
				const doubt = seen.has(one)
					? undefined
					: this.returned(one, seen.add(one));
				if (doubt) return doubt;
			}
			return undefined;
		}
		return this.named(node, seen);
	}

	/** `ANONYMOUS`, `this.anonymous`, or a variable, with each value it is given. */
	private named(node: TS.Expression, seen: Set<TS.Node>): Doubt | undefined {
		const { p } = this;
		const { ts } = p;
		const declared = p.declarationOf(node);
		if (
			!declared ||
			!p.isSource(declared.getSourceFile()) ||
			!(
				(ts.isVariableDeclaration(declared) &&
					ts.isVariableStatement(declared.parent.parent)) ||
				ts.isPropertyDeclaration(declared)
			)
		)
			return unreadable(node);
		const values = declared.initializer ? [declared.initializer] : [];
		for (const file of p.files)
			if (p.isSource(file))
				p.walk(file, (one) => {
					if (
						ts.isBinaryExpression(one) &&
						one.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
						p.declarationOf(one.left) === declared
					)
						values.push(one.right);
				});
		if (values.length === 0) return unreadable(node);
		if (!declared.initializer) this.nothing ??= node;
		return this.each(values, seen);
	}

	private object(node: TS.ObjectLiteralExpression): Doubt | undefined {
		const { p } = this;
		const { ts } = p;
		let member: TS.Node | undefined;
		let details: unknown = UNKNOWN;
		for (const one of node.properties) {
			// What is spread in may bring its own.
			if (ts.isSpreadAssignment(one)) return unreadable(one);
			const name = one.name?.getText();
			if (name === NAME) member = one;
			if (name === "details" && ts.isPropertyAssignment(one))
				details = p.literal(one.initializer);
		}
		return this.member(member, details, node);
	}

	private made(node: TS.NewExpression): Doubt | undefined {
		const { p, classes } = this;
		const { ts } = p;
		const type = p.classOf(node.expression);
		if (!type || classes.unreadBase(type)) return unreadable(node);
		const all = [type, ...classes.bases(type)];
		const members = all.flatMap((one) => [...one.members]);
		const args = (node.arguments ?? []).map((arg) => p.literal(arg));
		// `details = null`, or `constructor(readonly details: User)`.
		const field = members.find(
			(one): one is TS.PropertyDeclaration =>
				ts.isPropertyDeclaration(one) &&
				one.name.getText() === "details",
		);
		return this.member(
			members.find((one) => one.name?.getText() === NAME),
			field?.initializer ? p.literal(field.initializer) : args,
			node,
		);
	}

	private member(
		member: TS.Node | undefined,
		details: unknown,
		of: TS.Node,
	): Doubt | undefined {
		const made = member && madeOf(this.p, member);
		if (!made) return unreadable(member ?? of);
		const { isPlain, always } = presenceOf(this.p, made);
		if (!isPlain) return asksMore(made.getText());
		// A caller with details of their own is refused, or nobody is one.
		return always === false && !isWritten(details, () => true)
			? answersFor(of, "no", "with")
			: always === true && isWritten(details, (value) => !value)
				? answersFor(of, "yes", "without")
				: undefined;
	}
}

/** Whether a value is written out in the code, and every part of it is such a one. */
function isWritten(value: unknown, is: (part: unknown) => boolean): boolean {
	return value === UNKNOWN
		? false
		: typeof value === "object" && value !== null
			? Object.values(value).every((part) => isWritten(part, is))
			: is(value);
}

const asksMore = (code: string): Doubt => ({
	why: `v4's isAuthenticated() asks more than whether there is a caller: \`${short(code, 160)}\``,
	fix: `Ask that in getUser(), and return the anonymous principal for a caller it refuses, so that isAuthenticated() is left with a look at the id, as in Boolean(id). In authenticate(), return undefined for the same caller. ${TAKE_AWAY}`,
});

const answersFor = (at: TS.Node, answer: string, details: string): Doubt => ({
	why: `v4's isAuthenticated() always answers ${answer} for a principal ${details} details of a caller: \`${short(at.getText(), 160)}\``,
	fix: `Have it look at the id, as in Boolean(id), and leave the id out where nobody is signed in. ${TAKE_AWAY}`,
});

const unreadable = (at: TS.Node): Doubt => ({
	why: `upgrade cannot read what isAuthenticated() asks, at \`${short(at.getText(), 160)}\``,
	fix: `Have getUser() return a principal written in the project, as an object or with new, whose isAuthenticated() only looks at the id, as in Boolean(id). ${TAKE_AWAY}`,
});
