/**
 * Whether Express middleware of the project can end a request itself: with a
 * 404, a redirect, an error, or by never calling `next()`. Such a function may
 * keep callers out, whatever status it says it with. One that calls `next()`
 * on every way through, as a logger does, keeps nobody out.
 */

import type TS from "typescript";
import type { Project } from "./project";

/** Whether some way through a handler does not call `next()`. What a package made is not read. */
export function answersItself(
	p: Project,
	handler: TS.Expression,
	seen: ReadonlySet<TS.Node> = new Set(),
): boolean {
	const { ts } = p;
	const node = p.unwrap(handler);
	if (seen.has(node)) return false;
	const all = new Set(seen).add(node);
	const again = (one: TS.Expression) => answersItself(p, one, all);
	if (ts.isArrowFunction(node) || ts.isFunctionExpression(node))
		return !alwaysNext(p, node, seen);
	if (ts.isConditionalExpression(node))
		return again(node.whenTrue) || again(node.whenFalse);
	if (ts.isArrayLiteralExpression(node)) return node.elements.some(again);
	const isMade = ts.isCallExpression(node) || ts.isNewExpression(node);
	const declared = ownOf(p, isMade ? node.expression : node);
	// `asyncHandler(load)` of a package runs what it is given.
	if (!declared)
		return (
			isMade &&
			(node.arguments ?? []).some(
				(arg) => isHandler(p, arg) && again(arg),
			)
		);
	if (seen.has(declared)) return false;
	all.add(declared);
	if (ts.isClassLike(declared)) {
		const use = declared.members.find(
			(one) =>
				ts.isMethodDeclaration(one) && one.name.getText() === "use",
		) as TS.MethodDeclaration | undefined;
		return !use || !alwaysNext(p, use, all);
	}
	if (!isMade) {
		if (ts.isVariableDeclaration(declared) || isField(p, declared))
			return declared.initializer ? again(declared.initializer) : true;
		return !ts.isFunctionLike(declared) || !alwaysNext(p, declared, all);
	}
	// A function that makes the middleware: `tenant({ … })`.
	const factory =
		ts.isVariableDeclaration(declared) && declared.initializer
			? p.unwrap(declared.initializer)
			: declared;
	if (!ts.isFunctionLike(factory)) return true;
	const { body, parameters } = factory as TS.FunctionLikeDeclaration;
	if (!body) return true;
	const made: Array<TS.Expression> = [];
	if (!ts.isBlock(body)) made.push(body as TS.Expression);
	else
		p.walk(body, (one) => {
			if (ts.isFunctionLike(one)) return false;
			if (ts.isReturnStatement(one) && one.expression)
				made.push(one.expression);
			return true;
		});
	return (
		made.length === 0 ||
		made.some((one) => {
			// `unless(login)` gives back what it was given.
			const index = parameters.findIndex(
				({ name }) => name.getText() === p.unwrap(one).getText(),
			);
			const arg = node.arguments?.[index];
			return arg ? again(arg) : again(one);
		})
	);
}

function isField(
	p: Project,
	node: TS.Node,
): node is TS.PropertyDeclaration | TS.PropertyAssignment {
	return p.ts.isPropertyDeclaration(node) || p.ts.isPropertyAssignment(node);
}

/** Where the project declares a name, and not a package or its types. */
function ownOf(p: Project, name: TS.Expression): TS.Declaration | undefined {
	const declared = p.declarationOf(name);
	return declared &&
		p.files.includes(declared.getSourceFile()) &&
		!declared.getSourceFile().isDeclarationFile
		? declared
		: undefined;
}

/** Whether a value looks like `(req, res, next) => …`. */
function isHandler(p: Project, node: TS.Expression): boolean {
	return p.checker
		.getTypeAtLocation(node)
		.getCallSignatures()
		.some(({ parameters }) => parameters.length === 3);
}

