/**
 * What an interceptor of v4 does to the answer once it runs in v5.
 *
 * v4 sends the handler's answer itself: it drops what `intercept()` returns
 * or throws after `next.handle()`, and never gives it the handler's error. v5
 * sends what `intercept()` gives. The answers are the same where every path
 * calls the handler once, returns its value, and lets its error through.
 */

import type TS from "typescript";
import type { Project } from "./project";

export interface Difference {
	node: TS.Node;
	/** What follows "TimingInterceptor.intercept ". */
	message: string;
	fix: string;
}

export interface InterceptReading {
	/** What would change the answer, by its place in the code. */
	differences: Array<Difference>;
	/** A `catch` that will get the handler's error and lets it through. */
	catches?: TS.Node;
	/** It throws before the handler is called, so it answers by itself. */
	refuses: boolean;
}

/** Whether the handler was called on a path: one bit for no, one for yes. */
const NO = 1;
const YES = 2;

interface Try {
	/** Whether the handler was called where the `try` can throw. */
	called: number;
	/** Whether the handler's error gets here. */
	isReached: boolean;
}

/** A `catch` that gets the handler's error. */
interface Caught {
	clause: TS.CatchClause;
	binding?: TS.Symbol;
	/** How many loops and switches are around it. */
	depth: number;
}

/** A loop, a switch or a label, which `break` and `continue` lead to. */
interface Target {
	label?: string;
	isLoop: boolean;
	broken: number;
	continued: number;
}

const RETURN_IT =
	"Return it unchanged, as in const result = await next.handle(); return result. Shape the answer in the handler.";
const CALL_ONCE =
	"Call it once, in intercept() itself: const result = await next.handle(); return result.";

/** Methods that change the array they are called on. */
const CHANGES_ARRAY =
	/^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/;

export function readIntercept(
	p: Project,
	method: TS.MethodDeclaration,
): InterceptReading {
	return new Intercept(p, method).read();
}

class Intercept {
	private readonly found = new Map<TS.Node, Difference>();
	private readonly next: TS.Symbol | undefined;
	/** Names of the promise that `next.handle()` gives, before it is awaited. */
	private readonly pending = new Set<TS.Symbol>();
	private readonly tries: Array<Try> = [];
	private readonly caught: Array<Caught> = [];
	/** The `try`s with a `finally` around this place: whether the handler was called in them. */
	private readonly finals: Array<{ called: number }> = [];
	/** The `finally` blocks around this place: the loops around each, and whether the handler was called before it. */
	private readonly inFinally: Array<{ depth: number; called: number }> = [];
	private readonly targets: Array<Target> = [];
	private catches: TS.Node | undefined;
	private refuses = false;
	/** The first call that may be a second one. */
	private again: TS.Node | undefined;

	constructor(
		private readonly p: Project,
		private readonly method: TS.MethodDeclaration,
	) {
		const next = method.parameters[1]?.name;
		this.next = next && this.symbol(next);
	}

	read(): InterceptReading {
		const { p, method } = this;
		const body = method.body!;
		// A name for the promise may get another name.
		for (let size = -1; size < this.pending.size;) {
			size = this.pending.size;
			p.walk(body, (node) => this.name(node));
		}
		const end = this.statement(body, NO);
		if (end !== 0) {
			let returns = false;
			p.walk(body, (node) => {
				if (p.ts.isFunctionLike(node)) return false;
				returns ||= p.ts.isReturnStatement(node);
				return true;
			});
			this.differs(
				method,
				`does not return what next.handle() gives${returns ? " on every path" : ""}. v4 ignores that and sends the handler's value; v5 sends what intercept() returns.`,
				RETURN_IT,
			);
		}
		p.walk(body, (node) => this.write(node));
		return {
			differences: [...this.found.values()].sort(
				(a, b) => a.node.getStart() - b.node.getStart(),
			),
			catches: this.catches,
			refuses: this.refuses,
		};
	}

	private differs(node: TS.Node, message: string, fix: string): void {
		if (!this.found.has(node)) this.found.set(node, { node, message, fix });
	}

	// ── Paths ──────────────────────────────────────────────────────────

