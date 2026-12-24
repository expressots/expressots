/**
 * How v4's principal says that a caller is one, and has a role. v5 asks
 * neither `isAuthenticated()` nor `isInRole()`: whom an `Authenticator` returns
 * is signed in, with the roles in its list. Whatever else the two ask, as
 * whether the account is suspended, is not asked there.
 */

import type TS from "typescript";
import type { Project } from "./project";
import { throwsIn, type Thrown } from "./throws";

export interface PrincipalRule {
	node: TS.Node;
	code: string;
}

export interface PrincipalRules {
	/** How many the project has. */
	found: number;
	/** Those that are more than a look at a value. */
	rules: Array<PrincipalRule>;
}

/** Every `isInRole()` of the project that is more than a look in a list. */
export function roleRules(p: Project): PrincipalRules {
	return rulesOf(p, "isInRole", isLookup);
}

/** Every `isAuthenticated()` that asks more than whether there is a caller. */
export function authRules(p: Project): PrincipalRules {
	return rulesOf(p, "isAuthenticated", isPresence);
}

function rulesOf(
	p: Project,
	name: string,
	isPlain: (p: Project, made: TS.Node) => boolean,
): PrincipalRules {
	const rules: Array<PrincipalRule> = [];
	let found = 0;
	for (const file of p.files) {
		if (!p.isSource(file)) continue;
		p.walk(file, (node) => {
			if ((node as TS.NamedDeclaration).name?.getText() !== name) return;
			const made = madeOf(p, node);
			if (!made) return;
			found++;
			if (!isPlain(p, made)) rules.push({ node, code: made.getText() });
		});
	}
	return { found, rules };
}

/** The function a member of a class or an object is, and nothing for a getter. */
export function madeOf(p: Project, member: TS.Node): TS.Node | undefined {
	const { ts } = p;
	if (ts.isMethodDeclaration(member)) return member;
	const value =
		ts.isPropertyAssignment(member) || ts.isPropertyDeclaration(member)
			? member.initializer
			: ts.isShorthandPropertyAssignment(member)
				? member.name
				: undefined;
	const made = value && p.valueOf(value);
	return made && ts.isIdentifier(made)
		? (p.declarationOf(made) ?? made)
		: made;
}

/** Whether an `isAuthenticated()` only asks if there is a caller, and what it answers where the code says it. */
export function presenceOf(
	p: Project,
	made: TS.Node,
): { isPlain: boolean; always?: boolean } {
	const { ts } = p;
	const isPlain = isPresence(p, made);
	let answer = answerOf(p, made)?.answer;
	// `Promise.resolve(false)`
	while (answer && ts.isCallExpression((answer = p.unwrap(answer))))
		[answer] = answer.arguments;
	const always =
		answer?.kind === ts.SyntaxKind.TrueKeyword ||
		(answer?.kind === ts.SyntaxKind.FalseKeyword ? false : undefined);
	return { isPlain, always };
}

/** What a function of one expression returns, and nothing for a longer one. */
function answerOf(
	p: Project,
	made: TS.Node,
): { made: TS.FunctionLikeDeclaration; answer: TS.Expression } | undefined {
	const { ts } = p;
	if (
		!ts.isArrowFunction(made) &&
		!ts.isFunctionExpression(made) &&
		!ts.isFunctionDeclaration(made) &&
		!ts.isMethodDeclaration(made)
	)
		return undefined;
	const { body } = made;
	if (!body) return undefined;
	const [only, more] = ts.isBlock(body) ? body.statements : [];
	const answer = !ts.isBlock(body)
		? body
		: !more && only && ts.isReturnStatement(only)
			? only.expression
			: undefined;
	return answer && { made, answer };
}

/** A name for who the caller is. `isActive`, `token` or `suspendedAt` say more, or something else. */
const WHO =
	/^(?:(?:user|account|member)?_?id|uid|sub|user|details|account|member|caller|email|name|username)$/i;