/** Whether every way through a function calls the `next` it is given at `at`. */
function alwaysNext(
	p: Project,
	made: TS.SignatureDeclaration,
	seen: ReadonlySet<TS.Node>,
	at = 2,
): boolean {
	const { ts, checker } = p;
	const { body, parameters } = made as TS.FunctionLikeDeclaration;
	// (error, req, res, next) runs after something refused already.
	if (parameters.length === 4 && at === 2) return true;
	const name = parameters[at]?.name;
	if (!body || !name || !ts.isIdentifier(name)) return false;
	const next = checker.getSymbolAtLocation(name);
	const isNext = (node: TS.Node): boolean =>
		ts.isIdentifier(node) && checker.getSymbolAtLocation(node) === next;

	/** Whether evaluating this calls `next()` for certain. */
	const calls = (node: TS.Node | undefined): boolean => {
		if (!node || ts.isTypeNode(node) || ts.isFunctionLike(node))
			return false;
		if (ts.isConditionalExpression(node))
			return (
				calls(node.condition) ||
				(calls(node.whenTrue) && calls(node.whenFalse))
			);
		if (
			ts.isBinaryExpression(node) &&
			[
				ts.SyntaxKind.AmpersandAmpersandToken,
				ts.SyntaxKind.BarBarToken,
				ts.SyntaxKind.QuestionQuestionToken,
			].includes(node.operatorToken.kind)
		)
			return calls(node.left);
		if (ts.isCallExpression(node)) {
			const { expression: callee, arguments: args } = node;
			// next(error) refuses.
			if (isNext(callee))
				return args.length === 0 || args[0].getText() === "undefined";
			const method = ts.isPropertyAccessExpression(callee)
				? callee.name.text
				: undefined;
			if (method !== "catch" && args.some((one) => handsOn(node, one)))
				return true;
		}
		return (
			ts.forEachChild(node, (child) => calls(child) || undefined) ?? false
		);
	};
	/** `audit(req, res, next)`, `load(req, () => next())`, `setTimeout(next, 10)`. */
	const handsOn = (call: TS.CallExpression, arg: TS.Expression): boolean => {
		const value = p.unwrap(arg);
		if (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
			return passes(value.body);
		if (!isNext(value)) return false;
		const declared = ownOf(p, call.expression);
		if (!declared) return true;
		const other =
			ts.isVariableDeclaration(declared) && declared.initializer
				? p.unwrap(declared.initializer)
				: declared;
		return (
			ts.isFunctionLike(other) &&
			!seen.has(other) &&
			alwaysNext(
				p,
				other,
				new Set(seen).add(made).add(other),
				call.arguments.indexOf(arg),
			)
		);
	};

	/** Whether some way out of what is read here has not called it. */
	let isLeft = false;
	/** Reads a statement. Gives whether `next()` was called once it is done, or nothing if it never gets past it. */
	const after = (
		node: TS.Statement | undefined,
		called: boolean,
	): boolean | undefined => {
		if (!node) return called;
		if (ts.isBlock(node)) return through(node.statements, called);
		if (ts.isReturnStatement(node) || ts.isThrowStatement(node)) {
			if (!called && !calls(node.expression)) isLeft = true;
			return undefined;
		}
		if (ts.isIfStatement(node)) {
			const before = called || calls(node.expression);
			return joined(
				after(node.thenStatement, before),
				after(node.elseStatement, before),
			);
		}
		if (ts.isTryStatement(node)) {
			// With `finally { next(); }` no way out goes without.
			const wasLeft = isLeft;
			const tried = after(node.tryBlock, called);
			const caught =
				node.catchClause && after(node.catchClause.block, called);
			const last = node.catchClause ? joined(tried, caught) : tried;
			if (!node.finallyBlock) return last;
			const done = after(node.finallyBlock, false);
			if (done) isLeft = wasLeft;
			return done === undefined || last === undefined
				? undefined
				: done || last;
		}
		if (ts.isSwitchStatement(node)) {
			const before = called || calls(node.expression);
			const { clauses } = node.caseBlock;
			let end: boolean | undefined = clauses.some(ts.isDefaultClause)
				? undefined
				: before;
			for (const [index, clause] of clauses.entries()) {
				const isLast = index === clauses.length - 1;
				const own = through(clause.statements, before);
				const breaks = clause.statements.some(ts.isBreakStatement);
				if (clause.statements.length > 0 && (breaks || isLast))
					end = joined(end, own);
			}
			return end;
		}
		if (ts.isIterationStatement(node, false)) {
			// It may run no time at all.
			after(node.statement, called);
			return called;
		}
		if (ts.isLabeledStatement(node)) return after(node.statement, called);
		if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node))
			return called;
		return called || calls(node);
	};
	const joined = (
		one: boolean | undefined,
		other: boolean | undefined,
	): boolean | undefined =>
		one === undefined ? other : other === undefined ? one : one && other;
	const through = (
		statements: ReadonlyArray<TS.Statement>,
		called: boolean,
	): boolean | undefined => {
		let now: boolean | undefined = called;
		for (const statement of statements) {
			if (
				ts.isBreakStatement(statement) ||
				ts.isContinueStatement(statement)
			)
				return now;
			now = after(statement, now);
			if (now === undefined) return undefined;
		}
		return now;
	};
	/** Whether every way through a body calls it. */
	const passes = (code: TS.Node): boolean => {
		if (!ts.isBlock(code)) return calls(code);
		const outer = isLeft;
		isLeft = false;
		const end = through(code.statements, false);
		const isDone = !isLeft && end !== false;
		isLeft = outer;
		return isDone;
	};
	return passes(body);
}
