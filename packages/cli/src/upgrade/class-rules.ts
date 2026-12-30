/**
 * The rules for a module's classes. Each looks for one known shape; a
 * shape nobody knows blocks the module rather than being guessed at.
 */

import type TS from "typescript";
import { Chain, type GuardUse, type InterceptorUse } from "./chain";
import type { Class, Classes, Token } from "./classes";
import { keeps } from "./classes";
import { handlersIn, keptOnRoute, slug, whyAuth } from "./express";
import { asResponse } from "./express-response";
import type { Level, Rule } from "./findings";
import { readIntercept } from "./intercept";
import { InterceptorSetup } from "./interceptor-setup";
import {
	HANDLED,
	NO_V5_FORM,
	OWN_MODULE,
	PLAIN,
	ROUTE_DECORATORS,
	V4_TOKENS,
} from "./names";
import { type Decorator, type Project, UNKNOWN } from "./project";

import { type CallerReading, Provider } from "./signed-in";

/** Report a finding at a node. `scope` is filled in by the caller. */
export type Report = (
	level: Level,
	rule: Rule,
	at: TS.Node | { file: string; line: number },
	message: string,
	fix: string,
	/** How the message starts, where findings that go on alike are told together. */
	about?: string,
) => void;

export interface Route {
	method: string;
	/** With the application's prefix, and the version `@Version()` puts in it. */
	path: string;
	node: TS.Node;
	/** The controller, and the method it calls: `UserController.find`. */
	owner: Class;
	handler: string;
	/** Whether `@RequireAuthentication()` asks `isAuthenticated()` there. */
	asksCaller?: boolean;
	/** Whether `@RequireRoles()`, or a guard that asks `isInRole()`, decides who gets in. */
	asksRole?: boolean;
	/** Whether it says `status: 204`, which its v4 code did not: see {@link ClassRules.keepsEmpty}. */
	saysEmpty?: boolean;
	/** Whether none of its guards asks for a caller. */
	isOpen?: boolean;
	/** What runs for it: the method, and the classes of its guards. */
	runs?: ReadonlyArray<TS.Node>;
}

/** One read of a parameter: `context.route.params` is `route`, then `params`. */
interface Use {
	node: TS.Node;
	/** Empty when the parameter itself is passed on. */
	name: string;
	next?: string;
}

export interface AppFacts {
	prefix: string;
	/** v4's authenticator, named in `setupAuthorizationForExpress()`. */
	authProvider?: Class;
	/** The project's `Authenticator` classes, written for v5. */
	authenticators: ReadonlyArray<Class>;
	/** Whether v5 asks for the caller before any guard of a controller. */
	authenticates: boolean;
	/** Whether v4 is told to parse cookies: without that, `@cookies()` gives nothing. */
	hasCookies: boolean;
	/** What v4 does with a class that only the type of a body names. */
	inferred: string;
}

/** v4 has class-validator convert by the type of the property, and keep the rest. */
const COERCED =
	'class-validator turned text into the type the class says, as "4" into 4. A schema refuses it: where clients send that, write z.coerce.number(). It also handed on what the class does not name, and z.object() drops that: where the code needs it, name it.';

const PARAMETERS = new Set(
	(
		"param query headers cookies body principal request response next " +
		"validatedBody validatedQuery validatedParam validatedHeaders params injectHttpContext"
	).split(" "),
);
/** The part of the request each parameter decorator reads. */
export const PART: Readonly<Record<string, string>> = {
	param: "params",
	validatedParam: "params",
	query: "query",
	validatedQuery: "query",
	headers: "headers",
	validatedHeaders: "headers",
	cookies: "cookies",
	validatedBody: "body",
	principal: "principal",
};
/** What v5's principal has; v4's other members have no v5 form. */
const PRINCIPAL = new Set(["details", "isInRole", "roles"]);
const EMITTER = new Set(["emit"]);

export function joinPath(...parts: Array<string>): string {
	const joined = `/${parts.join("/")}`.replace(/\/{2,}/g, "/");
	return joined.length > 1 ? joined.replace(/\/$/, "") : joined;
}

/** The rules, and the readings of a route that its rewrite shares with them. */
export class ClassRules {
	private readonly chain: Chain;
	private readonly v4Provider: Provider;
	/** What the Express middleware on routes and controllers is called. */
	readonly onRoutes = new Set<string>();

	constructor(
		private readonly p: Project,
		private readonly classes: Classes,
		private readonly app: AppFacts,
	) {
		this.chain = new Chain(p, classes);
		this.v4Provider = new Provider(p, classes, app.authProvider);
	}

	/**
	 * Check one class; gives the routes it serves. An event class or a base
	 * class moves along, but the container never makes it.
	 */
	check(node: Class, listed: boolean, report: Report): Array<Route> {
		if (!listed && !this.classes.isMade(node)) {
			this.unknownNames(node, report);
			return [];
		}
		const routes = this.classes.controllers.has(node)
			? this.controller(node, report)
			: [];
		this.provider(node, report);
		this.construction(node, report);
		if (this.classes.isHandler(node)) this.handler(node, report);
		if (this.classes.guards.has(node)) this.guard(node, report);
		if (this.classes.interceptors.has(node)) this.interceptor(node, report);
		this.lifecycle(node, report);
		this.wrappers(node, report);
		this.unknownNames(node, report);
		return routes;
	}

	/** The code around the classes of a file: functions and constants they call. */
	checkAround(file: TS.SourceFile, report: Report): void {
		const { ts } = this.p;
		for (const statement of file.statements)
			if (
				!ts.isClassDeclaration(statement) &&
				!ts.isImportDeclaration(statement) &&
				!ts.isExportDeclaration(statement)
			)
				this.unknownNames(statement, report);
	}

	// ── Controllers ────────────────────────────────────────────────────

	private controller(node: Class, report: Report): Array<Route> {
		const { p } = this;
		const { ts } = p;
		const name = p.name(node);
		const [decorator] = p.v4(node, "controller");
		const prefix = this.routePath(decorator, name, report);
		this.routeMiddleware(decorator, prefix, report);

		const data = this.classes.dataFields(node);
		if (data.length > 0)
			report(
				"changed",
				"controller-state",
				node,
				`${name} ${keeps(data)}. v4 made a controller per request; v5 makes one per application and freezes it.`,
				`It will be written with { scope: "request" }, which keeps v4's behaviour. To do without it, move the data to a provider.`,
			);

		const routes: Array<Route> = [];
		const told = new Set<TS.Node>();
		let isQueryTold = false;
		for (const member of node.members) {
			if (!ts.isMethodDeclaration(member)) continue;
			const handler = `${name}.${member.name.getText()}`;
			const decorators = p.v4(member);
			const served = decorators.filter(
				({ origin }) => ROUTE_DECORATORS[origin.name],
			);
			const [http] = p.v4(member, "Http");
			if (http && served.length > 1)
				report(
					"blocked",
					"unknown-code",
					http.node,
					`${handler} serves ${served.length} routes, and v4 gives the status of @Http() to one of them.`,
					"Write one method for each route.",
				);
			routes.push(...this.otherRoutes(node, member, prefix));
			if (served.length === 0) continue;
			this.wrapped(node, member, handler, told, report);
			this.guardOrder(node, member, handler, told, report);
			this.behindGuards(node, member, served[0].node, report);
			const value = member.parameters.find((one) =>
				p
					.v4(one, "query")
					.some(
						({ args }) =>
							typeof p.literal(args[0]) === "string" &&
							this.isText(one),
					),
			);
			// Once for a controller: it holds for every value taken by name.
			if (value && p.hasZod && !isQueryTold) {
				isQueryTold = true;
				report(
					"changed",
					"param-type",
					value,
					`A query value sent twice, as in ?a=1&a=2, reached ${name} as an array. It will be answered with 400.`,
					"To take several, check the query with a schema of your own: @validatedQuery(z.object({ … })).",
				);
			}
			const guards = this.targets(node, member).flatMap((target) =>
				this.chain.guards(target),
			);
			for (const route of served) {
				const method = ROUTE_DECORATORS[route.origin.name];
				const own = this.routePath(route, handler, report);
				this.routeMiddleware(route, joinPath(prefix, own), report);
				const path = joinPath(
					this.app.prefix,
					this.version(node, member),
					prefix,
					own,
				);
				routes.push({
					method,
					path,
					node: route.node,
					owner: node,
					handler,
					saysEmpty: this.keepsEmpty(member, method),
					isOpen: !this.chain.needsCaller(guards),
					runs: [
						member,
						...guards.flatMap((guard) => guard.class ?? []),
					],
					asksCaller: guards.some(({ kind }) => kind === "auth"),
					asksRole:
						/\bisInRole\b/.test(member.getText()) ||
						guards.some(
							(guard) =>
								guard.kind === "roles" ||
								/\bisInRole\b/.test(
									guard.class?.getText() ?? "",
								),
						),
				});
				this.answer(member, method, path, handler, decorators, report);
				this.parameters(node, member, method, path, handler, report);
			}
		}
		for (const target of [node, ...node.members])
			this.listsAt(target, report);
		return routes;
	}

	/** Where v4 looks for the guards of a route: also on a base class, and on the method it overrides there. */
	private targets(
		owner: Class,
		member: TS.MethodDeclaration,
	): Array<TS.Node> {
		const bases = this.classes.bases(owner).reverse();
		const name = member.name.getText();
		return [
			...bases,
			owner,
			...bases.flatMap(({ members }) =>
				members.filter((one) => one.name?.getText() === name),
			),
			member,
		];
	}

	/** What `@Version()` puts before a route's path. */
	private version(node: Class, member: TS.MethodDeclaration): string {
		const [version] = [member, node].flatMap((target) =>
			this.p.v4(target, "Version"),
		);
		if (!version) return "";
		const value = this.p.literal(version.args[0]);
		// One that is not written out is any segment.
		return typeof value === "number" || typeof value === "string"
			? `v${value}`.replace(/^vv/, "v")
			: ":version";
	}

	private text(node: TS.Expression | undefined): string | undefined {
		const value = this.p.literal(node);
		return typeof value === "string" ? value : undefined;
	}

	/**
	 * Routes with no v5 form. Their module stays on v4, and v5 must not
	 * answer before them.
	 */
	private otherRoutes(
		owner: Class,
		member: TS.MethodDeclaration,
		prefix: string,
	): Array<Route> {
		return this.p
			.v4(member, "All", "Head", "Method")
			.map(({ node, origin, args }) => {
				const isNamed = origin.name === "Method";
				const method = isNamed ? this.text(args[0]) : origin.name;
				return {
					method: (method ?? "all").toUpperCase(),
					path: joinPath(
						this.app.prefix,
						this.version(owner, member),
						prefix,
						this.text(args[isNamed ? 1 : 0]) ?? "*path",
					),
					node,
					owner,
					handler: `${this.p.name(owner)}.${member.name.getText()}`,
				};
			});
	}

