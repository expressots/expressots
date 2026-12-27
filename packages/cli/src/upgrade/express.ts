/**
 * Express middleware in v4's code: what a handler is called, and what v5
 * has for it that `upgrade` does not write.
 */

import type TS from "typescript";
import { answersItself } from "./answers-itself";
import { ownOf, packageOf } from "./callees";
import { BY_HAND_PACKAGES, V5_BY_HAND } from "./names";
import type { Project } from "./project";

export interface Handler {
	name: string;
	/** What it is in `V5_BY_HAND`, if v5 has it. */
	byHand?: string;
	/** Its name, its package or its code suggests that it keeps callers out. */
	isAuth?: boolean;
	/** That is only because it can end a request without passing it on. */
	isGate?: boolean;
	/** The package it is of, whose code nobody read. */
	unread?: string;
}

/** Why a middleware may keep callers out: `isAuth` alone, or with `isGate`. */
export function whyAuth(
	handlers: ReadonlyArray<Pick<Handler, "isAuth" | "isGate" | "unread">>,
): string {
	const all = handlers.filter(({ isAuth }) => isAuth);
	const gates = all.filter(({ isGate }) => isGate).length;
	const unread = [...new Set(all.flatMap(({ unread }) => unread ?? []))];
	if (unread.length > 0 && all.every((one) => one.unread))
		return `upgrade does not read the code of a package, and does not know ${unread.join(" and ")}: it may keep callers out`;
	const it = all.length > 1 ? "They" : "It";
	return gates === 0
		? "That looks like authentication"
		: `${it} can end a request without passing it on, as far as upgrade can read ${it === "It" ? "it" : "them"}, and so may keep callers out`;
}

/** Where v5 refuses a request that no guard is about. */
export const REFUSE_FIRST =
	'in the middleware of the route itself, @GET("/", { middleware: [refuse] }): it runs before the guards, for anonymous callers too, and @controller() takes none, so name it on each route. const refuse: Middleware = (request, ctx, next) => isRefused(request) ? new Response(null, { status: 404 }) : next(), with Middleware of "@expressots/micro"';
/** What a check of the path in `createApp()` has to know. */
export const ANY_CASE =
	"If middleware of createApp() looks at the path, compare it in lower case and without a / at the end: v5 matches routes in any case, so /api/ORDERS/ reaches /api/orders. A parameter may come percent-encoded there, as %31 for 1; ctx.params of a route's own middleware has it decoded.";

/**
 * Names that suggest authentication. It is better to warn once too often, so
 * they count anywhere in a name: `expressjwt`, `requireLogin`. `author`,
 * `tokenizer` and `logInfo` are other words.
 */
const AUTH =
	/auth(?!or(?!i[sz]))|jwt|passport|session|token(?!i[sz])|login(?!fo)|signin(?!g)|(log|sign)-in(?![a-z])|guard|oidc|openid|saml|clerk|keycloak|api-?key|credential/;

/** Whether a name or a package looks like authentication. */
export function looksLikeAuth(name: string): boolean {
	// A CSRF token says nothing of who calls.
	return AUTH.test(slug(name).replace(/[cx]srf[-_]?token/g, ""));
}

const RATE_LIMIT = "rate-limit";
/** What works as the middleware of one route. */
const ON_A_ROUTE = new Set([RATE_LIMIT, "request-log"]);
export const BEHIND_PROXY =
	"behind a proxy it needs trustProxy, an option of serve()";