/** `async () => Boolean(this.details.id)`, `async () => user !== undefined`, or `true`. */
function isPresence(p: Project, made: TS.Node): boolean {
	const { ts, checker } = p;
	const read = answerOf(p, made);
	if (!read) return false;
	/** `this.details.id`: what is there or is not. */
	const isWho = (node: TS.Expression): boolean => {
		node = p.unwrap(node);
		if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node))
			return false;
		const { text } = ts.isIdentifier(node) ? node : node.name;
		if (!WHO.test(text)) return false;
		const type = checker.getTypeAtLocation(node);
		if (
			(type.isUnion() ? type.types : [type]).some(
				({ flags }) => flags & ts.TypeFlags.BooleanLike,
			)
		)
			return false;
		const declared = p.declarationOf(node);
		if (!declared) return true;
		if (ts.isGetAccessorDeclaration(declared)) return false;
		// `const user = found.isSuspended ? undefined : found`
		let decides = false;
		if (ts.isVariableDeclaration(declared) && declared.initializer) {
			const visit = (one: TS.Node): boolean => {
				if (
					ts.isConditionalExpression(one) ||
					(ts.isBinaryExpression(one) &&
						one.operatorToken.kind ===
							ts.SyntaxKind.AmpersandAmpersandToken)
				)
					decides = true;
				return !decides;
			};
			if (visit(declared.initializer))
				p.walk(declared.initializer, visit);
		}
		return !decides;
	};
	const visit = (node: TS.Expression): boolean => {
		node = p.unwrap(node);
		if (
			node.kind === ts.SyntaxKind.TrueKeyword ||
			node.kind === ts.SyntaxKind.FalseKeyword
		)
			return true;
		if (
			ts.isPrefixUnaryExpression(node) &&
			ts.isPrefixUnaryExpression(node.operand)
		)
			return (
				node.operator === ts.SyntaxKind.ExclamationToken &&
				node.operand.operator === ts.SyntaxKind.ExclamationToken &&
				isWho(node.operand.operand)
			);
		if (ts.isBinaryExpression(node)) {
			const { left, right, operatorToken } = node;
			const other = p.unwrap(right);
			return (
				(operatorToken.kind ===
					ts.SyntaxKind.ExclamationEqualsEqualsToken ||
					operatorToken.kind ===
						ts.SyntaxKind.ExclamationEqualsToken) &&
				isWho(left) &&
				(other.kind === ts.SyntaxKind.NullKeyword ||
					other.getText() === "undefined" ||
					(ts.isStringLiteralLike(other) && other.text === ""))
			);
		}
		if (!ts.isCallExpression(node) || node.arguments.length !== 1)
			return false;
		const called = node.expression.getText();
		return called === "Promise.resolve"
			? visit(node.arguments[0])
			: called === "Boolean" && isWho(node.arguments[0]);
	};
	return visit(read.answer);
}

/** `async (role) => this.roles.includes(role)`, in the forms people write it. */
function isLookup(p: Project, node: TS.Node): boolean {
	const { ts } = p;
	const read = answerOf(p, node);
	if (!read) return false;
	const { made, answer } = read;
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

/**
 * Where `getUser()` refuses a caller itself: it throws, or answers through
 * Express's response. v4 asks it on every route, open ones too.
 */
export function refusesItself(
	p: Project,
	getUser: TS.MethodDeclaration,
): Thrown | undefined {
	const { ts, checker } = p;
	// `res`, and `next`, which can take an error.
	const through = getUser.parameters
		.slice(1)
		.map(({ name }) => checker.getSymbolAtLocation(name));
	return (
		getUser.body &&
		throwsIn(p, getUser.body, {
			also: (node) => {
				const symbol =
					ts.isIdentifier(node) && checker.getSymbolAtLocation(node);
				return symbol && through.includes(symbol)
					? {
							node: node.parent,
							how: "has Express's response",
						}
					: undefined;
			},
		})
	);
}