	/** A route's path, when it is written out and v5 reads it the same way. */
	private routePath(
		decorator: Decorator,
		owner: string,
		report: Report,
	): string {
		const path = this.p.literal(decorator.args[0]);
		if (typeof path !== "string") {
			report(
				"blocked",
				"unknown-code",
				decorator.node,
				`The path of ${owner} is not a string written in the code, so upgrade cannot compare its routes.`,
				`Write the path out, as in @${decorator.origin.name}("/users").`,
			);
			// It could be any.
			return "*path";
		}
		const segments = path.split("/").filter(Boolean);
		const plain = segments.every((segment, index) =>
			segment.startsWith("*")
				? /^\*\w+$/.test(segment) && index === segments.length - 1
				: !/[(){}[\]?+!*\\]/.test(segment),
		);
		if (!plain)
			report(
				"blocked",
				"no-v5-form",
				decorator.node,
				`The path "${path}" of ${owner} has a pattern. v5 paths have only :name and a last *name.`,
				"Use :name in the path, and check the value with a schema: @validatedParam(z.object({ id: z.string().regex(/^\\d+$/) })).",
			);
		const twice = segments.find(
			(one) => (one.match(/:\w+/g) ?? []).length > 1,
		);
		if (plain && twice)
			report(
				"changed",
				"param-type",
				decorator.node,
				`"${twice}" of ${owner} has two parameters in one part of the path. v4 gives the first as much as it can, v5 as little: of "a.b.c", /:name.:ext took "a.b" and "c", and will take "a" and "b.c".`,
				"If a value can hold the character between them, take the part as one parameter and split it in the handler.",
			);
		return path;
	}

	private routeMiddleware(
		decorator: Decorator,
		/** Without the application's prefix. */
		path: string,
		report: Report,
	): void {
		const [at, ...args] = decorator.args;
		if (args.length === 0) return;
		const { name } = decorator.origin;
		const list = (some: ReadonlyArray<TS.Expression>): string =>
			some.map((one) => `\`${short(one.getText())}\``).join(", ");
		const kept = keptOnRoute(this.p, args, path, name === "controller");
		const others = kept?.others ?? args;
		const handlers = args.flatMap((arg) => handlersIn(this.p, arg));
		for (const one of handlers) this.onRoutes.add(slug(one.name));
		const isAuth = handlers.some((one) => one.isAuth);
		const isGate = handlers.every((one) => !one.isAuth || one.isGate);
		report(
			"blocked",
			"express-middleware",
			decorator.node,
			`@${name}(${at.getText()}, …) runs the Express middleware ${list(args)}.${isAuth ? ` ${whyAuth(handlers)}: without it, ${name === "controller" ? "these routes are" : "this route is"} open to anyone.` : ""}`,
			[
				isAuth &&
					isGate &&
					"Refuse the same requests first: in a guard, or with throw new AppError(message, status) in the handler or its service. Only then take the middleware off.",
				isAuth &&
					!isGate &&
					"Put @RequireAuthentication() or @RequireRoles() here first, with an authenticator, and only then take the middleware off. If only some of your callers got past it, use @RequireRoles() with a new role that those alone get. An administrator whom isInRole() lets into everything did not get past it either: let it say no for the new role.",
				!isAuth &&
					others.length > 0 &&
					`Write ${kept ? list(others) : "it"} as an interceptor that only calls next.handle(), as a guard, or in the service, and take it off the route.`,
				kept?.fix,
			]
				.filter(Boolean)
				.join(" "),
		);
	}

	/** Statuses and empty answers: where v5's defaults differ from v4's. */
	private answer(
		member: TS.MethodDeclaration,
		method: string,
		path: string,
		handler: string,
		decorators: ReadonlyArray<Decorator>,
		report: Report,
	): void {
		const { p } = this;
		const http = decorators.find(({ origin }) => origin.name === "Http");
		let status: number | undefined;
		if (http) {
			status = this.status(http.args[0]);
			if (status === undefined) {
				report(
					"blocked",
					"unknown-code",
					http.node,
					`The status of ${handler} is not a number written in the code.`,
					"Write it out, as in @Http(202) or @Http(StatusCode.Accepted).",
				);
				return;
			}
		}
		const signature = p.checker.getSignatureFromDeclaration(member);
		if (!signature) return;
		const gives = this.returned(signature.getReturnType());
		const route = `${method} ${path}`;
		const wasEmpty = isDropped(method, status);

		if (gives.text && !wasEmpty)
			report(
				"changed",
				"string-html",
				member,
				`${route} returns a string. v4 sends it as text/html, v5 as text/plain.`,
				`If it is HTML, return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }) from ${handler}.`,
			);
		// Out of the route's options: a Response has its own status.
		const own = status ?? (method === "POST" ? 201 : 200);
		if (gives.bytes && !wasEmpty)
			report(
				"changed",
				"string-html",
				member,
				`${route} returns bytes. v4 sends them with a Content-Length, v5 in chunks without one. The content-type stays application/octet-stream.`,
				`If a client reads the length, as for a progress bar, return new Response(data, { ${own === 200 ? "" : `status: ${own}, `}headers: { "content-type": "application/octet-stream", "content-length": String(data.byteLength) } }) from ${handler}. Else nothing to do.`,
			);
		// One that answers through Express returns nothing, and is not empty.
		if (
			method === "GET" &&
			!this.answersItself(member) &&
			!this.onlyThrows(member)
		) {
			if (gives.undefined || gives.null)
				report(
					"blocked",
					"empty-get",
					member,
					`${route} can return \`${gives.undefined ? "undefined" : "null"}\`. v4 answers 404, v5 ${gives.undefined || status === 204 ? "204" : "200 with `null`"}.`,
					`In ${handler}, throw new AppError("Not found", StatusCode.NotFound) when there is nothing to return.`,
				);
			else if (gives.unknown)
				report(
					"changed",
					"empty-get",
					member,
					`${route} returns \`any\`, so upgrade cannot tell whether it can be empty. For \`undefined\` and \`null\`, v4 answers 404. v5 answers 204, or 200 with \`null\`.`,
					`Declare the return type of ${handler}, and throw new AppError("Not found", StatusCode.NotFound) when there is nothing to return.`,
				);
		}
	}

	/** Whether a handler never returns: every way through it throws. */
	private onlyThrows(member: TS.MethodDeclaration): boolean {
		const { ts } = this.p;
		if (!member.body || member.flags & ts.NodeFlags.HasImplicitReturn)
			return false;
		let returns = false;
		this.p.walk(member.body, (node) => {
			if (ts.isFunctionLike(node)) return false;
			if (ts.isReturnStatement(node)) returns = true;
			return !returns;
		});
		return !returns;
	}

	/** Whether a handler has Express's response, by its decorator or, with none, by its place. */
	private answersItself(member: TS.MethodDeclaration): boolean {
		return member.parameters.some(
			(one) =>
				this.p.v4(one, "response").length > 0 ||
				this.p.allDecorators(one).length === 0,
		);
	}

	/**
	 * Whether a route needs `status: 204` to keep v4's empty answer: a PUT,
	 * PATCH or DELETE with no `@Http()`, where v4 dropped what the handler
	 * returned. `void` may hide data, so it is no proof that there is none.
	 */
	keepsEmpty(member: TS.MethodDeclaration, method: string): boolean {
		return (
			this.p.v4(member, "Http").length === 0 &&
			isDropped(method, undefined) &&
			!this.returnsNothing(member)
		);
	}

	private returnsNothing(member: TS.MethodDeclaration): boolean {
		const { ts, checker } = this.p;
		if (!member.body || member.asteriskToken) return false;
		const isNothing = (type: TS.Type): boolean => {
			if (type.isUnion()) return type.types.every(isNothing);
			const name = type.getSymbol()?.getName();
			const [inner] =
				name === "Promise"
					? checker.getTypeArguments(type as TS.TypeReference)
					: [];
			return inner
				? isNothing(inner)
				: (type.flags &
						(ts.TypeFlags.Undefined | ts.TypeFlags.Never)) !==
						0;
		};
		let found = true;
		this.p.walk(member.body, (node) => {
			if (ts.isFunctionLike(node) || ts.isClassLike(node)) return false;
			if (
				ts.isReturnStatement(node) &&
				node.expression &&
				!isNothing(checker.getTypeAtLocation(node.expression))
			)
				found = false;
		});
		return found;
	}

	status(node: TS.Expression | undefined): number | undefined {
		if (!node) return undefined;
		const value = this.p.literal(node);
		if (typeof value === "number") return value;
		// StatusCode.Accepted: an enum member's type carries its value.
		const type = this.p.checker.getTypeAtLocation(node);
		return type.isNumberLiteral() ? type.value : undefined;
	}

	/**
	 * What `then()` hands on, of a class that is no Promise and is awaited like
	 * one. Prisma's findUnique() gives such an object, and `null` is only there.
	 */
	private awaited(type: TS.Type): TS.Type | undefined {
		const { checker } = this.p;
		if (type.flags & this.p.ts.TypeFlags.Any) return undefined;
		const first = (of: TS.Type | undefined): TS.Type | undefined => {
			const [signature] = of?.getCallSignatures() ?? [];
			const [parameter] = signature?.parameters ?? [];
			return parameter && checker.getTypeOfSymbol(parameter);
		};
		const then = type.getProperty("then");
		const done = then && first(checker.getTypeOfSymbol(then));
		return first(done && checker.getNonNullableType(done));
	}