/** The functions in the argument of `add()` or of a route, by their names. */
export function handlersIn(
	p: Project,
	node: TS.Expression | undefined,
): Array<Handler> {
	const { ts } = p;
	const unnamed: Handler = { name: "middleware" };
	if (!node) return [unnamed];
	node = p.unwrap(node);
	if (ts.isObjectLiteralExpression(node)) {
		for (const property of node.properties)
			if (
				ts.isPropertyAssignment(property) &&
				property.name.getText() === "middlewares"
			)
				return handlersIn(p, property.initializer);
		return [unnamed];
	}
	if (ts.isArrayLiteralExpression(node))
		return node.elements.flatMap((element) => handlersIn(p, element));
	const made = p.valueOf(node);
	const from = packageOf(p, node);
	const byHand = ts.isCallExpression(made)
		? BY_HAND_PACKAGES[from ?? ""]
		: undefined;
	// A rate limit for the login is a rate limit.
	const looks =
		!byHand &&
		(namesOf(p, node).some(looksLikeAuth) || refusesCallers(p, node));
	const isGate = !byHand && !looks && answersItself(p, node);
	const unread =
		isGate && !ownOf(p, ts.isCallExpression(made) ? made.expression : made)
			? from
			: undefined;
	if (ts.isCallExpression(node) || ts.isNewExpression(node))
		node = node.expression;
	const name = ts.isPropertyAccessExpression(node)
		? node.name.text
		: ts.isIdentifier(node)
			? node.text
			: unnamed.name;
	return [{ name, byHand, isAuth: looks || isGate, isGate, unread }];
}

/**
 * Everything a handler is called: `passport.initialize`, the const it is in,
 * the module it is from, and what it wraps, as in `unless(requireLogin)`. A
 * function written in the place has only its text.
 */
function namesOf(p: Project, handler: TS.Expression): Array<string> {
	const { ts } = p;
	const names: Array<string> = [];
	for (const node of new Set([handler, p.valueOf(handler)])) {
		if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
			names.push(node.expression.getText());
			for (const arg of node.arguments ?? [])
				if (
					!ts.isObjectLiteralExpression(arg) &&
					!ts.isLiteralExpression(arg)
				)
					names.push(...namesOf(p, arg));
		} else if (node === handler) names.push(node.getText());
		names.push(moduleOf(p, node) ?? "");
	}
	return names;
}

/** What code says that answers 401 or 403: `StatusCode.Forbidden`, `UnauthorizedError`. */
const REFUSES = /un_?authori[sz]ed|unauthenticated|forbidden/i;
/** How many calls deep a middleware's code is read: `refuse(res)`, and what that calls. */
const CALLS_DEEP = 2;

/** Whether a function of the project answers 401 or 403, whatever it is called. */
function refusesCallers(
	p: Project,
	handler: TS.Node,
	deep = CALLS_DEEP,
	seen = new Set<TS.Node>(),
): boolean {
	const { ts, checker } = p;
	let refuses = false;
	const follow = (named: TS.Expression, left: number): void => {
		const declared = p.declarationOf(named);
		if (
			left < 0 ||
			!declared ||
			seen.has(declared) ||
			ts.isSourceFile(declared) ||
			!p.files.includes(declared.getSourceFile())
		)
			return;
		seen.add(declared);
		refuses = refusesCallers(p, declared, left, seen);
	};
	const visit = (node: TS.Node): boolean => {
		if (refuses || ts.isTypeNode(node)) return false;
		if (ts.isNumericLiteral(node))
			refuses = node.text === "401" || node.text === "403";
		else if (ts.isIdentifier(node)) {
			const value = p.literal(node);
			refuses = REFUSES.test(node.text) || value === 401 || value === 403;
		} else if (ts.isPropertyAccessExpression(node)) {
			const value = checker.getConstantValue(node);
			refuses = value === 401 || value === 403;
		} else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
			follow(node.expression, deep - 1);
			for (const arg of node.arguments ?? [])
				if (!refuses && ts.isIdentifier(arg)) follow(arg, deep - 1);
		}
		return !refuses;
	};
	if (ts.isIdentifier(handler) || ts.isPropertyAccessExpression(handler))
		follow(handler, deep);
	if (visit(handler)) p.walk(handler, visit);
	return refuses;
}

/** The module a name, or what is called, was imported from. */
function moduleOf(p: Project, node: TS.Expression): string | undefined {
	const { ts } = p;
	let called = ts.isCallExpression(node) ? node.expression : node;
	if (ts.isPropertyAccessExpression(called)) called = called.expression;
	// The import itself, whatever types the package has.
	let at: TS.Node | undefined =
		p.checker.getSymbolAtLocation(called)?.declarations?.[0];
	while (at && !ts.isImportDeclaration(at) && !ts.isSourceFile(at))
		at = at.parent;
	return at &&
		ts.isImportDeclaration(at) &&
		ts.isStringLiteral(at.moduleSpecifier)
		? at.moduleSpecifier.text
		: undefined;
}