	/** Follow a statement. Gives what holds after it, or 0 where nothing follows. */
	private statement(node: TS.Statement, called: number): number {
		const { ts } = this.p;
		if (called === 0) return 0;
		this.mayThrow(called);
		if (ts.isBlock(node)) return this.list(node.statements, called);
		if (ts.isReturnStatement(node)) {
			this.expression(node.expression, called);
			this.returned(node);
			return 0;
		}
		if (ts.isThrowStatement(node)) {
			this.thrown(node, this.expression(node.expression, called));
			return 0;
		}
		if (ts.isIfStatement(node)) {
			const after = this.expression(node.expression, called);
			return (
				this.statement(node.thenStatement, after) |
				(node.elseStatement
					? this.statement(node.elseStatement, after)
					: after)
			);
		}
		if (ts.isTryStatement(node)) return this.attempt(node, called);
		if (ts.isIterationStatement(node, false))
			return this.loop(node, called);
		if (ts.isSwitchStatement(node)) {
			const start = this.expression(node.expression, called);
			const target = this.enter(false, node);
			let after = 0;
			let hasDefault = false;
			for (const clause of node.caseBlock.clauses) {
				if (ts.isDefaultClause(clause)) hasDefault = true;
				else this.expression(clause.expression, start);
				after = this.list(clause.statements, start | after);
			}
			this.targets.pop();
			return after | target.broken | (hasDefault ? 0 : start);
		}
		if (ts.isLabeledStatement(node)) {
			// A loop takes its label itself.
			if (ts.isIterationStatement(node.statement, false))
				return this.statement(node.statement, called);
			const target = this.enter(false, node.statement);
			const after = this.statement(node.statement, called);
			this.targets.pop();
			return after | target.broken;
		}
		if (ts.isBreakOrContinueStatement(node)) {
			this.jump(node, called);
			return 0;
		}
		return this.expression(node, called);
	}

	private list(
		statements: ReadonlyArray<TS.Statement>,
		called: number,
	): number {
		for (const one of statements) called = this.statement(one, called);
		return called;
	}

	private attempt(node: TS.TryStatement, called: number): number {
		const { tryBlock, catchClause, finallyBlock } = node;
		const inside = { called };
		if (finallyBlock) this.finals.push(inside);
		const attempt: Try = { called, isReached: false };
		if (catchClause) this.tries.push(attempt);
		let after = this.statement(tryBlock, called);
		if (catchClause) {
			this.tries.pop();
			after |= this.handler(catchClause, attempt);
		}
		if (!finallyBlock) return after;
		this.finals.pop();
		this.inFinally.push({
			depth: this.targets.length,
			called: inside.called,
		});
		const ended = this.statement(finallyBlock, inside.called);
		this.inFinally.pop();
		if (after === 0 || ended === 0) return 0;
		return ended === inside.called ? after : ended;
	}

	private handler(clause: TS.CatchClause, attempt: Try): number {
		if (!attempt.isReached)
			return this.statement(clause.block, attempt.called);
		const name = clause.variableDeclaration?.name;
		const binding =
			name && this.p.ts.isIdentifier(name)
				? this.symbol(name)
				: undefined;
		this.caught.push({ clause, binding, depth: this.targets.length });
		const after = this.statement(clause.block, attempt.called);
		if (after !== 0) this.keepsError(clause);
		this.caught.pop();
		if (binding) this.changedError(clause, binding);
		if (!this.found.has(clause)) this.catches ??= clause;
		return 0;
	}

	private loop(node: TS.IterationStatement, called: number): number {
		const { ts } = this.p;
		const isOver = !ts.isForInStatement(node) && !ts.isForOfStatement(node);
		if (ts.isForStatement(node))
			called = this.expression(node.initializer, called);
		else if (!isOver)
			called = this.expression(
				(node as TS.ForOfStatement).expression,
				called,
			);
		const test = ts.isForStatement(node)
			? node.condition
			: isOver
				? (node as TS.WhileStatement).expression
				: undefined;
		const isEndless =
			isOver && (!test || test.kind === ts.SyntaxKind.TrueKeyword);
		const target = this.enter(true, node);
		let after = 0;
		let start = called;
		// The second round starts with what the first one leaves.
		for (let round = 0; round < 2; round++) {
			if (!ts.isDoStatement(node)) {
				start = this.expression(test, start);
				if (!isEndless) after |= start;
			}
			let end = this.statement(node.statement, start) | target.continued;
			if (ts.isDoStatement(node)) {
				end = this.expression(test, end);
				if (!isEndless) after |= end;
			} else if (ts.isForStatement(node))
				end = this.expression(node.incrementor, end);
			if (!isEndless && !ts.isDoStatement(node)) after |= end;
			start |= end;
		}
		this.targets.pop();
		return after | target.broken;
	}

