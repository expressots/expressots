/**
 * Whether Express middleware of the project can end a request without passing
 * it on: with a 404, a redirect, an error, in itself or in what it calls, or by
 * never calling `next()`. Such a function may keep callers out, whatever status
 * it says it with. One that hands every request to `next()`, as a logger does,
 * keeps nobody out.
 */

import type TS from "typescript";
import { isFromPackage, ownOf, packageOf, returnsOf } from "./callees";
import { OPEN_PACKAGES } from "./names";
import type { Project } from "./project";
import { sendsIn } from "./sends";
import { throwsIn } from "./throws";

/** Lists of handlers, made from others. */
const LISTS = /^(bind|concat|filter|flat|reverse|slice)$/;

/** Whether some way through a handler ends the request. What cannot be read counts, and so does what a package made, but for those that ask nobody who they are. */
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
	if (ts.isSpreadElement(node)) return again(node.expression);
	if (ts.isBinaryExpression(node))
		return (
			(node.operatorToken.kind !==
				ts.SyntaxKind.AmpersandAmpersandToken &&
				again(node.left)) ||
			again(node.right)
		);
	// `isOn ? gate : undefined`
	if (/^(undefined|null|false)$/.test(node.getText())) return false;
	const isMade = ts.isCallExpression(node) || ts.isNewExpression(node);
	const declared = ownOf(p, isMade ? node.expression : node);
	if (!declared) {
		const callee = isMade ? p.unwrap(node.expression) : node;
		if (
			isMade &&
			ts.isPropertyAccessExpression(callee) &&
			LISTS.test(callee.name.text)
		)
			return [callee.expression, ...(node.arguments ?? [])].some(
				(one) =>
					(one === callee.expression || isHandler(p, one)) &&
					again(one),
			);
		if (
			!isFromPackage(p, node) ||
			!OPEN_PACKAGES.has(packageOf(p, node) ?? "")
		)
			return true;
		// `asyncHandler(load)` of a package runs what it is given.
		return (
			isMade &&
			(node.arguments ?? []).some(
				(arg) => isHandler(p, arg) && again(arg),
			)
		);
	}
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
			return (
				!declared.initializer ||
				again(declared.initializer) ||
				givenTo(p, declared).some(again)
			);
		if (ts.isExportAssignment(declared)) return again(declared.expression);
		return !ts.isFunctionLike(declared) || !alwaysNext(p, declared, all);
	}
	// A function that makes the middleware: `tenant({ … })`.
	const factory = p.madeBy(declared);
	if (!ts.isFunctionLike(factory)) return true;
	const { parameters } = factory as TS.FunctionLikeDeclaration;
	const made = returnsOf(p, factory);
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

/** What the project gives to the router in a variable: `router.use(gate)`. */
function givenTo(p: Project, held: TS.Declaration): Array<TS.Expression> {
	const { ts, checker } = p;
	const { initializer } = held as TS.VariableDeclaration;
	const made = initializer && p.unwrap(initializer);
	if (!made || !(ts.isCallExpression(made) || ts.isNewExpression(made)))
		return [];
	const given: Array<TS.Expression> = [];
	for (const file of p.files)
		if (!file.isDeclarationFile)
			p.walk(file, (node) => {
				if (ts.isCallExpression(node) && isOn(p, node.expression, held))
					given.push(
						...node.arguments.filter((arg) => {
							const type = checker.getTypeAtLocation(arg);
							return (
								ts.isArrayLiteralExpression(arg) ||
								(type.flags & ts.TypeFlags.Any) !== 0 ||
								type.getCallSignatures().length > 0
							);
						}),
					);
				return true;
			});
	return given;
}

/** `router.use`, `router.route("/a").get` */
function isOn(p: Project, node: TS.Expression, held: TS.Declaration): boolean {
	const { ts } = p;
	if (!ts.isPropertyAccessExpression(node)) return false;
	const on = p.unwrap(node.expression);
	return ts.isCallExpression(on)
		? isOn(p, on.expression, held)
		: p.declarationOf(on) === held;
}

/** Whether a value looks like `(req, res, next) => …`. */
function isHandler(p: Project, node: TS.Expression): boolean {
	return p.checker
		.getTypeAtLocation(node)
		.getCallSignatures()
		.some(({ parameters }) => parameters.length === 3);
}