/** What the user adds to a v5 application for these, as the end of a sentence. */
export function byHand(losses: ReadonlyArray<{ byHand?: string }>): string {
	const kinds = kindsOf(losses);
	const wide = kinds.filter((kind) => kind !== RATE_LIMIT);
	return [
		kinds.includes(RATE_LIMIT) &&
			`put ${named([RATE_LIMIT])} on single routes such as sign-in (${BEHIND_PROXY})`,
		wide.length > 0 &&
			`add ${named(wide)} to the middleware of createApp()`,
	]
		.filter(Boolean)
		.join(", and ");
}

/**
 * How a route keeps a rate limit or a request log: v4 applies it by the
 * path until the v5 route has its own, and `--without` then says where it
 * was. Taken off the route alone, it would be gone without a word.
 */
export function keptOnRoute(
	p: Project,
	args: ReadonlyArray<TS.Expression>,
	/** Without the application's prefix, which `add()` puts before it. */
	path: string,
	isController: boolean,
): { fix: string; others: Array<TS.Expression> } | undefined {
	const each = args.flatMap((arg) => {
		const node = p.unwrap(arg);
		return p.ts.isArrayLiteralExpression(node)
			? [...node.elements]
			: [node];
	});
	const isKept = (arg: TS.Expression): boolean =>
		handlersIn(p, arg).some(({ byHand }) => ON_A_ROUTE.has(byHand ?? ""));
	const kept = each.filter(isKept);
	if (kept.length === 0) return undefined;
	const handlers = kept.flatMap((arg) => handlersIn(p, arg));
	const kinds = kindsOf(handlers);
	const calls = kinds.map((kind) => V5_BY_HAND[kind].call).join(", ");
	const code = kept.map((arg) => arg.getText()).join(", ");
	return {
		others: each.filter((arg) => !isKept(arg)),
		fix: [
			`To keep \`${code.replace(/\s+/g, " ")}\` until v5 has its own, move it to configureServices(): this.Middleware.add({ path: "${path}", middlewares: [${code.replace(/\s+/g, " ")}] }), one call for each path. It then covers every method, and the paths below.`,
			`Then run upgrade again with --without ${withoutNames(handlers)}.`,
			`Once upgraded, write middleware: [${calls}] in the options of ${isController ? "each of its routes, from one const" : "this route"}${kinds.includes(RATE_LIMIT) ? ", with your windowMs and max" : ""}: ${named(kinds)}${kinds.includes(RATE_LIMIT) ? ` (${BEHIND_PROXY})` : ""}.`,
		].join(" "),
	};
}

/** `a,b`, as `--without` takes them. */
export function withoutNames(losses: ReadonlyArray<{ name: string }>): string {
	return losses.map(({ name }) => slug(name)).join(",");
}

/** `rateLimit`, `rate-limit` and `Rate-Limit` are one name. */
export function slug(name: string): string {
	return name
		.trim()
		.replace(/([a-z0-9])([A-Z])/g, "$1-$2")
		.toLowerCase();
}

function kindsOf(losses: ReadonlyArray<{ byHand?: string }>): Array<string> {
	return Object.keys(V5_BY_HAND).filter((kind) =>
		losses.some((one) => one.byHand === kind),
	);
}

/** `secureHeaders() and cors() of @expressots/micro/middleware`. */
export function named(kinds: ReadonlyArray<string>): string {
	const calls = new Map<string, Array<string>>();
	for (const kind of kinds) {
		const { call, from } = V5_BY_HAND[kind];
		calls.set(from, [...(calls.get(from) ?? []), call]);
	}
	return [...calls]
		.map(([from, some]) => `${some.join(" and ")} of ${from}`)
		.join(", ");
}