	private enter(isLoop: boolean, node: TS.Statement): Target {
		const { parent } = node;
		const target: Target = {
			label: this.p.ts.isLabeledStatement(parent)
				? parent.label.text
				: undefined,
			isLoop,
			broken: 0,
			continued: 0,
		};
		this.targets.push(target);
		return target;
	}

	private jump(node: TS.BreakOrContinueStatement, called: number): void {
		const { ts } = this.p;
		const isBreak = ts.isBreakStatement(node);
		let to = this.targets.length - 1;
		while (
			to >= 0 &&
			(node.label
				? this.targets[to].label !== node.label.text
				: !isBreak && !this.targets[to].isLoop)
		)
			to--;
		if (to < 0) return;
		const caught = this.caught[this.caught.length - 1];
		if (caught && to < caught.depth) {
			this.keepsError(caught.clause);
			return;
		}
		if (to < (this.inFinally[this.inFinally.length - 1]?.depth ?? 0))
			this.leavesFinally(node);
		this.targets[to][isBreak ? "broken" : "continued"] |= called;
	}

	private returned(node: TS.ReturnStatement): void {
		const caught = this.caught[this.caught.length - 1];
		if (caught) return this.keepsError(caught.clause);
		if (!node.expression || !this.isHandled(this.value(node.expression)))
			return this.differs(
				node,
				"returns something other than what next.handle() gives. v4 ignores that and sends the handler's value; v5 sends what intercept() returns.",
				RETURN_IT,
			);
		if (this.inFinally.length > 0) this.leavesFinally(node);
	}

	private thrown(node: TS.ThrowStatement, called: number): void {
		const value = this.value(node.expression);
		const symbol = this.p.ts.isIdentifier(value)
			? this.symbol(value)
			: undefined;
		const caught = this.caught[this.caught.length - 1];
		if (this.caught.some(({ binding }) => binding && binding === symbol)) {
			// It is the handler's error still, for a `catch` further out.
			const outer = this.tries[this.tries.length - 1];
			if (outer) outer.isReached = true;
		} else if (caught) this.keepsError(caught.clause);
		else if (called === NO) this.refuses = true;
		else if (called & YES)
			this.differs(
				node,
				"throws after next.handle(). v4 has sent the handler's answer by then and drops the error; v5 sends the error.",
				"Throw before next.handle(), or in the handler. If the caller should get the handler's answer, take the throw out.",
			);
	}

	private leavesFinally(node: TS.Node): void {
		if (this.inFinally.some(({ called }) => called & YES))
			this.differs(
				node,
				`leaves its finally block with \`${node.getText().split(/[\s;]/)[0]}\`. That drops the handler's error, which v5 gives it and v4 does not.`,
				"Take it out of the finally block, and return what next.handle() gives in the try.",
			);
	}

	private keepsError(clause: TS.CatchClause): void {
		this.differs(
			clause,
			"catches errors and does not throw the same error again on every path. v4 never gave it the handler's and sent them itself; v5 gives it them, and the caller would get another answer.",
			"In the catch, do your work, then throw error: catch (error) { …; throw error; }. Give an error of your own code a try of its own, without next.handle() in it.",
		);
	}

	// ── Expressions ────────────────────────────────────────────────────

	/** Follow what a node evaluates, in the order of the code. */
	private expression(node: TS.Node | undefined, called: number): number {
		const { ts } = this.p;
		if (!node || called === 0 || ts.isTypeNode(node)) return called;
		if (ts.isFunctionLike(node) || ts.isClassLike(node)) {
			this.p.walk(node, (child) => {
				if (this.isHandle(child))
					this.differs(
						child,
						"calls next.handle() inside another function, so upgrade does not know when and how often it runs.",
						CALL_ONCE,
					);
			});
			return called;
		}
		if (ts.isConditionalExpression(node)) {
			const after = this.expression(node.condition, called);
			return (
				this.expression(node.whenTrue, after) |
				this.expression(node.whenFalse, after)
			);
		}
		if (
			ts.isBinaryExpression(node) &&
			/^(&&|\|\||\?\?)=?$/.test(node.operatorToken.getText())
		) {
			const after = this.expression(node.left, called);
			return after | this.expression(node.right, after);
		}
		if (this.isHandled(node)) {
			for (const one of (node as TS.CallExpression).arguments)
				called = this.expression(one, called);
			this.called(node, called);
			this.awaited(node as TS.Expression);
			return YES;
		}
		if (this.isHandle(node))
			this.differs(
				node,
				"uses `next.handle` without calling it there, so upgrade does not know when and how often it runs.",
				CALL_ONCE,
			);
		if (ts.isIdentifier(node) && this.isPending(node)) this.awaited(node);
		ts.forEachChild(node, (child) => {
			called = this.expression(child, called);
		});
		return called;
	}

