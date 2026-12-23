/** Where code of the project ends or sends the response of Express, itself or in what it calls. */

import type TS from "typescript";
import { calleesOf, codeOf, isGivenKnown, runsHere } from "./callees";
import type { Project } from "./project";

const SENDS =
	/^(end|send|json|jsonp|sendStatus|sendFile|sendfile|render|redirect|download|format|write|writeHead)$/;
const CLOSES = /^(destroy|destroySoon|resetAndDestroy|end)$/;
const LISTENS = /^(on|once|addListener|prependListener)$/;

export function sendsIn(
	p: Project,
	code: TS.Node,
	/** The names of the request and the response there. */
	known: { req?: TS.Node; res?: TS.Node; within: TS.Node },
): boolean {
	const { ts, checker } = p;
	const symbols = (node?: TS.Node): Set<TS.Symbol> => {
		const symbol = node && checker.getSymbolAtLocation(node);
		return new Set(symbol ? [symbol] : []);
	};
	const requests = symbols(known.req);
	const responses = symbols(known.res);
	const seen = new Set<TS.Node>();
	let found = false;

	/** The value of `const out = res`. */
	const valueOf = (node: TS.Identifier): TS.Expression | undefined => {
		const declared = p.declarationOf(node);
		return declared && ts.isVariableDeclaration(declared)
			? declared.initializer
			: undefined;
	};
	const isRes = (one: TS.Expression, deep = 0): boolean => {
		const node = p.unwrap(one);
		if (deep > 9) return false;
		if (ts.isIdentifier(node)) {
			const symbol = checker.getSymbolAtLocation(node);
			if (symbol && responses.has(symbol)) return true;
			const declared = symbol?.valueDeclaration;
			// `({ res }) => …`
			if (declared && ts.isBindingElement(declared))
				return /^(res|response)$/.test(
					(declared.propertyName ?? declared.name).getText(),
				);
			const value = valueOf(node);
			if (value && isRes(value, deep + 1)) return true;
		} else if (ts.isPropertyAccessExpression(node)) {
			if (/^(res|response)$/.test(node.name.text)) return true;
			// `private readonly out: Response`, given in the constructor
			const symbol = checker.getSymbolAtLocation(node);
			if (symbol && responses.has(symbol)) return true;
		} else if (ts.isCallExpression(node))
			// `res.status(404)` gives `res` back.
			return (
				ts.isPropertyAccessExpression(node.expression) &&
				isRes(node.expression.expression, deep + 1)
			);
		else return false;
		const type = checker.getTypeAtLocation(node);
		return !!type.getProperty("writeHead") && !!type.getProperty("end");
	};
	const isReq = (one: TS.Expression): boolean => {
		const node = p.unwrap(one);
		const symbol =
			ts.isIdentifier(node) && checker.getSymbolAtLocation(node);
		return !!symbol && requests.has(symbol);
	};
	/** `req.socket` */
	const isSocket = (one: TS.Expression): boolean => {
		const node = p.unwrap(one);
		return (
			ts.isPropertyAccessExpression(node) &&
			/^(socket|connection)$/.test(node.name.text) &&
			(isReq(node.expression) || isRes(node.expression))
		);
	};
	/** `res.end`, `res["end"]`, `res.end.bind(res)`, or a const of one. */
	const isSend = (one: TS.Expression, deep = 0): boolean => {
		const node = p.unwrap(one);
		if (deep > 9) return false;
		if (ts.isIdentifier(node)) {
			const value = valueOf(node);
			return !!value && isSend(value, deep + 1);
		}
		if (ts.isCallExpression(node))
			return (
				ts.isPropertyAccessExpression(node.expression) &&
				node.expression.name.text === "bind" &&
				isSend(node.expression.expression, deep + 1)
			);
		if (ts.isElementAccessExpression(node)) {
			const key = node.argumentExpression;
			return (
				isRes(node.expression) &&
				(!ts.isStringLiteralLike(key) || SENDS.test(key.text))
			);
		}
		if (!ts.isPropertyAccessExpression(node)) return false;
		const { name, expression: on } = node;
		return (
			(SENDS.test(name.text) && isRes(on)) ||
			(CLOSES.test(name.text) && isSocket(on)) ||
			(name.text !== "end" &&
				CLOSES.test(name.text) &&
				(isReq(on) || isRes(on))) ||
			(/^(call|apply)$/.test(name.text) && isSend(on, deep + 1))
		);
	};
	/** Whether an argument holds the response under a name that is not read: `{ out: res }`. */
	const hides = (arg: TS.Expression): boolean => {
		const node = p.unwrap(arg);
		return ts.isArrayLiteralExpression(node)
			? node.elements.some((one) => isRes(one) || hides(one))
			: ts.isObjectLiteralExpression(node) &&
					node.properties.some(
						(one) =>
							ts.isPropertyAssignment(one) &&
							(hides(one.initializer) ||
								(isRes(one.initializer) &&
									!/^(res|response)$/.test(
										one.name.getText(),
									))),
					);
	};

	const visit = (node: TS.Node): void => {
		if (found || ts.isTypeNode(node) || ts.isClassLike(node)) return;
		if (ts.isFunctionLike(node) && !runsHere(p, node)) return;
		if (
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
			isRes(node.right)
		) {
			// `this.out = res`
			const held = checker.getSymbolAtLocation(node.left);
			if (held) responses.add(held);
		}
		if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
			const { expression } = node;
			const args = [...(node.arguments ?? [])];
			const name = ts.isPropertyAccessExpression(expression)
				? expression.name.text
				: expression.getText();
			if (
				isSend(expression) ||
				// `load().then(res.json)`, but not `res.end.bind(res)`
				(name !== "bind" && args.some((arg) => isSend(arg))) ||
				(/^(pipe|pipeline|pipeTo)$/.test(name) &&
					args.some((arg) => isRes(arg)))
			) {
				found = true;
				return;
			}
			const { made, given, ...callees } = calleesOf(p, expression);
			const isUnread =
				callees.isUnread ||
				(given && !isGivenKnown(p, given, seen, known.within));
			if (
				(isUnread && args.some((arg) => isRes(arg) || hides(arg))) ||
				(made.length > 0 && args.some(hides))
			) {
				found = true;
				return;
			}
			for (const one of made) follow(one, args);
			// `list.forEach(refuse)`
			for (const arg of args) {
				const value = p.unwrap(arg);
				if (
					ts.isIdentifier(value) ||
					ts.isPropertyAccessExpression(value)
				)
					for (const one of calleesOf(p, value).made)
						if (ts.isFunctionLike(one)) follow(one, []);
			}
			// The response is over when "finish" and "close" come.
			if (
				ts.isPropertyAccessExpression(expression) &&
				LISTENS.test(name) &&
				isRes(expression.expression)
			)
				return;
		}
		ts.forEachChild(node, visit);
	};
	const follow = (made: TS.Node, args: ReadonlyArray<TS.Expression>) => {
		const maker = ts.isClassLike(made)
			? made.members.find(ts.isConstructorDeclaration)
			: (made as TS.FunctionLikeDeclaration);
		let isNew = !seen.has(made);
		seen.add(made);
		maker?.parameters.forEach((parameter, at) => {
			const { name, dotDotDotToken } = parameter;
			const symbol = checker.getSymbolAtLocation(name);
			if (dotDotDotToken) {
				// `(...all) => all[0].end()`
				if (args.slice(at).some((arg) => isRes(arg))) found = true;
				return;
			}
			if (!symbol || !args[at]) return;
			for (const [is, all] of [
				[isRes, responses],
				[isReq, requests],
			] as const)
				if (is(args[at]) && !all.has(symbol)) {
					all.add(symbol);
					isNew = true;
					if (
						ts.isParameterPropertyDeclaration(
							parameter,
							parameter.parent,
						)
					)
						checker
							.getSymbolsOfParameterPropertyDeclaration(
								parameter,
								name.getText(),
							)
							.forEach((one) => all.add(one));
				}
		});
		if (isNew) codeOf(p, made).forEach(visit);
	};
	// `new Reply(res).end()` gives the class its response after end() is read.
	let before: number;
	do {
		before = responses.size + requests.size;
		seen.clear();
		visit(code);
	} while (!found && responses.size + requests.size > before);
	return found;
}
