/** A RegExp among the origins of v4's CORS: `cors()` of v5 takes none. */

import type TS from "typescript";
import type { Project } from "./project";

/** Whether a type is a RegExp, or strings and RegExps, alone or in a list. */
function hasRegExp(p: Project, type: TS.Type): boolean {
	const { checker } = p;
	let found = false;
	const isOrigin = (one: TS.Type): boolean => {
		if (one.isUnion()) return one.types.every(isOrigin);
		if (one.flags & p.ts.TypeFlags.StringLike) return true;
		if (one.symbol?.name === "RegExp") return (found = true);
		const isList = checker.isArrayType(one) || checker.isTupleType(one);
		return (
			isList &&
			checker.getTypeArguments(one as TS.TypeReference).every(isOrigin)
		);
	};
	// A type that also takes functions, as the option's own, says nothing.
	return isOrigin(type) && found;
}

/**
 * The first RegExp of an origin, and the function to write in its place:
 * nothing where the origin holds none.
 */
export function regExpOrigin(
	p: Project,
	origin: TS.Expression | undefined,
): { shown: string; instead: string } | undefined {
	if (!origin) return undefined;
	const { ts, checker } = p;
	const isRegExp = (node: TS.Expression): boolean =>
		hasRegExp(p, checker.getTypeAtLocation(node));
	if (!isRegExp(origin)) return undefined;
	// The literal itself: a const may go with the class that used it.
	const textOf = (node: TS.Expression): string => {
		const value = p.valueOf(node);
		return ts.isRegularExpressionLiteral(value) ||
			ts.isStringLiteralLike(value)
			? value.getText()
			: node.getText();
	};
	const isOne = (node: TS.Expression): boolean =>
		checker.getTypeAtLocation(node).symbol?.name === "RegExp";
	const isText = (node: TS.Expression): boolean =>
		(checker.getTypeAtLocation(node).flags & ts.TypeFlags.StringLike) !== 0;
	const value = p.valueOf(origin);
	const each = ts.isArrayLiteralExpression(value)
		? [...value.elements]
		: [origin];
	if (each.every((one) => isOne(one) || isText(one)))
		return {
			shown: textOf(each.find(isOne)!),
			instead: `(origin) => ${each
				.map((one) =>
					isOne(one)
						? `${textOf(one)}.test(origin)`
						: `origin === ${textOf(one)}`,
				)
				.join(" || ")}`,
		};
	const text = origin.getText();
	return {
		shown: text,
		instead: `(origin) => [${text}].flat().some((one) => typeof one === "string" ? one === origin : one.test(origin))`,
	};
}