	private called(node: TS.Node, before: number): void {
		for (const one of this.finals) one.called |= YES;
		if (!(before & YES)) return;
		const caught = this.caught[this.caught.length - 1];
		if (caught)
			this.differs(
				caught.clause,
				"calls next.handle() again in its catch. v4 never gave it the handler's errors; v5 gives it them, and the handler would run twice.",
				"In the catch, do your work, then throw error: catch (error) { …; throw error; }. Give an error of your own code a try of its own, without next.handle() in it.",
			);
		else
			this.differs(
				(this.again ??= node),
				"calls next.handle() more than once. v4 runs the handler each time and sends its first answer; v5 sends what intercept() returns, and an error of the first run ends it.",
				CALL_ONCE,
			);
	}

	/** Note the handler's error at a place that waits for it, or may. */
	private awaited(node: TS.Expression): void {
		const { ts } = this.p;
		let outer: TS.Node = node;
		while (
			ts.isParenthesizedExpression(outer.parent) ||
			ts.isAsExpression(outer.parent) ||
			ts.isNonNullExpression(outer.parent) ||
			(ts.isConditionalExpression(outer.parent) &&
				outer.parent.condition !== outer)
		)
			outer = outer.parent;
		const { parent } = outer;
		if (
			ts.isReturnStatement(parent) ||
			ts.isExpressionStatement(parent) ||
			ts.isVariableDeclaration(parent) ||
			(ts.isBinaryExpression(parent) &&
				parent.operatorToken.kind === ts.SyntaxKind.EqualsToken)
		)
			return;
		// `promise.catch(log)`: a catch in other words.
		if (
			ts.isPropertyAccessExpression(parent) &&
			ts.isCallExpression(parent.parent) &&
			(parent.name.text === "catch" ||
				(parent.name.text === "then" &&
					parent.parent.arguments.length > 1))
		)
			this.catches ??= parent.parent;
		this.mayThrow(YES);
		const attempt = this.tries[this.tries.length - 1];
		if (attempt) attempt.isReached = true;
	}

	private mayThrow(called: number): void {
		for (const one of this.finals) one.called |= called;
		const attempt = this.tries[this.tries.length - 1];
		if (attempt) attempt.called |= called;
	}

	// ── Names and values ───────────────────────────────────────────────

	private symbol(node: TS.Node): TS.Symbol | undefined {
		const { ts, checker } = this.p;
		return node.parent && ts.isShorthandPropertyAssignment(node.parent)
			? checker.getShorthandAssignmentValueSymbol(node.parent)
			: checker.getSymbolAtLocation(node);
	}

	/** `next.handle`. */
	private isHandle(node: TS.Node): boolean {
		const { ts } = this.p;
		return (
			ts.isPropertyAccessExpression(node) &&
			node.name.text === "handle" &&
			this.next !== undefined &&
			this.symbol(this.p.unwrap(node.expression)) === this.next
		);
	}

	/** `next.handle()`. */
	private isHandled(node: TS.Node): boolean {
		return (
			this.p.ts.isCallExpression(node) && this.isHandle(node.expression)
		);
	}

	private isPending(node: TS.Node): boolean {
		const symbol = this.symbol(node);
		return symbol !== undefined && this.pending.has(symbol);
	}

	/** Learn a name of the promise: `const running = next.handle()`. */
	private name(node: TS.Node): void {
		const { ts } = this.p;
		const [name, value] = ts.isVariableDeclaration(node)
			? [node.name, node.initializer]
			: ts.isBinaryExpression(node) &&
				  node.operatorToken.kind === ts.SyntaxKind.EqualsToken
				? [node.left, node.right]
				: [];
		if (!name || !value || !ts.isIdentifier(name)) return;
		const holds = (one: TS.Expression): boolean => {
			while (
				ts.isParenthesizedExpression(one) ||
				ts.isAsExpression(one) ||
				ts.isNonNullExpression(one)
			)
				one = one.expression;
			if (ts.isConditionalExpression(one))
				return holds(one.whenTrue) || holds(one.whenFalse);
			return (
				this.isHandled(one) ||
				(ts.isIdentifier(one) && this.isPending(one))
			);
		};
		const symbol = holds(value) && this.symbol(name);
		if (symbol) this.pending.add(symbol);
	}

