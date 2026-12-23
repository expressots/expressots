/** Where code of the project throws, or gives a promise that fails, and nothing there catches it. */

import type TS from "typescript";
import {
	calleesOf,
	codeOf,
	accessorsOf,
	isFunction,
	isGivenKnown,
	runsHere,
	type Callees,
} from "./callees";
import type { Project } from "./project";

export interface Thrown {
	node: TS.Node;
	how: string;
}

/** What these are given runs later, when nobody waits for it. */
const LATER =
	/^(on|once|addListener|prependListener|setTimeout|setImmediate|setInterval|nextTick|queueMicrotask)$/;

/** What Express's request and response can do, which ends nothing. */
const OF_EXPRESS =
	/^(accepts|append|appendHeader|attachment|clearCookie|cookie|flushHeaders|get|getHeader|getHeaders|hasHeader|header|is|links|location|removeHeader|set|setHeader|status|type|vary|on|once)$/;

export function throwsIn(
	p: Project,
	code: TS.Node,
	how: {
		/** What else counts. */
		also?: (node: TS.Node) => Thrown | undefined;
		/** Whether what is given to `.catch()` ends the error there. */
		ends?: (handler: TS.Expression, tried: TS.Expression) => boolean;
		/** What the caller reads itself. */
		isRead?: (node: TS.Node) => boolean;
		/** Counts what cannot be read. Holds the function whose parameters are known. */
		within?: TS.Node;
	} = {},
): Thrown | undefined {
	const { ts, checker } = p;
	const seen = new Set<TS.Node>();
	let found: Thrown | undefined;

	const run = ({ made, isUnread, given }: Callees, node: TS.Node): void => {
		if (
			how.within &&
			(isUnread || (given && !isGivenKnown(p, given, seen, how.within)))
		)
			found ??= { node, how: "runs code that cannot be read" };
		for (const one of made)
			if (!seen.has(one)) {
				seen.add(one);
				codeOf(p, one).forEach(visit);
			}
	};
	const isPromise = (node: TS.Expression): boolean =>
		checker.getTypeAtLocation(node).getSymbol()?.getName() === "Promise";

	const visit = (node: TS.Node): void => {
		if (found || ts.isTypeNode(node) || how.isRead?.(node)) return;
		if (ts.isThrowStatement(node)) {
			found = { node, how: "throws" };
			return;
		}
		if (ts.isFunctionLike(node)) {
			if (!runsHere(p, node)) return;
			seen.add(node);
			codeOf(p, node).forEach(visit);
			return;
		}
		if (ts.isClassLike(node)) return;
		// What a `catch` handles goes no further.
		if (ts.isTryStatement(node) && node.catchClause) {
			visit(node.catchClause);
			if (node.finallyBlock) visit(node.finallyBlock);
			// `return find(req)` leaves before its promise fails.
			p.walk(node.tryBlock, (one) => {
				if (ts.isFunctionLike(one)) return false;
				if (
					ts.isReturnStatement(one) &&
					one.expression &&
					!ts.isAwaitExpression(one.expression) &&
					isPromise(one.expression)
				)
					visit(one.expression);
				return true;
			});
			return;
		}
		found = how.also?.(node);
		if (found) return;
		if (ts.isPropertyAccessExpression(node)) {
			run({ made: accessorsOf(p, node) }, node);
		}
		if (ts.isTaggedTemplateExpression(node))
			run(calleesOf(p, node.tag), node);
		if (ts.isNewExpression(node)) {
			run(calleesOf(p, node.expression), node);
			// `new Promise((resolve, reject) => reject(error))`
			const [first] = node.arguments ?? [];
			const reject =
				node.expression.getText() === "Promise" &&
				first &&
				(ts.isArrowFunction(first) || ts.isFunctionExpression(first)) &&
				first.parameters[1];
			const fails = reject && checker.getSymbolAtLocation(reject.name);
			if (fails)
				p.walk(first, (one) => {
					if (
						one !== reject.name &&
						ts.isIdentifier(one) &&
						checker.getSymbolAtLocation(one) === fails
					)
						found ??= { node: one, how: "throws" };
					return !found;
				});
		}
		if (ts.isCallExpression(node) && call(node)) return;
		ts.forEachChild(node, visit);
	};
	/** `response.setHeader`, where the project writes out the type of `response`. */
	const isOfExpress = (callee: TS.Expression): boolean => {
		if (!ts.isPropertyAccessExpression(callee)) return false;
		const on = p.unwrap(callee.expression);
		if (ts.isCallExpression(on))
			return (
				OF_EXPRESS.test(callee.name.text) && isOfExpress(on.expression)
			);
		const declared = ts.isIdentifier(on) && p.declarationOf(on);
		return (
			!!declared &&
			ts.isParameter(declared) &&
			(OF_EXPRESS.test(callee.name.text) ||
				declared.parent === how.within)
		);
	};
	/** Reads a call. Gives whether its parts are read too. */
	const call = (node: TS.CallExpression): boolean => {
		const { expression, arguments: args } = node;
		const name = ts.isPropertyAccessExpression(expression)
			? expression.name.text
			: expression.getText();
		// `load(id).catch(() => undefined)`, `load(id).then(use, () => undefined)`
		const handler =
			name === "catch" ? args[0] : name === "then" ? args[1] : undefined;
		if (handler && ts.isPropertyAccessExpression(expression)) {
			if (how.ends && !how.ends(handler, expression.expression))
				visit(expression.expression);
			args.forEach(visit);
			args.forEach(given);
			return true;
		}
		const callees = calleesOf(p, expression);
		const isOwn = callees.made.length > 0 || callees.isUnread;
		const text = expression.getText();
		// `jwt.verify(token, key)` throws at a token that is not valid. With a callback, it calls that.
		if (
			text === "Promise.reject" ||
			(!isOwn &&
				!callees.given &&
				(/verify/i.test(name) || /^(assert|invariant)\b/.test(text)) &&
				!args.some((arg) => how.isRead?.(p.unwrap(arg))))
		) {
			found = {
				node,
				how:
					text === "Promise.reject"
						? "throws"
						: "throws where this does",
			};
			return true;
		}
		run(
			callees.isUnread && isOfExpress(expression)
				? { ...callees, isUnread: false }
				: callees,
			node,
		);
		if (LATER.test(name)) {
			visit(expression);
			for (const arg of args) if (!isFunction(p, arg)) visit(arg);
			return true;
		}
		args.forEach(given);
		return false;
	};
	/** `list.forEach(check)` */
	const given = (arg: TS.Expression): void => {
		const value = p.unwrap(arg);
		if (
			!found &&
			!how.isRead?.(value) &&
			(ts.isIdentifier(value) || ts.isPropertyAccessExpression(value)) &&
			isFunction(p, value)
		)
			run(
				{ made: calleesOf(p, value).made.filter(ts.isFunctionLike) },
				value,
			);
	};
	visit(code);
	return found;
}