/** Whether a function calls the `next` it is given at `at` on every way through, and sends nothing itself. */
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

	const [req, res] = at === 2 ? parameters.map((one) => one.name) : [];
	/** Whether code names `next`. What it does with it is read by `calls`. */
	const hasNext = (node: TS.Node): boolean =>
		isNext(node) ||
		(ts.forEachChild(node, (one) => hasNext(one) || undefined) ?? false);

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
			// `(async () => { …; next(); })()`
			const here = p.unwrap(callee);
			if (ts.isArrowFunction(here) || ts.isFunctionExpression(here)) {
				const isPassed = passes(here.body);
				isLater ||= isPassed;
				if (isPassed) return true;
			}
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
		if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) {
			const isPassed = passes(value.body);
			isLater ||= isPassed;
			return isPassed;
		}
		if (!isNext(value)) return false;
		const known = handed.get(call);
		if (known !== undefined) return known;
		const isPassed = passesNext(call, arg);
		handed.set(call, isPassed);
		isLater ||= isPassed;
		return isPassed;
	};
	const handed = new Map<TS.Node, boolean>();
	const passesNext = (call: TS.CallExpression, arg: TS.Expression) => {
		const declared = ownOf(p, call.expression);
		// `doorman()(req, res, next)` is middleware too.
		if (!declared)
			return !(
				at === 2 &&
				call.arguments.length === 3 &&
				call.arguments[2] === arg &&
				answersItself(p, call.expression, new Set(seen).add(made))
			);
		const other = p.madeBy(declared);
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
	/** Whether the response is sent, or the connection closed, on some way. */
	let isSent = false;
	/** Whether something else calls `next()`, which may be after what follows. */
	let isLater = false;
	/** Whether a `catch` is around what is read here. */
	let isCaught = false;
	/** Reads what code does besides calling `next()`: an error leaves, and so does an answer. */
	const look = (node: TS.Node | undefined, called: boolean): void => {
		if (!node) return;
		isSent ||= sendsIn(p, node, { req, res, within: made });
		if (isLeft || isCaught || (called && !isLater)) return;
		isLeft = !!throwsIn(p, node, {
			within: made,
			isRead: (one) =>
				(ts.isFunctionLike(one) && hasNext(one)) ||
				(ts.isCallExpression(one) &&
					!/\.(catch|then)$/.test(one.expression.getText()) &&
					one.arguments.some(
						(arg) => isNext(p.unwrap(arg)) && handsOn(one, arg),
					)),
			// It is over in `.catch(() => undefined)`, unless next() was to come before.
			ends: (handler, tried) => {
				const value = p.unwrap(handler);
				return hasNext(value)
					? ts.isFunctionLike(value) &&
							passes((value as TS.ArrowFunction).body)
					: !hasNext(tried);
			},
		});
	};
	/** Reads a statement. Gives whether `next()` was called once it is done, or nothing if it never gets past it. */
	const after = (
		node: TS.Statement | undefined,
		called: boolean,
	): boolean | undefined => {
		if (!node) return called;
		if (ts.isBlock(node)) return through(node.statements, called);
		if (ts.isReturnStatement(node) || ts.isThrowStatement(node)) {
			look(node.expression, called);
			const isThrown = ts.isThrowStatement(node);
			if (!called && !(isThrown ? isCaught : calls(node.expression)))
				isLeft = true;
			return undefined;
		}
		if (ts.isIfStatement(node)) {
			look(node.expression, called);
			const before = called || calls(node.expression);
			return joined(
				after(node.thenStatement, before),
				after(node.elseStatement, before),
			);
		}
		if (ts.isTryStatement(node)) {
			// With `finally { next(); }` no way out goes without.
			const wasLeft = isLeft;
			const wasCaught = isCaught;
			isCaught ||= !!node.catchClause;
			const tried = after(node.tryBlock, called);
			isCaught = wasCaught;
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
			look(node.expression, called);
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
			ts.forEachChild(node, (part) => {
				if (part !== node.statement) look(part, called);
			});
			// It may run no time at all.
			after(node.statement, called);
			return called;
		}
		if (ts.isLabeledStatement(node)) return after(node.statement, called);
		if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node))
			return called;
		look(node, called);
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
		const outer = { isLeft, isCaught };
		isLeft = isCaught = false;
		if (!ts.isBlock(code)) look(code, false);
		const end = ts.isBlock(code)
			? through(code.statements, false)
			: calls(code);
		const isDone = !isLeft && end !== false;
		({ isLeft, isCaught } = outer);
		return isDone;
	};
	return passes(body) && !isSent;
}