	/** What a handler gives once awaited. */
	returned(type: TS.Type): {
		undefined: boolean;
		null: boolean;
		text: boolean;
		bytes: boolean;
		value: boolean;
		unknown: boolean;
	} {
		const { checker, ts } = this.p;
		const gives = {
			undefined: false,
			null: false,
			text: false,
			bytes: false,
			value: false,
			unknown: false,
		};
		const visit = (part: TS.Type): void => {
			if (part.isUnion()) return part.types.forEach(visit);
			const name = part.getSymbol()?.getName();
			if (name === "Promise" || name === "PromiseLike") {
				const [inner] = checker.getTypeArguments(
					part as TS.TypeReference,
				);
				if (inner) return visit(inner);
			}
			const awaited = this.awaited(part);
			if (awaited) return visit(awaited);
			const { flags } = part;
			if (flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void))
				gives.undefined = true;
			else if (flags & ts.TypeFlags.Null) gives.null = true;
			else if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
				gives.unknown = true;
			else if (!(flags & ts.TypeFlags.Never)) {
				gives.value = true;
				if (flags & ts.TypeFlags.StringLike) gives.text = true;
				if (
					flags & ts.TypeFlags.Object &&
					part.getProperty("BYTES_PER_ELEMENT")
				)
					gives.bytes = true;
			}
		};
		visit(type);
		return gives;
	}

	private parameters(
		owner: Class,
		member: TS.MethodDeclaration,
		method: string,
		path: string,
		handler: string,
		report: Report,
	): void {
		const { p } = this;
		this.parts(member, path, handler, report);
		for (const parameter of member.parameters) {
			const all = p.allDecorators(parameter);
			const [decorator] = p
				.v4(parameter)
				.filter(({ origin }) => PARAMETERS.has(origin.name));
			if (!decorator || all.length > 1) {
				const express = all.length === 0;
				report(
					"blocked",
					express ? "express-response" : "unknown-code",
					parameter,
					express
						? `${handler} takes \`${parameter.name.getText()}\` with no decorator, which v4 fills with Express's request, response or next.`
						: `upgrade does not know the decorators of \`${parameter.name.getText()}\` in ${handler}.`,
					'Take each part of the request with one decorator, as in @param("id") or @validatedBody(schema), and return the response.',
				);
				continue;
			}
			this.parameter(
				owner,
				member,
				parameter,
				decorator,
				method,
				handler,
				report,
			);
		}
	}

	/**
	 * What only shows across the parameters: v5 gives each part of the
	 * request once, and checks a path parameter the path has.
	 */
	private parts(
		member: TS.MethodDeclaration,
		path: string,
		handler: string,
		report: Report,
	): void {
		const { p } = this;
		const whole = new Set<string>();
		const named = new Map<string, Map<string, string>>();
		for (const parameter of member.parameters) {
			const [decorator] = p.v4(parameter, ...Object.keys(PART));
			if (!decorator) continue;
			const part = PART[decorator.origin.name];
			const name = p.literal(decorator.args[0]);
			const names = named.get(part) ?? new Map<string, string>();
			const type = parameter.type?.getText() ?? "";
			const isWhole = typeof name !== "string";
			const twice = isWhole
				? whole.has(part) || names.size > 0
				: whole.has(part) || (names.get(name) ?? type) !== type;
			if (isWhole) whole.add(part);
			else named.set(part, names.set(name, type));
			if (twice)
				report(
					"blocked",
					"unknown-code",
					parameter,
					`${handler} takes ${isWhole ? `the ${part}` : `"${name}" of the ${part}`} twice, as different things.`,
					`Take it once, as in @${decorator.origin.name}(${isWhole ? decorator.args.map((arg) => short(arg.getText())).join(", ") : `"${name}"`}), and read the rest from it in the handler.`,
				);
			if (part !== "params" || isWhole) continue;
			if (new RegExp(`\\*${name}$`).test(path))
				report(
					"changed",
					"param-type",
					parameter,
					`"*${name}" of ${handler} was a list of the path's segments. It will be one string, as "a/b".`,
					`Join it yourself in v4, if ${handler} reads it: v5 needs no change then.`,
				);
			else if (!new RegExp(`:${name}(?![\\w$])`).test(path))
				report(
					"blocked",
					"unknown-code",
					parameter,
					`${handler} takes the path parameter "${name}", and its path ${path} has none of that name, so it is always undefined.`,
					"Name one of the path, or take the parameter away.",
				);
		}
	}

	private parameter(
		owner: Class,
		member: TS.MethodDeclaration,
		parameter: TS.ParameterDeclaration,
		decorator: Decorator,
		method: string,
		handler: string,
		report: Report,
	): void {
		const { p } = this;
		const { args, origin } = decorator;
		switch (origin.name) {
			case "request": {
				const isUpload = p.v4(member, "FileUpload").length > 0;
				const readsSession = this.readsSession(parameter, member);
				// An upload is written by hand: what @FileUpload() says is enough.
				if (isUpload && !readsSession) return;
				const parts = `with @param(), @query(), @headers(), ${this.app.hasCookies ? "@cookies() " : ""}or @validatedBody(schema).${
					!this.app.hasCookies && /cookie/i.test(member.getText())
						? ' For a cookie, v4 has no parser here: add this.Middleware.parse({ cookies: true }) to configureServices() and take @cookies("sid"), or read @headers("cookie").'
						: ""
				}`;
				const readsMore =
					!isUpload &&
					this.uses(parameter, member).some(
						({ name }) => name && name !== "session",
					);
				return report(
					"blocked",
					"express-response",
					parameter,
					`${handler} takes @request(), which is Express's. A v5 handler gets the parts it names.`,
					readsSession
						? `v5 has no session of its own. ${OWN_MODULE}. Or keep the state in a service, by the caller's id from @principal().${readsMore ? ` Take the rest ${parts}` : ""}`
						: `Take what it reads ${parts}`,
				);
			}
			case "response":
				return report(
					"blocked",
					"express-response",
					parameter,
					`${handler} takes @response(). A v5 handler returns its response.`,
					asResponse(
						p,
						parameter,
						member,
						method,
						this.status(p.v4(member, "Http")[0]?.args[0]),
					) ??
						"Return the value. For a status, use @Http(n) or throw new AppError(message, status).",
				);
			case "next":
				return report(
					"blocked",
					"express-response",
					parameter,
					`${handler} takes @next(). A v5 handler returns its response.`,
					"Return the value, and throw the error instead of passing it to next().",
				);
			case "body":
				return this.body(parameter, handler, report);
			case "param":
			case "query":
			case "headers":
			case "cookies":
				return this.part(
					member,
					parameter,
					decorator,
					method,
					handler,
					report,
				);
			case "principal":
				return this.principal(
					owner,
					member,
					parameter,
					handler,
					report,
				);
			case "validatedBody":
			case "validatedQuery":
			case "validatedParam":
			case "validatedHeaders": {
				if (args.length === 0 && origin.name === "validatedBody")
					return this.body(parameter, handler, report);
				if (args.length > 1 || typeof p.literal(args[0]) === "string")
					return report(
						"blocked",
						"unknown-code",
						parameter,
						`@${origin.name}(${args.map((arg) => short(arg.getText())).join(", ")}) in ${handler} is a form upgrade does not know.`,
						`Give it one schema for the whole part: @${origin.name}(z.object({ … })).`,
					);
				if (args[0]) this.schema(parameter, args[0], report);
				if (!args[0]) this.whole(parameter, decorator, handler, report);
				else if (!parameter.type && !this.isZod(args[0]))
					report(
						"blocked",
						"unknown-code",
						parameter,
						`\`${parameter.name.getText()}\` in ${handler} has no type, and v5's compiler asks for one.`,
						"Give it the type the schema gives.",
					);
				return;
			}
			default:
				// `params()` and the like: reported by name.
				return;
		}
	}

	/** `req.session`, also of a request that is cast or taken apart first. */
	private readsSession(
		request: TS.ParameterDeclaration,
		member: TS.MethodDeclaration,
	): boolean {
		return this.uses(request, member).some(
			({ name }) =>
				name === "session" ||
				(!name &&
					/(?<!\bthis\.)\bsession\b/.test(
						member.body?.getText() ?? "",
					)),
		);
	}

	/** Whether a parameter is text or untyped: any other type of a query value blocks. */
	private isText(parameter: TS.ParameterDeclaration): boolean {
		const { checker, ts } = this.p;
		const type = checker.getTypeAtLocation(parameter);
		return (type.isUnion() ? type.types : [type]).every(
			({ flags }) =>
				(flags &
					(ts.TypeFlags.String |
						ts.TypeFlags.Undefined |
						ts.TypeFlags.Null |
						ts.TypeFlags.Any |
						ts.TypeFlags.Unknown)) !==
				0,
		);
	}

	/** Whether `z.infer<typeof schema>` names what a schema gives. */
	private isZod(schema: TS.Expression): boolean {
		return (
			this.p.ts.isIdentifier(schema) &&
			this.p.hasZod &&
			this.p.checker
				.getTypeAtLocation(schema)
				.getProperty("safeParse") !== undefined
		);
	}

	/** The whole path, query or headers, with no schema: text by any name. */
	private whole(
		parameter: TS.ParameterDeclaration,
		decorator: Decorator,
		handler: string,
		report: Report,
	): void {
		const { checker, ts } = this.p;
		if (!parameter.type) return;
		const type = checker.getTypeAtLocation(parameter);
		if (
			type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown) ||
			type.getStringIndexType()
		)
			return;
		const asked = checker
			.getPropertiesOfType(type)
			.some(({ flags }) => !(flags & ts.SymbolFlags.Optional));
		if (!asked) return;
		const validated =
			decorator.origin.name === "param" ||
			decorator.origin.name === "validatedParam"
				? "validatedParam"
				: decorator.origin.name === "query" ||
					  decorator.origin.name === "validatedQuery"
					? "validatedQuery"
					: "validatedHeaders";
		const shape = this.zodOf(parameter.type);
		report(
			"blocked",
			"param-type",
			parameter,
			`@${decorator.origin.name}() ${parameter.name.getText()} of ${handler} says \`${short(parameter.type.getText())}\`, but nothing checks it.`,
			decorator.origin.name === "cookies"
				? 'Take each cookie by name, as in @cookies("sid") sid?: string.'
				: `Check it with a schema: @${validated}(${shape ?? "schema"}).`,
		);
	}

	/** v5 takes any Standard Schema: zod, valibot, yup. */
	private schema(
		parameter: TS.ParameterDeclaration,
		schema: TS.Expression,
		report: Report,
	): void {
		const { checker, ts } = this.p;
		const text = short(schema.getText());
		if (this.p.classOf(schema))
			return report(
				"blocked",
				"class-schema",
				parameter,
				`${text} is a class, validated by class-validator, which is not a Standard Schema.`,
				`Write it as a zod or valibot schema, as in const ${text}Schema = z.object({ … }). ${COERCED}${this.optional(this.p.classOf(schema)!)}`,
			);
		const type = checker.getTypeAtLocation(schema);
		if (type.flags & ts.TypeFlags.Any)
			return report(
				"blocked",
				"unknown-code",
				parameter,
				`The type of the schema ${text} cannot be read.`,
				"Install the project's packages, or give the schema a type.",
			);
		if (!type.getProperty("~standard"))
			report(
				"blocked",
				"class-schema",
				parameter,
				`${text} is not a Standard Schema.`,
				"Use zod 3.24 or later, valibot, or yup 1.7 or later.",
			);
	}

	private body(
		parameter: TS.ParameterDeclaration,
		handler: string,
		report: Report,
	): void {
		const { p } = this;
		const { ts } = p;
		const name = parameter.name.getText();
		const typed = parameter.type?.getText();
		const reference =
			parameter.type &&
			ts.isTypeReferenceNode(parameter.type) &&
			ts.isIdentifier(parameter.type.typeName)
				? parameter.type.typeName
				: undefined;
		const dto = reference && p.classOf(reference);
		if (
			dto?.members.some((member) =>
				p
					.allDecorators(member)
					.some((one) => this.importedFrom(one, "class-validator")),
			)
		)
			return report(
				"blocked",
				"class-schema",
				parameter,
				`${typed} has rules of class-validator, which is not a Standard Schema. ${this.app.inferred}`,
				`Write it as a zod or valibot schema, and name it: @validatedBody(${typed}Schema). ${COERCED}${this.optional(dto)}`,
			);
		const schema = `${reference ? reference.text : "Body"}Schema`;
		const shape = parameter.type && this.zodOf(parameter.type);
		report(
			"blocked",
			"unvalidated-body",
			parameter,
			`${handler} takes @body() ${name}${typed ? `: ${short(typed)}` : ""}, which nothing checks. In v5 a body without a schema is \`unknown\`.`,
			`Use @validatedBody(${schema}).${shape ? ` A schema that fits: ${shape}.${p.hasZod ? "" : " Install zod 3.24 or later first."}` : ""}`,
		);
	}

	/** `@IsOptional()` lets `null` through, which `.optional()` refuses. */
	private optional(dto: Class): string {
		const isOptional = dto.members.some((member) =>
			this.p
				.allDecorators(member)
				.some((one) => /^@IsOptional\b/.test(one.getText())),
		);
		return isOptional
			? " @IsOptional() takes null as well as a missing value: write .nullish() for it, not .optional()."
			: "";
	}

	private importedFrom(decorator: TS.Decorator, module: string): boolean {
		const { ts, checker } = this.p;
		const name = ts.isCallExpression(decorator.expression)
			? decorator.expression.expression
			: decorator.expression;
		const found = checker.getSymbolAtLocation(name)?.declarations?.[0];
		return (
			found !== undefined &&
			ts.isImportSpecifier(found) &&
			(found.parent.parent.parent.moduleSpecifier as TS.StringLiteral)
				.text === module
		);
	}

	/** A zod schema for a plain object type; nothing for a type it would have to guess at. */
	private zodOf(node: TS.TypeNode): string | undefined {
		const { checker, ts } = this.p;
		const zod = (type: TS.Type, depth: number): string | undefined => {
			const { flags } = type;
			if (flags & ts.TypeFlags.String) return "z.string()";
			if (flags & ts.TypeFlags.Number) return "z.number()";
			if (flags & ts.TypeFlags.Boolean) return "z.boolean()";
			if (type.isStringLiteral())
				return `z.literal(${JSON.stringify(type.value)})`;
			if (type.isUnion()) {
				const parts = type.types.filter(
					(part) => !(part.flags & ts.TypeFlags.Undefined),
				);
				if (parts.length < type.types.length) {
					const inner =
						parts.length === 1
							? zod(parts[0], depth)
							: zod(checker.getNonNullableType(type), depth);
					return inner && `${inner}.optional()`;
				}
				return parts.every((part) => part.isStringLiteral())
					? `z.enum([${parts.map((part) => JSON.stringify((part as TS.StringLiteralType).value)).join(", ")}])`
					: undefined;
			}
			if (checker.isArrayType?.(type)) {
				const [item] = checker.getTypeArguments(
					type as TS.TypeReference,
				);
				const inner = item && zod(item, depth);
				return inner && `z.array(${inner})`;
			}
			const properties = checker.getPropertiesOfType(type);
			if (
				!(flags & ts.TypeFlags.Object) ||
				type.getCallSignatures().length > 0 ||
				properties.length === 0 ||
				properties.length > 12 ||
				depth > 2
			)
				return undefined;
			const fields: Array<string> = [];
			for (const property of properties) {
				const inner = zod(
					checker.getTypeOfSymbolAtLocation(property, node),
					depth + 1,
				);
				if (!inner || !/^[A-Za-z_$][\w$]*$/.test(property.name))
					return undefined;
				fields.push(`${property.name}: ${inner}`);
			}
			return `z.object({ ${fields.join(", ")} })`;
		};
		return zod(checker.getTypeFromTypeNode(node), 0);
	}

	/** A path parameter, a query value, a header or a cookie: all strings on the wire. */
	private part(
		member: TS.MethodDeclaration,
		parameter: TS.ParameterDeclaration,
		decorator: Decorator,
		method: string,
		handler: string,
		report: Report,
	): void {
		const { p } = this;
		const { checker, ts } = p;
		const what = decorator.origin.name;
		const written = `@${what}(${decorator.args.map((arg) => arg.getText()).join(", ")}) ${parameter.name.getText()}`;
		if (decorator.args.length === 0)
			return this.whole(parameter, decorator, handler, report);
		const name = p.literal(decorator.args[0]);
		if (typeof name !== "string")
			return report(
				"blocked",
				"unknown-code",
				parameter,
				`The name in ${written} of ${handler} is not a string written in the code.`,
				`Write it out, as in @${what}("id").`,
			);
		if (!parameter.type) return;
		const type = checker.getTypeAtLocation(parameter);
		const parts = (type.isUnion() ? type.types : [type]).filter(
			(one) =>
				!(one.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)),
		);
		const every = (flags: TS.TypeFlags): boolean =>
			parts.length > 0 && parts.every((one) => (one.flags & flags) !== 0);
		if (every(ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return;
		if (every(ts.TypeFlags.String)) {
			if (what === "param" && this.isParsed(member, parameter))
				report(
					"changed",
					"param-type",
					parameter,
					`${handler} turns the path parameter "${name}" into a number itself, so "/abc" reaches it as NaN.`,
					"After the upgrade, declare it z.coerce.number() to answer 400 before the handler.",
				);
			return;
		}
		const typed = parameter.type.getText();
		const number = every(ts.TypeFlags.Number);
		if (what === "param" && (number || every(ts.TypeFlags.BooleanLike))) {
			if (!p.hasZod)
				return report(
					"blocked",
					"param-type",
					parameter,
					`${written} of ${handler} says \`${typed}\`. v5 converts it with a schema, and this project has no zod 3.24 or later.`,
					`Install zod, or declare it \`string\` and convert it in ${handler}.`,
				);
			// Only routes made by enhancedHttpMethod() convert; @Post does not.
			if (method !== "POST")
				return report(
					"changed",
					"param-type",
					parameter,
					number
						? `The path parameter "${name}" of ${handler} is a number. "/abc" reached it as NaN; it will be answered with 400.`
						: `The path parameter "${name}" of ${handler} is a boolean. It will be read as v4 reads it in a build: "true" and "1" are true.`,
					`To choose the answer yourself, declare it \`string\` and convert it in ${handler}.`,
				);
			return report(
				"blocked",
				"param-type",
				parameter,
				`${written} of ${handler} says \`${typed}\`, but v4 passes a string on a @Post route.`,
				`Declare it \`string\`, and convert it in ${handler} where it needs a ${typed}.`,
			);
		}
		const validated = {
			param: "validatedParam",
			query: "validatedQuery",
			headers: "validatedHeaders",
		}[what];
		report(
			"blocked",
			"param-type",
			parameter,
			`${written} of ${handler} says \`${short(typed)}\`, but the value is text that nothing checks.`,
			validated
				? `Declare it \`string\`, or check it with a schema: @${validated}(z.object({ ${name}: … })).`
				: `Declare it \`string\`, and check it in ${handler}.`,
		);
	}

	/** Whether a method calls `Number(id)` or `parseInt(id)` on a parameter. */
	private isParsed(
		member: TS.MethodDeclaration,
		parameter: TS.ParameterDeclaration,
	): boolean {
		const { ts, checker } = this.p;
		const symbol = checker.getSymbolAtLocation(parameter.name);
		let found = false;
		this.p.walk(member, (node) => {
			if (
				ts.isCallExpression(node) &&
				/^(Number\.)?(Number|parseInt|parseFloat)$/.test(
					node.expression.getText(),
				) &&
				node.arguments[0] &&
				checker.getSymbolAtLocation(node.arguments[0]) === symbol
			)
				found = true;
		});
		return found;
	}

	// ── Guards and the principal ───────────────────────────────────────

	private guardsOn(node: TS.Node): Array<Decorator> {
		return this.p.v4(
			node,
			"RequireAuthentication",
			"RequireRoles",
			"UseGuards",
		);
	}

	/** Whether a class needs to know the caller: v5 then needs an `Authenticator`. */
	needsAuthenticator(node: Class): boolean {
		return (
			this.classes.controllers.has(node) &&
			[node, ...this.classes.bases(node)]
				.flatMap((one) => [one, ...one.members])
				.some((target) => this.guardsOn(target).length > 0)
		);
	}

	private principal(
		owner: Class,
		member: TS.MethodDeclaration,
		parameter: TS.ParameterDeclaration,
		handler: string,
		report: Report,
	): void {
		const targets = this.targets(owner, member);
		if (targets.every((target) => this.guardsOn(target).length === 0))
			report(
				"blocked",
				"no-v5-form",
				parameter,
				`${handler} takes @principal() on a route no guard protects. v5 looks for the caller only on guarded routes.`,
				"Add @RequireAuthentication() to the route, or take the principal away.",
			);
		else if (
			!this.chain.needsCaller(
				targets.flatMap((target) => this.chain.guards(target)),
			)
		)
			report(
				"changed",
				"guard-status",
				parameter,
				`${handler} takes the caller, and no guard of it asks for one. It will require one: an anonymous caller who got through will get 401.`,
				"To answer 401 already in v4, add @RequireAuthentication() to the route.",
			);
		for (const { node, name } of this.uses(parameter, member))
			this.principalMember(node, name, handler, report);
	}

	private principalMember(
		node: TS.Node,
		name: string,
		owner: string,
		report: Report,
	): void {
		if (PRINCIPAL.has(name)) return;
		report(
			"blocked",
			"no-v5-form",
			node,
			`${owner} ${name ? `reads \`${name}\` of` : "hands on"} the principal${name ? "" : " as a whole"}. v5's principal has \`details\`, \`roles\` and \`isInRole()\`.`,
			name === "isAuthenticated"
				? "Use @RequireAuthentication(), and take the call away."
				: name === "isResourceOwner"
					? "Compare the ids in the service, after loading the record."
					: name
						? "Read it from principal.details."
						: "Hand on principal.details, or the parts that are needed.",
		);
	}

	/** The members a method reads of one of its parameters, one level down. */
	private uses(
		parameter: TS.ParameterDeclaration,
		member: TS.MethodDeclaration,
	): Array<Use> {
		const { ts } = this.p;
		if (ts.isObjectBindingPattern(parameter.name))
			return parameter.name.elements.flatMap((element): Array<Use> => {
				const name = (element.propertyName ?? element.name).getText();
				if (!ts.isIdentifier(element.name))
					return [{ node: element, name }];
				const below = this.reads(element.name, member);
				return below.length > 0
					? below.map((one) => ({
							node: one.node,
							name,
							next: one.name,
						}))
					: [{ node: element, name }];
			});
		return ts.isIdentifier(parameter.name)
			? this.reads(parameter.name, member)
			: [{ node: parameter, name: parameter.name.getText() }];
	}

	private reads(
		variable: TS.Identifier,
		member: TS.MethodDeclaration,
	): Array<Use> {
		const { ts, checker } = this.p;
		const symbol = checker.getSymbolAtLocation(variable);
		const found: Array<Use> = [];
		if (!member.body) return found;
		this.p.walk(member.body, (node) => {
			if (
				!ts.isIdentifier(node) ||
				(node.parent && ts.isPropertyAccessExpression(node.parent)
					? node.parent.name === node
					: false)
			)
				return;
			const target =
				ts.isShorthandPropertyAssignment(node.parent) &&
				node.parent.name === node
					? checker.getShorthandAssignmentValueSymbol(node.parent)
					: checker.getSymbolAtLocation(node);
			if (target !== symbol) return;
			const { parent } = node;
			if (ts.isPropertyAccessExpression(parent)) {
				const above = parent.parent;
				found.push({
					node,
					name: parent.name.text,
					...(ts.isPropertyAccessExpression(above)
						? { next: above.name.text }
						: {}),
				});
			} else found.push({ node, name: "" });
		});
		return found;
	}

	/** What a class or a method names as its guards and interceptors. */
	private listsAt(target: TS.Node, report: Report): void {
		for (const { args } of this.p.v4(target, "UseGuards"))
			this.guardList(args, report);
		for (const { args } of this.p.v4(target, "UseInterceptors"))
			this.interceptorList(args, report);
	}

	/**
	 * The guards of a route: v4 sorts the controller's and the route's
	 * together by priority, 100 for its own `@RequireRoles()` and its like.
	 * v5 asks for the caller, then runs the controller's, then the route's.
	 */
	private guardOrder(
		owner: Class,
		member: TS.MethodDeclaration,
		handler: string,
		told: Set<TS.Node>,
		report: Report,
	): void {
		const { p, chain } = this;
		const asked = chain.asked(this.targets(owner, member));
		if (this.unclear(asked, "Guard", handler, told, report)) return;
		this.refusal(owner, member, told, report);
		const outer = chain.guards(owner);
		const inner = chain.guards(member);
		const isAuthFirst = this.isAuthFirst(owner);
		const name = (one: GuardUse): string =>
			one.called ?? p.name(one.class!);
		const list = (some: ReadonlyArray<string>): string =>
			[...new Set(some)].join(" and ");
		for (const one of inner) {
			if (one.kind === "auth" && isAuthFirst) continue;
			// v5 runs a guard that is on both once, where the controller has it.
			if (one.class && outer.some((other) => other.class === one.class))
				continue;
			const behind = outer.filter(
				(other) =>
					other.kind !== "auth" && other.priority > one.priority,
			);
			if (behind.length === 0 || told.has(one.named!)) continue;
			told.add(one.named!);
			const others = list(behind.map(name));
			const isOne = !others.includes(" and ");
			const order = [...behind, ...inner]
				.sort((a, b) => a.priority - b.priority)
				.map(name);
			report(
				"changed",
				"guard-status",
				one.at!,
				`${name(one)} (priority ${one.priority}) ran before ${list(behind.map((other) => `${name(other)} (${other.priority})`))} of the controller. v5 asks the controller's guards first: the same callers get in, but ${others} now also ${isOne ? "runs" : "run"} for those ${name(one)} refuses, and ${name(one)} no longer runs for those ${others} ${isOne ? "refuses" : "refuse"}.`,
				`To keep v4's order, move ${others} from the controller to every one of its routes, here in the order ${[...new Set(order)].join(", ")}. A route without ${isOne ? "it" : "them"} is open to callers ${isOne ? "it refuses" : "they refuse"}: look at each one, and at those added later.`,
			);
		}
	}

	/** Whether v5 asks for the caller before the guards of this controller. */
	private isAuthFirst(owner: Class): boolean {
		return (
			this.app.authenticates ||
			this.chain.guards(owner).some(({ kind }) => kind === "auth")
		);
	}

	/**
	 * Say which priorities the code does not tell, where another guard or
	 * interceptor is there to run before or after. Once for a controller.
	 */
	private unclear(
		uses: ReadonlyArray<GuardUse | InterceptorUse>,
		decorator: "Guard" | "Interceptor",
		handler: string,
		told: Set<TS.Node>,
		report: Report,
	): boolean {
		const { p } = this;
		const found = uses.filter(
			(one) =>
				one.unclear && uses.some((other) => other.class !== one.class),
		);
		for (const { class: node, unclear } of found) {
			if (told.has(node!)) continue;
			told.add(node!);
			const name = p.name(node!);
			const isDecorated = p.v4(node!, decorator).length > 0;
			const { by, at } = unclear!;
			const place = at && p.place(at);
			report(
				"blocked",
				"unknown-code",
				node!,
				by === "decorator"
					? `The priority in @${decorator}() of ${name} is not a number in the code, so its order on ${handler} is not known.`
					: place
						? `${place.file}:${place.line} may set the \`priority\` of ${name}, so its order on ${handler} is not known.`
						: `The \`priority\` of ${name} is not a number in the code, so its order on ${handler} is not known.`,
				by === "decorator"
					? `Write the number there, as in @${decorator}({ priority: 10 }).`
					: decorator === "Interceptor"
						? "Write the number in the field, as in priority = 10. Nothing else may set it."
						: isDecorated
							? "Write the number v4 sorts it by in the decorator, as in @Guard({ priority: 10 }), and take away what sets it in the class."
							: `Write the number in the field, as in priority = 10. Nothing else may set it.${by === "made" ? " Or write @Guard({ priority: 10 }) on the class: v4 counts that over what the constructor does." : ""}`,
			);
		}
		return found.length > 0;
	}

	/**
	 * v4 runs the interceptors around the guards, v5 behind them. The message
	 * names no route, so the report says it once for all of them.
	 */
	private behindGuards(
		owner: Class,
		member: TS.MethodDeclaration,
		at: TS.Node,
		report: Report,
	): void {
		const { p, chain } = this;
		const uses = [
			...chain.interceptors(owner),
			...chain.interceptors(member),
		];
		if (
			uses.length === 0 ||
			chain.asked(this.targets(owner, member)).length === 0
		)
			return;
		const names = (some: typeof uses): string =>
			[...new Set(some.map((one) => p.name(one.class)))].join(", ");
		const refusing = uses.filter((one) => {
			const method = this.classes.method(one.class, "intercept");
			return method?.body && readIntercept(p, method).refuses;
		});
		const about = names(uses);
		report(
			"changed",
			"express-interceptor",
			at,
			`${about} ran before the guards in v4. v5 runs the guards first, so an interceptor no longer sees the callers they refuse: its log or count misses them.${refusing.length > 0 ? " Where it throws before next.handle(), these callers get the guard's 401 or 403 instead of its error." : ""}`,
			"If they have to be seen, do it in a middleware, which v5 runs before the guards: middleware: [count] in the route's options, or in createApp() for every route.",
			about,
		);
	}

	/** A route whose first guard is not the one that asks for a caller. */
	private refusal(
		owner: Class,
		member: TS.MethodDeclaration,
		told: Set<TS.Node>,
		report: Report,
	): void {
		const { p, chain } = this;
		const asked = chain.asked([owner, member]);
		const [first] = asked;
		if (!first?.at || first.kind === "auth") return;
		// Those v5 asks after it knows who is calling.
		const isAuthFirst = this.isAuthFirst(owner);
		const auth = asked.findIndex((one) =>
			// createApp() asks on every route where a guard needs a caller.
			this.app.authenticates
				? chain.needsCaller([one])
				: one.kind === "auth",
		);
		const late = new Set(
			asked
				.slice(0, Math.max(auth, 0))
				.flatMap((one) =>
					one.class && (isAuthFirst || one.at?.parent !== owner)
						? [p.name(one.class)]
						: [],
				),
		);
		// The controller's guard is told once, and again where a route asks for the caller.
		const about = late.size > 0 ? asked[auth].named! : first.at;
		if (told.has(first.at) && told.has(about)) return;
		told.add(first.at).add(about);
		const reader = [owner, member]
			.flatMap((target) => chain.guards(target))
			.find(
				(one) =>
					one.class &&
					!chain.asksCaller(one.class) &&
					chain.readsCaller(one.class),
			);
		report(
			"changed",
			"guard-status",
			first.at,
			`An anonymous caller refused here got 403 from 4.x, or from a guard of your own also with @expressots/compat 5, and will get 401.${late.size > 0 ? ` v5 asks who is calling first, so ${[...late].join(" and ")} no longer ${late.size > 1 ? "see" : "sees"} a caller who is not signed in.` : ""}${reader ? ` ${p.name(reader.class!)} reads the caller, so it will refuse every anonymous one.` : ""}`,
			`To answer 401 already in v4, write @RequireAuthentication() below it${first.priority < 100 ? ` and take the priority ${first.priority} away` : ""}: the lowest guard runs first.`,
		);
	}

	/**
	 * The interceptors around a route: v5 runs the controller's outside the
	 * route's, and v4 sorts them together. `told` holds what the controller's
	 * other routes said already.
	 */
	private wrapped(
		owner: Class,
		member: TS.MethodDeclaration,
		handler: string,
		told: Set<TS.Node>,
		report: Report,
	): void {
		const { p, chain } = this;
		const own = chain.interceptors(member);
		const outer = chain.interceptors(owner);
		const all = [...outer, ...own];
		const at = (own[0] ?? outer[0])?.named;
		if (all.length < 2 || told.has(at)) return;
		told.add(at);
		if (this.unclear(all, "Interceptor", handler, told, report)) return;
		const [order, other] = chain.orders(owner, member);
		if (other) {
			const list = (uses: typeof order): string =>
				uses.map((one) => p.name(one.class)).join(", ");
			const isCall = order.some(({ depends }) => depends === "call");
			const call = InterceptorSetup.of(p).unclear();
			const place = call && p.place(call);
			const where = place ? ` in ${place.file}:${place.line}` : "";
			const first = order.find(({ depends }) => depends)!;
			return report(
				"blocked",
				"express-interceptor",
				at,
				`v4 counts the priority in @Interceptor() only for a class that setupInterceptorsForExpress() finds, and the code does not say ${isCall ? `whether the call${where} runs` : `which classes the call${where} is given`}. On ${handler}, v4 runs ${list(order)} ${isCall ? "if it does" : `with ${p.name(first.class)} among them`}, and ${list(other)} if not.`,
				`${isCall ? "Call it in configureServices() without a condition" : "Write the classes out in customInterceptors"}, or give ${p.name(first.class)} the field priority = ${first.priority}, which v4 always counts.`,
			);
		}
		const [inner] = own;
		const outside = outer[outer.length - 1];
		if (inner && outside && inner.priority < outside.priority)
			report(
				"blocked",
				"express-interceptor",
				inner.named,
				`${p.name(inner.class)} on ${handler} has the priority ${inner.priority} and runs outside ${p.name(outside.class)} (${outside.priority}) of the controller. v5 runs the controller's outside.`,
				"Put both on the route, or give them priorities in the order controller, route.",
			);
	}

	private interceptorList(
		args: ReadonlyArray<TS.Expression>,
		report: Report,
	): void {
		for (const arg of args) {
			if (this.p.classOf(arg)) continue;
			// A name from the table is reported by name.
			const name = this.p.origin(arg)?.name ?? this.p.v4Call(arg);
			if (name && NO_V5_FORM[name]) continue;
			report(
				"blocked",
				"unknown-code",
				arg,
				`upgrade does not know the interceptor \`${short(arg.getText())}\` in @UseInterceptors().`,
				"Name an interceptor class, as in @UseInterceptors(TimingInterceptor).",
			);
		}
	}

	private guardList(
		args: ReadonlyArray<TS.Expression>,
		report: Report,
	): void {
		for (const arg of args) {
			if (this.p.classOf(arg)) continue;
			const call = this.p.v4Call(arg);
			if (call === "RequireAuth" || call === "RequireRole") continue;
			if (call === "combineGuards") {
				this.guardList((arg as TS.CallExpression).arguments, report);
				continue;
			}
			// A name from the table is reported by name.
			if (call && NO_V5_FORM[call]) continue;
			report(
				"blocked",
				"unknown-code",
				arg,
				`upgrade does not know the guard \`${short(arg.getText())}\` in @UseGuards().`,
				"Name a guard class, as in @UseGuards(ApiKeyGuard).",
			);
		}
	}

	private guard(node: Class, report: Report): void {
		const { p } = this;
		const name = p.name(node);
		const method = this.classes.method(node, "canActivate");
		const fix =
			'Read only context.principal and context.route.params. For a header, keep the guard on v4 or write a v5 guard: { name, check(context) } reads context.request.headers.get("x-api-key").';
		if (!method || method.parameters.length > 1)
			return report(
				"blocked",
				"express-guard",
				method ?? node,
				method
					? `${name}.canActivate takes Express's request, response and next. v5 gives a guard one context with a Fetch \`Request\`.`
					: `${name} is used as a guard and has no canActivate() of its own.`,
				method
					? `Write canActivate(context: GuardContext), and return true or false. ${fix}`
					: "Write canActivate(context: GuardContext) in the class itself.",
			);
		if (this.classes.method(node, "check"))
			report(
				"blocked",
				"unknown-code",
				node,
				`${name} has a method check() of its own, and that is what v5 calls instead of canActivate().`,
				"Rename it.",
			);
		p.walk(method, (child) => {
			if (p.ts.isFunctionLike(child)) return false;
			if (p.ts.isThrowStatement(child))
				report(
					"changed",
					"guard-status",
					child,
					`${name} throws. v4 answered 403 for any error in a guard; v5 answers an AppError with its own status, and any other with 500.`,
					"Return false to refuse, and v5 sends 401 or 403.",
				);
			return true;
		});
		const asks = this.chain.asksCaller(node);
		if (asks) this.signedIn(asks, name, report);
		this.verdicts(method, name, asks, report);
		const [context] = method.parameters;
		for (const use of context ? this.uses(context, method) : []) {
			if (use.name === "principal") {
				if (use.next && use.next !== "isAuthenticated")
					this.principalMember(use.node, use.next, name, report);
				continue;
			}
			if (use.name === "route" && use.next === "params") {
				if (this.hasName(method, "params"))
					report(
						"blocked",
						"unknown-code",
						use.node,
						`${name}.canActivate has a variable \`params\`, the name v5 gives route.params.`,
						"Give the variable another name, or read context.route.params where it is used.",
					);
				continue;
			}
			report(
				"blocked",
				"express-guard",
				use.node,
				`${name}.canActivate reads \`${use.name ? `context.${use.name}${use.next ? `.${use.next}` : ""}` : "the whole context"}\`, which is v4's. v5 gives a guard a Fetch \`Request\`.`,
				fix,
			);
			break;
		}
		p.walk(method, (child) => {
			if (
				p.ts.isCallExpression(child) &&
				child.arguments.length > 0 &&
				p.ts.isPropertyAccessExpression(child.expression) &&
				child.expression.name.text === "deny" &&
				p.origin(child.expression.expression)?.name === "GuardResult"
			)
				report(
					"blocked",
					"express-guard",
					child,
					`${name} refuses with an error of its own. A v5 guard answers true or false, and v5 sends 401 or 403.`,
					"Use GuardResult.deny() with no argument.",
				);
		});
	}

	/** A guard that asks `isAuthenticated()`: v5 asks whether there is a principal. */
	private signedIn(asks: CallerReading, name: string, report: Report): void {
		const { questions, unread, early } = asks;
		const doubt = questions[0] && this.v4Provider.doubt(asks);
		if (doubt)
			report(
				"blocked",
				"no-v5-form",
				questions[0].node,
				`${name} asks isAuthenticated(), and ${doubt.why}. v5 has no such method: whom authenticate() returns is signed in.`,
				doubt.fix,
			);
		for (const node of unread)
			report(
				"blocked",
				"no-v5-form",
				node,
				`${name} takes isAuthenticated() and does not await its answer here. In v4 that is a promise, which counts as yes for every caller; v5 has no such method.`,
				"Await it, in canActivate() itself: await context.principal.isAuthenticated().",
			);
		if (early)
			report(
				"blocked",
				"no-v5-form",
				early,
				`${name} reads \`${short(early.getText())}\` for an anonymous caller too: isAuthenticated() has not refused them there. In v4 they have a principal, in v5 there is none.`,
				"Ask first: if (!(await context.principal.isAuthenticated())) return false; and read the principal below that.",
			);
	}

	/** v4 lets in for whatever is truthy and for a `GuardResult` that allows, v5 for `true` alone. Behind an `any`, nobody sees which it is. */
	private verdicts(
		method: TS.MethodDeclaration,
		name: string,
		asks: CallerReading | undefined,
		report: Report,
	): void {
		const { p } = this;
		const { ts, checker } = p;
		p.walk(method.body!, (child) => {
			if (ts.isFunctionLike(child) || ts.isClassLike(child)) return false;
			if (!ts.isReturnStatement(child) || !child.expression) return true;
			// `details.isStaff as boolean` is still what the field holds.
			const given = p.unwrap(child.expression);
			if (asks?.questions.some(({ call }) => call === given)) return true;
			let type = checker.getTypeAtLocation(given);
			if (/^Promise(Like)?$/.test(type.getSymbol()?.getName() ?? ""))
				[type = type] = checker.getTypeArguments(
					type as TS.TypeReference,
				);
			if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
				report(
					"blocked",
					"express-guard",
					child,
					`${name} returns \`${short(child.expression.getText())}\`, whose type is any. v5 lets a caller in for true alone, and refuses all others. v4 also let in for 1, "yes" or another truthy value, and for a GuardResult that allows.`,
					"Return true or false. Compare a field with the value that lets in: return details.isStaff === true, or === 1 where it holds that. Give a helper the type, and no GuardResult: decide(ok: boolean): boolean.",
				);
			return true;
		});
	}

	/** Whether a method declares a name that a destructured `params` would hide or meet. */
	private hasName(method: TS.MethodDeclaration, name: string): boolean {
		const { ts } = this.p;
		if (!method.parameters.some((one) => !ts.isIdentifier(one.name)))
			return false;
		let found = false;
		this.p.walk(method, (child) => {
			if (
				(ts.isVariableDeclaration(child) ||
					ts.isParameter(child) ||
					ts.isBindingElement(child)) &&
				child.name.getText() === name
			)
				found = true;
		});
		return found;
	}

	private interceptor(node: Class, report: Report): void {
		const { p } = this;
		const name = p.name(node);
		const method = this.classes.method(node, "intercept");
		const fix =
			"Take that out, so that it only calls next.handle(), and run upgrade again with --write. Once it is on v5, put it back: intercept(context, next) has context.request and context.route there. Headers of the answer belong in a middleware.";
		if (!method)
			return report(
				"blocked",
				"express-interceptor",
				node,
				`${name} is used as an interceptor and has no intercept() of its own.`,
				"Write intercept(context, next) in the class itself.",
			);
		const [context, next] = method.parameters;
		const read = context && this.uses(context, method)[0];
		const other =
			next &&
			this.uses(next, method).find((use) => use.name !== "handle");
		if (read ?? other)
			report(
				"blocked",
				"express-interceptor",
				(read ?? other)!.node,
				read
					? `${name}.intercept reads \`context${read.name ? `.${read.name}` : ""}\`, which is v4's and built on Express.`
					: `${name}.intercept uses \`next\` for something other than next.handle().`,
				fix,
			);
		else if (next && !this.p.ts.isIdentifier(next.name))
			report(
				"blocked",
				"unknown-code",
				next,
				`${name}.intercept takes \`${next.name.getText()}\` out of next. v5's next is a function.`,
				"Write intercept(context, next), and call next.handle().",
			);
		else this.interceptorResult(method, name, report);
	}

	/** What would make v5 give another answer than v4: see `intercept.ts`. */
	private interceptorResult(
		method: TS.MethodDeclaration,
		name: string,
		report: Report,
	): void {
		const { differences, catches } = readIntercept(this.p, method);
		for (const { node, message, fix } of differences)
			report(
				"blocked",
				"express-interceptor",
				node,
				`${name}.intercept ${message}`,
				fix,
			);
		if (catches && differences.length === 0)
			report(
				"changed",
				"express-interceptor",
				catches,
				`${name}.intercept catches errors. v4 never gave it the handler's; v5 will, so what it does with an error runs for those too. The caller gets the same answer.`,
				"Check that it may run for every error of a handler: a log or a count gets more entries.",
			);
	}

	// ── Providers, injection and lifetimes ─────────────────────────────

	private provider(node: Class, report: Report): void {
		const { p, classes } = this;
		const name = p.name(node);
		for (const { args, node: at, origin } of p.v4(
			node,
			"provide",
			"provideSingleton",
			"provideTransient",
		)) {
			const token = args[0]
				? classes.token(args[0])
				: ({ kind: "class", class: node } as Token);
			if (token.kind === "text") this.stringToken(token.text, at, report);
			else if (token.kind !== "class")
				report(
					"blocked",
					"unknown-code",
					at,
					`upgrade does not know the token \`${args[0].getText()}\` in @${origin.name}().`,
					`Name the class: @${origin.name}(${name}).`,
				);
		}

		const lifetime = classes.lifetime(node);
		const once = this.madeOnce(node);
		if (once) {
			const data =
				once === "one per application in both"
					? []
					: classes.dataFields(node);
			if (data.length > 0)
				report(
					"blocked",
					"request-scope",
					node,
					`${name} ${keeps(data)}. v4 made a new one each time; v5 makes one per application, which every caller would share.`,
					"Move the data into a local variable, or into a @provideSingleton() class if one instance may serve every caller.",
				);
			for (const { token, node: at } of classes.injections(node)) {
				if (token.kind !== "class") continue;
				const injected = classes.providerOf(token.class);
				const found = classes.lifetime(injected);
				if (found.scope !== "request") continue;
				const cause = p.name(found.cause ?? injected);
				report(
					"blocked",
					"request-scope",
					at,
					`${name} is made once per application but injects ${p.name(injected)}, made per request because ${found.cause && found.cause !== injected ? cause : "it"} ${found.reason ?? "is"} (EXP1003).`,
					`Mark ${cause} @provideSingleton() if one instance may serve every caller, or pass its data as an argument.`,
				);
			}
		} else if (
			lifetime.scope === "request" &&
			p.v4(node, "provide").length > 0 &&
			!classes.controllers.has(node)
		) {
			const [hook] = ["bootstrap", "shutdown"].filter((method) =>
				classes.method(node, method),
			);
			if (hook)
				report(
					"blocked",
					"request-scope",
					node,
					`${name} has ${hook}(), which v5 runs only on a class made once per application, and ${name} ${lifetime.reason}.`,
					`Mark ${name} @provideSingleton() if one instance may serve every caller.`,
				);
			else
				report(
					"changed",
					"request-scope",
					node,
					`${name} ${lifetime.reason}, so it stays one per request, as in v4.`,
					`If it should live as long as the application, mark it @provideSingleton().`,
				);
		}
	}

	/** Why v5 makes one instance for the whole application, if it does whatever the class says. */
	private madeOnce(node: Class): string | undefined {
		if (this.p.v4(node, "provideSingleton").length > 0)
			return "one per application in both";
		return this.classes.isHandler(node) ||
			this.classes.guards.has(node) ||
			this.classes.interceptors.has(node)
			? "one per application in v5"
			: undefined;
	}

	private stringToken(text: string, at: TS.Node, report: Report): void {
		const name = text.replace(/[^\w]/g, "") || "Service";
		const instead = V4_TOKENS.get(name);
		if (instead)
			return report(
				"blocked",
				"string-token",
				at,
				`${text} is v4's own, and v5 has nothing under it.`,
				`${instead}.`,
			);
		const token = name.replace(/^I(?=[A-Z])/, "");
		report(
			"blocked",
			"string-token",
			at,
			`${text} is a string or symbol token; v5 has none.`,
			`Use a class as the token: export abstract class ${token} { … }, then @provide(${token}) on a class that implements it, and @inject(${token}) here. Write implements, not extends: v4 refuses to start with a base class that has no decorator (EXP1002). A plain value becomes a property of that class.`,
		);
	}

	private construction(node: Class, report: Report): void {
		const { p, classes } = this;
		const { ts } = p;
		const name = p.name(node);
		for (const { token, node: at } of classes.injections(node)) {
			if (token.kind === "text") this.stringToken(token.text, at, report);
			else if (
				token.kind === "framework" &&
				token.name !== "Logger" &&
				token.name !== "EventEmitter"
			)
				report(
					"blocked",
					"no-v5-form",
					at,
					`${name} injects ${token.name} of @expressots/core, which nothing provides in v5.`,
					`Make a class of your own that creates it, mark it @provideSingleton(), and inject that.`,
				);
			else if (token.kind === "unknown")
				report(
					"blocked",
					"unknown-code",
					at,
					`upgrade cannot tell what ${name} injects for \`${short(at.getText())}\`.`,
					"Name a class of the project: @inject(UserRepository).",
				);
		}

		const constructor = classes.constructorOf(node);
		if (constructor) this.constructorBody(constructor, name, report);

		const base = classes.baseOf(node);
		if (base && this.hasV4(base)) this.extending(node, base, report);
		this.unreadBase(node, report);

		p.walk(node, (child) => {
			if (
				!ts.isPropertyAccessExpression(child) ||
				EMITTER.has(child.name.text)
			)
				return;
			// v4's own class, not another library's of the same name.
			const type = p.checker.getTypeAtLocation(child.expression);
			if (
				type.getSymbol()?.getName() !== "EventEmitter" ||
				!type.getProperty("emitAndWait")
			)
				return;
			report(
				"blocked",
				"event-options",
				child,
				`${name} calls ${child.name.text}() of the event emitter. v5's has only emit().`,
				child.name.text === "emitMany"
					? "Call await emit(event) for each event."
					: "Use await emit(event).",
			);
		});
	}

	/**
	 * A base class with v4 decorators. v4 applies its guards and interceptors
	 * to a controller that extends it, and to a method that overrides one of
	 * its own, so the fix takes them along.
	 */
	private extending(node: Class, base: Class, report: Report): void {
		const { p, classes } = this;
		const name = p.name(node);
		const bases = classes.bases(node);
		const around = (target: TS.Node): Array<string> =>
			p
				.v4(
					target,
					"RequireAuthentication",
					"RequireRoles",
					"UseGuards",
					"UseInterceptors",
				)
				.map((one) => one.node.getText());
		const isServed = classes.controllers.has(node);
		// v4 runs what the highest class names first, and of one class the lowest.
		const onClass = isServed
			? bases.flatMap((one) =>
					around(one).map((text) => ({ text, from: p.name(one) })),
				)
			: [];
		const own = new Set(node.members.map((one) => one.name?.getText()));
		const inherited = isServed
			? bases.flatMap((one) =>
					one.members.map((member) => ({
						name: member.name?.getText() ?? "",
						decorators: around(member),
						isRoute:
							p.v4(member, ...Object.keys(ROUTE_DECORATORS))
								.length > 0,
					})),
				)
			: [];
		const onMethods = inherited.filter(
			(one) => own.has(one.name) && one.decorators.length > 0,
		);
		const routes = [
			...new Set(
				inherited
					.filter((one) => one.isRoute && !own.has(one.name))
					.map((one) => `${one.name}()`),
			),
		];
		const applied = [
			...onClass.map(({ text, from }) => `${text} of ${from}`),
			...onMethods.map(
				(one) => `${one.decorators.join(" ")} on ${one.name}()`,
			),
		];
		const reached = [node, ...node.members].flatMap((member) =>
			p.ts.isMethodDeclaration(member) &&
			(onClass.length > 0 ||
				onMethods.some((one) => one.name === member.name.getText()))
				? this.routesOf(node, member)
				: [],
		);
		const isEmpty = bases.every(({ members }) => members.length === 0);
		const isAbstract = base.modifiers?.some(
			({ kind }) => kind === p.ts.SyntaxKind.AbstractKeyword,
		);
		report(
			"blocked",
			"unknown-code",
			node,
			[
				`${name} extends ${p.name(base)}, which has v4 decorators of its own${bases.length > 1 && !this.hasOwnV4(base) ? ", or extends a class that has" : ""}.`,
				applied.length > 0 &&
					`v4 applies them here too: ${applied.join(", ")}${reached.length > 0 ? `, on ${reached.join(", ")}` : ""}.`,
				routes.length > 0 &&
					`${name} also serves the routes it inherits: ${routes.join(", ")}.`,
			]
				.filter(Boolean)
				.join(" "),
			[
				onClass.length > 0 &&
					`First write on ${name} itself, right above \`class\`: ${onClass.map(({ text }) => text).join(" ")}.`,
				onMethods.length > 0 &&
					`Write ${onMethods.map((one) => `${one.decorators.join(" ")} on ${name}.${one.name}()`).join(", ")}.`,
				applied.some((one) => /@(Require|UseGuards)/.test(one)) &&
					"Without them these routes are open to callers v4 refuses.",
				routes.length > 0 &&
					`Move ${routes.join(", ")} into ${name}, with every decorator.`,
				isEmpty
					? `Take \`extends ${p.name(base)}\` away.`
					: isAbstract
						? `Move what else ${name} uses of ${p.name(base)} to a class marked @provide(), and inject that instead of extending.`
						: `Inject ${p.name(base)} instead of extending it.`,
			]
				.filter(Boolean)
				.join(" "),
		);
	}

	/** An `extends` upgrade cannot follow may bring guards, routes and injected fields, and v5 would drop them without a word. */
	private unreadBase(node: Class, report: Report): void {
		const { p, classes } = this;
		const found = classes.unreadBase(node);
		if (!found) return;
		const isServed = classes.controllers.has(node);
		const isAround =
			classes.guards.has(node) || classes.interceptors.has(node);
		// What a package's class does for a service, it still does in v5.
		if (found.isPackage && !isServed && !isAround) return;
		const name = p.name(node);
		const base = short(found.base.getText());
		report(
			"blocked",
			"unknown-code",
			found.base,
			`${name} extends \`${base}\`${found.owner === node ? "" : ` through ${p.name(found.owner)}`}, ${found.isPackage ? "a class of another package" : "which upgrade cannot follow to a class"}. ${isServed ? "v4 applies the guards and interceptors of a base class to these routes, and serves the routes it has" : "v4 fills the fields it injects"}; v5 does neither.`,
			[
				isServed
					? `Look in \`${base}\`, and in what that extends, for @RequireAuthentication(), @RequireRoles(), @UseGuards() and @UseInterceptors(), on the class and on methods ${name} overrides, and for routes. Write each on ${name} itself: without them these routes are open to callers v4 refuses.`
					: `Look in \`${base}\`, and in what that extends, for @inject() and for checks that use such a field, and write them in ${name}.`,
				found.isPackage
					? "Then take `extends` away."
					: "Then take `extends` away, or name the class: extends StaffPages.",
			].join(" "),
		);
	}

	/** A v5 Authenticator is not rewritten: what v4 injects into a class above it would be missing. */
	authenticatorBase(node: Class, report: Report): void {
		const { p, classes } = this;
		const bad = classes.bases(node).find((one) => this.hasOwnV4(one));
		if (!bad) return this.unreadBase(node, report);
		report(
			"blocked",
			"auth-provider",
			node,
			`${p.name(node)} extends ${p.name(bad)}, which has v4 decorators: v5 does not fill the fields v4 injects there.`,
			`Write what ${p.name(node)} uses of ${p.name(bad)} in ${p.name(node)} itself, with inject() of "@expressots/core/next", and take \`extends\` away.`,
		);
	}

	/** The routes a method serves, as findings name them. */
	private routesOf(
		owner: Class,
		member: TS.MethodDeclaration,
	): Array<string> {
		const { p } = this;
		const [controller] = p.v4(owner, "controller");
		const prefix = p.literal(controller?.args[0]);
		return p
			.v4(member, ...Object.keys(ROUTE_DECORATORS))
			.map(({ origin, args }) => {
				const own = p.literal(args[0]);
				return `${ROUTE_DECORATORS[origin.name]} ${joinPath(
					this.app.prefix,
					this.version(owner, member),
					typeof prefix === "string" ? prefix : "*path",
					typeof own === "string" ? own : "*path",
				)}`;
			});
	}

	private hasOwnV4(node: Class): boolean {
		return [node, ...node.members].some(
			(target) =>
				this.p.v4(target).length > 0 &&
				!(target === node && this.classes.injectableBases.has(node)),
		);
	}

	/** Whether a class, or anything in it, has a v4 decorator: a guard on a base class's route counts. */
	private hasV4(node: Class): boolean {
		const base = this.classes.baseOf(node);
		return this.hasOwnV4(node) || (base !== undefined && this.hasV4(base));
	}

	/**
	 * A decorator of the project that stands for one of v4's, as in
	 * `const Admin = () => RequireRoles("admin")`. Not seeing it would drop
	 * a guard, so it blocks. So does any other around a method v5 calls with
	 * other arguments: a check of `args[0]` in it would never match again.
	 */
	private wrappers(node: Class, report: Report): void {
		const { p } = this;
		const { ts } = p;
		for (const target of [node, ...node.members])
			for (const decorator of p.allDecorators(target)) {
				const called = ts.isCallExpression(decorator.expression)
					? decorator.expression.expression
					: decorator.expression;
				const api = p.origin(called)?.api;
				if (api === "v4" || api === "v5") continue;
				const shown = `@${short(called.getText())} on ${this.memberName(node, decorator)}`;
				const declared = p.declarationOf(called);
				const own =
					declared && p.files.includes(declared.getSourceFile());
				if (own && this.reachesV4(called, new Set()))
					report(
						"blocked",
						"unknown-code",
						decorator,
						`${shown} is a decorator of the project that uses v4's own, so it may hide a guard.`,
						"Write the ExpressoTS decorators it stands for in its place.",
					);
				else if (own && this.isAround(node, target))
					report(
						"blocked",
						"unknown-code",
						decorator,
						`${shown} is a decorator of the project. v4 gave the method its parameters one by one and v5 gives it one object, so a check the decorator makes on its arguments would stop working without an error.`,
						"Move what it checks into the method, or into a class with canActivate() named in @UseGuards(), and take the decorator away.",
					);
				else if (!own && this.classes.controllers.has(node))
					report(
						"blocked",
						"unknown-code",
						decorator,
						`${shown} comes from another package, so upgrade cannot see whether it applies a guard.`,
						"Write the ExpressoTS decorators it stands for in its place, or put it on the service the handler calls.",
					);
			}
	}

	/** Whether a decorator here can wrap a route, or what a guard or an interceptor runs. */
	private isAround(node: Class, target: TS.Node): boolean {
		const { classes, p } = this;
		return (
			(target === node && classes.controllers.has(node)) ||
			p.v4(target, ...Object.keys(ROUTE_DECORATORS)).length > 0 ||
			(classes.guards.has(node) &&
				(target === node ||
					target === classes.method(node, "canActivate"))) ||
			(classes.interceptors.has(node) &&
				(target === node ||
					target === classes.method(node, "intercept")))
		);
	}

	/** Whether a project's function or constant uses v4, through the ones it calls. */
	private reachesV4(node: TS.Expression, seen: Set<TS.Declaration>): boolean {
		const { p } = this;
		const found = p.declarationOf(node);
		if (
			!found ||
			seen.has(found) ||
			!p.files.includes(found.getSourceFile())
		)
			return false;
		seen.add(found);
		let reaches = false;
		p.walk(found, (child) => {
			if (reaches || p.ts.isTypeNode(child)) return false;
			if (p.ts.isIdentifier(child))
				reaches =
					p.origin(child)?.api === "v4" ||
					this.reachesV4(child, seen);
			return true;
		});
		return reaches;
	}

	/** The constructor loses its parameters: its code may reach them only through `this`. */
	private constructorBody(
		constructor: TS.ConstructorDeclaration,
		name: string,
		report: Report,
	): void {
		const { ts, checker } = this.p;
		const parameters = new Set(
			constructor.parameters.map((parameter) =>
				checker.getSymbolAtLocation(parameter.name),
			),
		);
		let found: TS.Node | undefined;
		this.p.walk(constructor.body!, (node) => {
			if (found) return false;
			if (
				ts.isCallExpression(node) &&
				node.expression.kind === ts.SyntaxKind.SuperKeyword &&
				node.arguments.length > 0
			)
				found = node;
			else if (ts.isIdentifier(node)) {
				const symbol = checker.getSymbolAtLocation(node);
				if (
					symbol &&
					parameters.has(symbol) &&
					!(
						ts.isPropertyAccessExpression(node.parent) &&
						node.parent.name === node
					)
				)
					found = node;
			}
			return true;
		});
		if (found)
			report(
				"blocked",
				"unknown-code",
				found,
				ts.isCallExpression(found)
					? `The constructor of ${name} passes arguments to super(). v5 creates a class with no arguments.`
					: `The constructor of ${name} uses its parameter \`${found.getText()}\` directly. In v5 it is a field.`,
				ts.isCallExpression(found)
					? "Inject what the base class does instead of extending it."
					: `Read it through this, as in this.${found.getText()}.`,
			);
	}

	// ── Events and life cycle ──────────────────────────────────────────

	private handler(node: Class, report: Report): void {
		const { p } = this;
		const name = p.name(node);
		for (const { args, node: at, origin } of p.v4(
			node,
			"OnEvent",
			"OnEvents",
			"When",
		)) {
			if (origin.name === "When") {
				report(
					"blocked",
					"event-options",
					at,
					`${name} has @When(), which v5 does not have.`,
					"Test the condition at the start of handle().",
				);
				continue;
			}
			if (origin.name === "OnEvents") {
				report(
					"blocked",
					"event-options",
					at,
					`${name} handles several events with @OnEvents(). v5 has one @onEvent() per event.`,
					"Write one handler class with @OnEvent() for each event.",
				);
				continue;
			}
			if (!args[0] || !p.classOf(args[0]))
				report(
					"blocked",
					"unknown-code",
					at,
					`upgrade cannot find the event class of ${name}.`,
					"Name a class of the project: @OnEvent(UserCreatedEvent).",
				);
			const options = p.literal(args[1]);
			if (options === undefined) continue;
			const known =
				typeof options === "object" &&
				options !== null &&
				Object.entries(options).every(
					([key, value]) =>
						key === "priority" && typeof value === "number",
				);
			if (!known)
				report(
					"blocked",
					"event-options",
					at,
					`@OnEvent(${args.map((arg) => short(arg.getText())).join(", ")}) of ${name}: v5 has only \`priority\`, a number.`,
					"Retry inside handle() or use a queue, and leave only { priority: 10 }.",
				);
		}
	}

	private lifecycle(node: Class, report: Report): void {
		const shutdown = this.classes.method(node, "shutdown");
		const [signal] = shutdown?.parameters ?? [];
		if (shutdown && signal && this.uses(signal, shutdown).length > 0)
			report(
				"changed",
				"shutdown-signal",
				signal,
				`${this.p.name(node)}.shutdown reads \`${signal.name.getText()}\`. v5 passes no argument.`,
				"Do the same for every signal, or listen with process.on() yourself.",
			);
	}

	// ── Everything else that comes from ExpressoTS ─────────────────────

	/** What a route with `@FileUpload()` has that is easily lost when it is written by hand. */
	private uploadNeeds(node: TS.Node): string {
		const { p } = this;
		const { ts } = p;
		const call = node.parent;
		if (!ts.isCallExpression(call) || !ts.isDecorator(call.parent))
			return "";
		const size = this.fileSize(call.arguments[1]) ?? this.globalFileSize();
		const member = call.parent.parent;
		const [http] = p.v4(member, "Http");
		const isCreated = http
			? this.status(http.args[0]) === 201
			: p.v4(member, "Post").length > 0;
		const [fields] = call.arguments;
		const isAny =
			fields &&
			ts.isObjectLiteralExpression(fields) &&
			fields.properties.some((one) => one.name?.getText() === "any");
		return [
			!isAny && " v4 refuses files in other fields, v5 does not.",
			size &&
				` v4 refuses a file over limits.fileSize, \`${short(size.getText())}\`, and v5 has no limit for one file: after that check, if (avatar.size > limit) throw new AppError("File too large", 400).`,
			isCreated &&
				" v4 answers 201 and v5 would answer 200: write status: 201 in the options of the route.",
		]
			.filter(Boolean)
			.join("");
	}

	/** `limits.fileSize` of multer's options. */
	private fileSize(
		options: TS.Expression | undefined,
	): TS.Expression | undefined {
		const { ts } = this.p;
		let value = options && this.p.valueOf(options);
		for (const name of ["limits", "fileSize"]) {
			if (!value || !ts.isObjectLiteralExpression(value))
				return undefined;
			const found = value.properties.find(
				(one) => one.name?.getText() === name,
			);
			value =
				found && ts.isPropertyAssignment(found)
					? this.p.valueOf(found.initializer)
					: undefined;
		}
		return value;
	}

	/** The one `Middleware.upload()` sets, where the route names none. */
	private globalFileSize(): TS.Expression | undefined {
		const { p } = this;
		const { ts } = p;
		let found: TS.Expression | undefined;
		for (const file of p.files)
			if (p.isSource(file))
				p.walk(file, (node) => {
					if (
						ts.isCallExpression(node) &&
						ts.isPropertyAccessExpression(node.expression) &&
						node.expression.name.text === "upload"
					)
						found = this.fileSize(node.arguments[0]) ?? found;
				});
		return found;
	}

	/** A value from ExpressoTS that no rule knows blocks: `upgrade` does not guess. */
	private unknownNames(owner: TS.Node, report: Report): void {
		const { p } = this;
		const { ts } = p;
		const seen = new Set<string>();
		const visit = (node: TS.Node): boolean => {
			// Types are gone when the code runs; the rewrite follows them.
			if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node))
				return false;
			if (
				ts.isHeritageClause(node) &&
				(node.token === ts.SyntaxKind.ImplementsKeyword ||
					ts.isInterfaceDeclaration(node.parent))
			)
				return false;
			if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node))
				return true;
			const origin = p.origin(node);
			if (origin?.api !== "v4" || seen.has(origin.name)) return true;
			const { name } = origin;
			// Of a base class: the rewrite takes it away.
			if (
				name === "injectable" &&
				this.classes.injectableBases.has(owner as Class)
			)
				return true;
			const shown =
				ts.isCallExpression(node.parent) &&
				ts.isDecorator(node.parent.parent)
					? `@${name}()`
					: name;
			const fix = NO_V5_FORM[name];
			if (fix) {
				seen.add(name);
				report(
					"blocked",
					"no-v5-form",
					node,
					`${this.memberName(owner, node)} uses ${shown}, which has no v5 form.`,
					name === "FileUpload"
						? `${fix}.${this.uploadNeeds(node)}`
						: `${fix}.`,
				);
			} else if (!HANDLED.has(name) && !PLAIN.has(name)) {
				seen.add(name);
				report(
					"blocked",
					"unknown-code",
					node,
					`upgrade does not know what ${shown} of ${origin.module} becomes in v5 (${this.memberName(owner, node)}).`,
					"Take it out of the class, or keep the module on v4.",
				);
			}
			return true;
		};
		p.walk(owner, visit);
	}

	/** `FileController.download`, or the class for what is on the class. */
	private memberName(owner: TS.Node, node: TS.Node): string {
		const { ts } = this.p;
		if (!ts.isClassDeclaration(owner))
			return this.p.path(owner.getSourceFile());
		const name = this.p.name(owner);
		for (let at = node; at !== owner && at.parent; at = at.parent)
			if (at.parent === owner && ts.isClassElement(at) && at.name)
				return `${name}.${at.name.getText()}`;
		return name;
	}
}

/** Whether v4 answers 204 and drops what a handler returns. */
export function isDropped(method: string, status: number | undefined): boolean {
	return (
		status === 204 ||
		(status === undefined && method !== "POST" && method !== "GET")
	);
}

/** One line of code, short enough for a message. */
export function short(text: string, length = 60): string {
	const line = text.replace(/\s+/g, " ");
	return line.length > length ? `${line.slice(0, length - 3)}...` : line;
}
