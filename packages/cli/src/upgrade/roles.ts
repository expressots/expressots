/**
 * How v4's principal says that a caller has a role. v5 looks in the list of
 * roles an `Authenticator` returns, so whatever else `isInRole()` asks, as
 * whether the account is suspended, is not asked there.
 */

import type TS from "typescript";
import type { Project } from "./project";

export interface RoleRule {
	node: TS.Node;
	code: string;
}

/** Every `isInRole()` of the project that is more than a look in a list. */
export function roleRules(p: Project): {
	found: number;
	rules: Array<RoleRule>;
} {
	const { ts } = p;
	const rules: Array<RoleRule> = [];
	let found = 0;
	for (const file of p.files) {
		if (!p.isSource(file)) continue;
		p.walk(file, (node) => {
			let made: TS.Node | undefined;
			if (ts.isMethodDeclaration(node)) made = node;
			else if (
				ts.isPropertyAssignment(node) ||
				ts.isPropertyDeclaration(node)
			)
				made = node.initializer && p.valueOf(node.initializer);
			else if (ts.isShorthandPropertyAssignment(node))
				made = p.valueOf(node.name);
			if (
				!made ||
				(node as TS.NamedDeclaration).name?.getText() !== "isInRole"
			)
				return;
			if (ts.isIdentifier(made)) made = p.declarationOf(made) ?? made;
			found++;
			if (!isLookup(p, made)) rules.push({ node, code: made.getText() });
		});
	}
	return { found, rules };
}

/** `async (role) => this.roles.includes(role)`, in the forms people write it. */
function isLookup(p: Project, made: TS.Node): boolean {
	const { ts } = p;
	if (
		!ts.isArrowFunction(made) &&
		!ts.isFunctionExpression(made) &&
		!ts.isFunctionDeclaration(made) &&
		!ts.isMethodDeclaration(made)
	)
		return false;
	const { body } = made;
	if (!body) return true;
	let answer: TS.Expression | undefined;
	if (!ts.isBlock(body)) answer = body;
	else if (
		body.statements.length === 1 &&
		ts.isReturnStatement(body.statements[0])
	)
		answer = body.statements[0].expression;
	if (!answer) return false;
	const role = made.parameters[0]?.name.getText();
	const isRole = (node: TS.Expression | undefined): boolean =>
		node !== undefined && p.unwrap(node).getText() === role;
	/** `user.roles`, `this.roles?.`, `(user.roles ?? [])`: a value, not a rule. */
	const isValue = (node: TS.Expression): boolean => {
		node = p.unwrap(node);
		if (
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
		)
			return isValue(node.left) && isValue(node.right);
		if (ts.isPropertyAccessExpression(node)) {
			const declared = p.declarationOf(node);
			return (
				!(declared && ts.isGetAccessorDeclaration(declared)) &&
				isValue(node.expression)
			);
		}
		return (
			ts.isIdentifier(node) ||
			ts.isStringLiteralLike(node) ||
			node.kind === ts.SyntaxKind.ThisKeyword ||
			ts.isArrayLiteralExpression(node)
		);
	};
	const visit = (node: TS.Expression): boolean => {
		node = p.unwrap(node);
		// An anonymous principal.
		if (node.kind === ts.SyntaxKind.FalseKeyword) return true;
		if (ts.isBinaryExpression(node)) {
			const { left, right, operatorToken } = node;
			if (operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
				return (
					visit(left) &&
					p.unwrap(right).kind === ts.SyntaxKind.FalseKeyword
				);
			return (
				(operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
					operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken) &&
				((isRole(left) && isValue(right)) ||
					(isRole(right) && isValue(left)))
			);
		}
		if (!ts.isCallExpression(node)) return false;
		const [arg] = node.arguments;
		const called = node.expression;
		if (called.getText() === "Promise.resolve") return !!arg && visit(arg);
		return (
			ts.isPropertyAccessExpression(called) &&
			["includes", "has"].includes(called.name.text) &&
			node.arguments.length === 1 &&
			isRole(arg) &&
			isValue(called.expression)
		);
	};
	return visit(answer);
}