	/** What a node changes: the target of an assignment, of `delete` and the like. */
	private target(node: TS.Node): TS.Expression | undefined {
		const { ts } = this.p;
		const { SyntaxKind } = ts;
		if (
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind >= SyntaxKind.FirstAssignment &&
			node.operatorToken.kind <= SyntaxKind.LastAssignment
		)
			return node.left;
		if (
			(ts.isPrefixUnaryExpression(node) ||
				ts.isPostfixUnaryExpression(node)) &&
			(node.operator === SyntaxKind.PlusPlusToken ||
				node.operator === SyntaxKind.MinusMinusToken)
		)
			return node.operand;
		if (ts.isDeleteExpression(node)) return node.expression;
		if (
			!ts.isCallExpression(node) ||
			!ts.isPropertyAccessExpression(node.expression)
		)
			return undefined;
		const { expression, name } = node.expression;
		return expression.getText() === "Object" &&
			/^(assign|defineProperty|setPrototypeOf)$/.test(name.text)
			? node.arguments[0]
			: undefined;
	}

	/** What a name stands for, through other names: `const known = error as Error`. */
	private value(node: TS.Expression): TS.Expression {
		for (let hops = 0; hops < 20; hops++) {
			const value = this.p.valueOf(node);
			if (value === node) break;
			node = value;
		}
		return node;
	}

	/** The call or the name that a value is a part of. */
	private root(node: TS.Expression, hops = 0): TS.Expression {
		const { p } = this;
		const { ts } = p;
		node = this.value(node);
		if (hops > 20) return node;
		// `result?.items ?? []`
		if (
			ts.isBinaryExpression(node) &&
			/^(\?\?|\|\|)$/.test(node.operatorToken.getText())
		)
			return this.root(node.left, hops + 1);
		if (
			ts.isPropertyAccessExpression(node) ||
			ts.isElementAccessExpression(node)
		)
			return this.root(node.expression, hops + 1);
		if (!ts.isIdentifier(node)) return node;
		// `const { items } = result` and `for (const item of result)`.
		let from: TS.Node | undefined = p.declarationOf(node);
		while (from && ts.isBindingElement(from)) from = from.parent.parent;
		if (!from || !ts.isVariableDeclaration(from)) return node;
		const each = from.parent.parent;
		const value = ts.isForOfStatement(each)
			? each.expression
			: from.name !== p.declarationOf(node) && !ts.isIdentifier(from.name)
				? from.initializer
				: undefined;
		return value ? this.root(value, hops + 1) : node;
	}

	/** v4 has sent the value by the time an interceptor gets it. */
	private write(node: TS.Node): void {
		const { ts } = this.p;
		const target = this.target(node);
		const changed =
			target &&
			(ts.isPropertyAccessExpression(target) ||
				ts.isElementAccessExpression(target) ||
				ts.isCallExpression(node))
				? target
				: ts.isCallExpression(node) &&
					  ts.isPropertyAccessExpression(node.expression) &&
					  CHANGES_ARRAY.test(node.expression.name.text)
					? node.expression.expression
					: undefined;
		if (!changed || !this.isHandled(this.root(changed))) return;
		const code = node.getText().replace(/\s+/g, " ");
		this.differs(
			node,
			`changes what next.handle() gives: \`${code.length > 60 ? `${code.slice(0, 59)}…` : code}\`. v4 has sent it by then, so the caller never got the change; v5 sends it.`,
			"To keep v4's answer, change a copy. Else shape the answer in the handler.",
		);
	}

	/** The error that is thrown again must be the one that was caught, as it was. */
	private changedError(clause: TS.CatchClause, binding: TS.Symbol): void {
		const { p } = this;
		const { ts } = p;
		const isError = (node: TS.Expression): boolean =>
			ts.isIdentifier(node) && this.symbol(node) === binding;
		p.walk(clause.block, (node) => {
			const target = this.target(node);
			if (!target) return;
			let isChanged = isError(this.root(target));
			if (
				ts.isArrayLiteralExpression(target) ||
				ts.isObjectLiteralExpression(target)
			)
				p.walk(target, (child) => {
					isChanged ||= ts.isIdentifier(child) && isError(child);
				});
			if (isChanged) this.keepsError(clause);
		});
	}
}
