/**
 * The rules for the application itself: the class that extends
 * `AppExpress`, its hooks, its middleware, and `main.ts`. What they find
 * applies to every route, so it concerns every module.
 */

import type TS from "typescript";
import type { Report } from "./class-rules";
import { short } from "./class-rules";
import type { Class } from "./classes";
import {
	MIDDLEWARE_ENTRY,
	MIDDLEWARE_PRESETS,
	SECURITY_PRESETS,
	V5_MIDDLEWARE,
} from "./names";
import { join } from "./paths";
import { type Project, UNKNOWN } from "./project";

const HOOKS = [
	"globalConfiguration",
	"configureServices",
	"postServerInitialization",
	"serverShutdown",
];
/** Calls on `this.Middleware` that change no response. */
const SILENT_MIDDLEWARE = new Set([
	"addValidation",
	"optimize",
	"analyze",
	"getRecommendations",
	"enableProfiling",
	"disableProfiling",
	"viewMiddlewarePipeline",
	"visualizePipeline",
]);
/** Calls on `this.Middleware`, and the name `--without` accepts their loss by. */
const LOST_MIDDLEWARE: Readonly<Record<string, string>> = {
	session: "session",
	static: "static",
	upload: "upload",
	render: "render",
	addHealthCheck: "health-check",
	addContentNegotiation: "content-negotiation",
};

/** Middleware v4 applies: what it is called, and what a message says of it. */
interface Loss {
	name: string;
	shown: string;
}

export interface AppReading {
	prefix: string;
	authProvider?: Class;
	/** The modules given to `configContainer()`. */
	modules?: TS.Expression;
}

export class AppRules {
	private readonly without: ReadonlySet<string>;
	private readonly dropped: Array<string> = [];
	private readonly reading: AppReading = { prefix: "" };
	private problemJson = false;

	constructor(
		private readonly p: Project,
		private readonly app: Class,
		without: ReadonlyArray<string>,
		private readonly report: Report,
	) {
		this.without = new Set(without.map(slug));
	}

	check(): AppReading {
		const { ts } = this.p;
		for (const member of this.app.members) {
			if (ts.isPropertyDeclaration(member)) {
				if (this.container(member.initializer)) continue;
				if (member.initializer)
					this.report(
						"blocked",
						"unknown-code",
						member,
						`${this.p.name(this.app)} has a field \`${member.name.getText()}\`. In v5 the application is a value, not a class.`,
						"Move it to a const of the file, or to a @provideSingleton() class.",
					);
			} else if (ts.isConstructorDeclaration(member))
				this.hook("constructor", member.body);
			else if (
				ts.isMethodDeclaration(member) &&
				HOOKS.includes(member.name.getText())
			)
				this.hook(member.name.getText(), member.body);
			// Any other method is reported where a hook calls it.
		}
		if (!this.reading.modules)
			this.report(
				"blocked",
				"unknown-code",
				this.app,
				`upgrade cannot find the modules of ${this.p.name(this.app)}.`,
				"List them in this.configContainer([UserModule, …]).",
			);
		if (!this.problemJson)
			this.report(
				"changed",
				"error-shape",
				this.app,
				"Errors are answered as `{ code, error }`. They will be problem documents (application/problem+json).",
				"To make the change in v4 first, call this.Middleware.setErrorHandler({ problemJson: true }) in configureServices().",
			);
		if (this.dropped.length > 0)
			this.report(
				"changed",
				"middleware-dropped",
				this.app,
				`These go, and v5 has nothing in their place: ${[...new Set(this.dropped)].join(", ")}.`,
				"Do it in your proxy if you need it.",
			);
		this.main();
		return this.reading;
	}

	/** `this.configContainer([...], options)`. */
	private container(node: TS.Expression | undefined): boolean {
		if (!node) return false;
		const { ts } = this.p;
		const call = this.p.unwrap(node);
		if (
			!ts.isCallExpression(call) ||
			this.onThis(call) !== "configContainer"
		)
			return false;
		this.reading.modules = call.arguments[0];
		const options = this.p.literal(call.arguments[1]);
		if (
			options !== undefined &&
			(typeof options !== "object" ||
				options === null ||
				Object.keys(options).some(
					(key) =>
						!["controllers", "skipBaseClassChecks"].includes(key),
				))
		)
			this.report(
				"blocked",
				"unknown-code",
				call.arguments[1],
				"configContainer() has container options, which v5 does not have.",
				"Mark each class with @provide(), @provideSingleton() or @provideTransient(), and take the options away.",
			);
		return true;
	}

	/** `this.name(…)` gives `name`; `this.Middleware.add(…)` gives `Middleware.add`. */
	private onThis(call: TS.CallExpression): string | undefined {
		const { ts } = this.p;
		const names: Array<string> = [];
		let node: TS.Expression = call.expression;
		while (ts.isPropertyAccessExpression(node)) {
			names.unshift(node.name.text);
			node = node.expression;
		}
		return node.kind === ts.SyntaxKind.ThisKeyword && names.length > 0
			? names.join(".")
			: undefined;
	}

	private hook(name: string, body: TS.Block | undefined): void {
		const { ts } = this.p;
		for (const statement of body?.statements ?? []) {
			if (
				ts.isEmptyStatement(statement) ||
				(ts.isReturnStatement(statement) && !statement.expression) ||
				this.isContainerAlias(statement)
			)
				continue;
			const call =
				ts.isExpressionStatement(statement) &&
				this.p.unwrap(statement.expression);
			if (call && this.known(name, call)) continue;
			if (this.binding(statement)) continue;
			const own =
				name === "postServerInitialization" ||
				name === "serverShutdown";
			this.report(
				"blocked",
				"app-hook",
				statement,
				own
					? `${this.p.name(this.app)}.${name}() has code of its own, and v5 has no such hook.`
					: `${this.p.name(this.app)}.${name === "constructor" ? "constructor" : `${name}()`} has code upgrade does not know: ${short(statement.getText())}`,
				name === "serverShutdown"
					? "Move it to shutdown() of a @provideSingleton() class that implements IShutdown, and list the class in a module."
					: "Move it to bootstrap() of a @provideSingleton() class that implements IBootstrap, and list the class in a module.",
			);
		}
	}

	/** `const di = this.container.Container;` */
	private isContainerAlias(statement: TS.Statement): boolean {
		const { ts } = this.p;
		return (
			ts.isVariableStatement(statement) &&
			statement.declarationList.declarations.every(
				({ initializer }) =>
					initializer !== undefined &&
					ts.isPropertyAccessExpression(initializer) &&
					initializer.name.text === "Container",
			)
		);
	}

	/** `container.bind(token).to(…)`, wherever the statement does it. */
	private binding(statement: TS.Statement): boolean {
		const { ts } = this.p;
		let bind: TS.CallExpression | undefined;
		this.p.walk(statement, (node) => {
			if (
				ts.isCallExpression(node) &&
				ts.isPropertyAccessExpression(node.expression) &&
				["bind", "rebind"].includes(node.expression.name.text)
			)
				bind ??= node;
		});
		if (!bind) return false;
		const token = bind.arguments[0];
		const text = typeof this.p.literal(token) === "string";
		this.report(
			"blocked",
			text ? "string-token" : "unknown-code",
			bind,
			text
				? `The container binds ${token.getText()}: v5 has no string tokens.`
				: `The container binds \`${token ? short(token.getText()) : ""}\` by hand.`,
			text
				? "Take the binding away, and use a class as the token: @provide(Token) on the implementation, @inject(Token) where it is used."
				: "Take the binding away, and mark the class with @provide(Token), @provideSingleton(Token) or @provideTransient(Token).",
		);
		return true;
	}

	/** A statement the rewrite knows. It may report what it loses. */
	private known(hook: string, node: TS.Expression): boolean {
		const { p } = this;
		const { ts } = p;
		if (
			ts.isBinaryExpression(node) &&
			node.operatorToken.kind === ts.SyntaxKind.EqualsToken
		)
			return this.container(node.right);
		if (!ts.isCallExpression(node)) return false;
		if (
			node.expression.kind === ts.SyntaxKind.SuperKeyword ||
			(ts.isPropertyAccessExpression(node.expression) &&
				node.expression.expression.kind === ts.SyntaxKind.SuperKeyword)
		)
			return true;
		if (this.container(node)) return true;

		const setup = p.v4Call(node);
		if (setup) return this.setup(setup, node);
		const method = this.onThis(node);
		switch (method) {
			case undefined:
				return false;
			case "setGlobalRoutePrefix": {
				const prefix = p.literal(node.arguments[0]);
				if (typeof prefix === "string") this.reading.prefix = prefix;
				else
					this.report(
						"blocked",
						"unknown-code",
						node,
						"The global prefix is not a string written in the code, so upgrade cannot compare routes.",
						'Write it out, as in this.setGlobalRoutePrefix("/api").',
					);
				return true;
			}
			case "setBanner":
			case "setStudio":
				this.dropped.push(
					method === "setBanner" ? "the start banner" : "setStudio()",
				);
				return true;
			case "Provider.register": {
				// A class that is a singleton already: v5 needs no more.
				const provider =
					node.arguments[0] && p.classOf(node.arguments[0]);
				if (provider && p.v4(provider, "provideSingleton").length > 0)
					return true;
				this.report(
					"blocked",
					"unknown-code",
					node,
					`${hook}() registers \`${node.arguments[0]?.getText() ?? ""}\` by hand.`,
					"Mark the class @provideSingleton(), which needs no registration.",
				);
				return true;
			}
		}
		const [on, name] = method.split(".");
		return on === "Middleware" && name !== undefined
			? this.middleware(hook, name, node)
			: false;
	}

	private setup(name: string, node: TS.CallExpression): boolean {
		const { p } = this;
		switch (name) {
			case "setupEventSystemForExpress": {
				const options = p.literal(node.arguments[1]);
				const keys =
					typeof options === "object" && options !== null
						? Object.keys(options).filter(
								(key) => key !== "autoDiscover",
							)
						: options === undefined
							? []
							: ["its options"];
				if (keys.length > 0)
					this.report(
						"blocked",
						"event-options",
						node,
						`setupEventSystemForExpress() sets ${keys.join(", ")}. v5's events have no such options.`,
						"Take the options away: setupEventSystemForExpress(this.container.Container).",
					);
				return true;
			}
			case "setupAuthorizationForExpress": {
				const options = p.literal(node.arguments[1]);
				const known = [
					"enablePreloading",
					"enableCaching",
					"permissionHierarchy",
				];
				if (
					options === UNKNOWN ||
					(typeof options === "object" &&
						options !== null &&
						Object.keys(options).some(
							(key) => !known.includes(key),
						))
				)
					this.report(
						"blocked",
						"unknown-code",
						node,
						"setupAuthorizationForExpress() has options upgrade does not know.",
						`Leave only ${known.join(", ")}.`,
					);
				const provider = node.arguments[3];
				if (provider) this.reading.authProvider = p.classOf(provider);
				return true;
			}
			// It only binds the classes; a route names them with @UseInterceptors.
			case "setupInterceptorsForExpress":
				return true;
			default:
				return false;
		}
	}

	// ── Middleware ─────────────────────────────────────────────────────

	private middleware(
		hook: string,
		method: string,
		node: TS.CallExpression,
	): boolean {
		const { p } = this;
		if (SILENT_MIDDLEWARE.has(method)) return true;
		const [first, second] = node.arguments;
		const value = p.literal(first);
		switch (method) {
			case "parse":
				this.parsing(value, node);
				return true;
			case "applyPreset": {
				const preset =
					typeof value === "string"
						? MIDDLEWARE_PRESETS[value]
						: undefined;
				const overrides = p.literal(second);
				if (
					!preset ||
					(overrides !== undefined &&
						(typeof overrides !== "object" || overrides === null))
				) {
					this.report(
						"blocked",
						"unknown-code",
						node,
						`upgrade does not know what the preset ${first?.getText() ?? ""} applies.`,
						'Name a built-in preset with its overrides written out, as in applyPreset("api"), or call security(), compress() and logger() yourself.',
					);
					return true;
				}
				const config = {
					...preset,
					...(overrides as Record<string, unknown>),
				};
				this.parsing(config.parse, node);
				if (config.logger) this.dropped.push("request logging");
				if (config.compress) this.dropped.push("compression");
				const losses = config.security
					? this.security(config.security, node)
					: [];
				for (const key of ["session", "static"])
					if (config[key]) losses.push({ name: key, shown: key });
				this.lose(
					node,
					`${hook}() applies the preset "${value}"`,
					losses,
				);
				return true;
			}
			case "security":
				this.lose(
					node,
					`${hook}() calls security()`,
					this.security(value ?? "standard", node),
				);
				return true;
			case "compress":
				this.dropped.push("compression");
				return true;
			case "logger":
				this.dropped.push("request logging");
				return true;
			case "setErrorHandler":
				this.errorHandler(value, node);
				return true;
			case "add":
			case "register": {
				// add(fn), add({ path, middlewares: [fn] }), register(name, fn)
				const handlers = this.handlersIn(
					method === "register" ? second : first,
				);
				this.lose(
					node,
					`${hook}() adds Express middleware`,
					handlers.map((name) => ({ name, shown: `\`${name}\`` })),
				);
				return true;
			}
		}
		const name = LOST_MIDDLEWARE[method];
		if (!name) return false;
		this.lose(node, `${hook}() calls ${method}()`, [{ name, shown: name }]);
		return true;
	}

	private parsing(value: unknown, node: TS.Node): void {
		const cookies = (value as { cookies?: unknown } | undefined)?.cookies;
		if (typeof cookies !== "object" || cookies === null) return;
		this.report(
			"blocked",
			"unknown-code",
			node,
			"Cookies are parsed with options, as for signed cookies. v5 gives cookies as the client sent them.",
			"Check the signature in the service, and parse with { cookies: true }.",
		);
	}

	/** What `security()` turns on, with v4's own defaults. */
	private security(value: unknown, node: TS.Node): Array<Loss> {
		const config =
			value === true
				? SECURITY_PRESETS.standard
				: typeof value === "string"
					? SECURITY_PRESETS[value]
					: (value as Record<string, unknown> | undefined);
		if (typeof config !== "object" || config === null) {
			this.report(
				"blocked",
				"unknown-code",
				node,
				"upgrade cannot read what security() turns on.",
				'Write the options out, as in security({ headers: "helmet", cors: true, rateLimit: false }).',
			);
			return [];
		}
		const losses: Array<Loss> = [];
		if (config.headers === "lusca")
			losses.push({ name: "lusca", shown: "lusca" });
		else if (config.headers !== false)
			losses.push({ name: "helmet", shown: "helmet" });
		if (config.cors !== false) losses.push({ name: "cors", shown: "CORS" });
		if (config.rateLimit) {
			const { max, windowMs } = Object(config.rateLimit) as {
				max?: unknown;
				windowMs?: unknown;
			};
			const limit =
				config.rateLimit === true
					? " (100 a minute)"
					: typeof max === "number" && windowMs === 60000
						? ` (${max} a minute)`
						: "";
			losses.push({ name: "rate-limit", shown: `rate limit${limit}` });
		}
		if (config.csrf) losses.push({ name: "csrf", shown: "CSRF" });
		if (config.custom)
			losses.push({ name: "custom", shown: "security({ custom })" });
		return losses;
	}

	/**
	 * Report middleware the application would lose. Security wins over
	 * convenience: what v5 lacks blocks until `--without` names it, and
	 * what is accepted is still listed.
	 */
	private lose(
		node: TS.CallExpression,
		what: string,
		losses: ReadonlyArray<Loss>,
	): void {
		const accepted = losses.filter(({ name }) =>
			this.without.has(slug(name)),
		);
		this.dropped.push(...accepted.map(({ shown }) => shown));
		const left = losses.filter((loss) => !accepted.includes(loss));
		const replaced = left.filter(({ name }) => V5_MIDDLEWARE[name]);
		const missing = left.filter(({ name }) => !V5_MIDDLEWARE[name]);
		if (missing.length > 0)
			this.report(
				"blocked",
				"express-middleware",
				node,
				`${what}: ${list(missing)}. v5 has none, so upgraded routes would answer without ${missing.length > 1 ? "them" : "it"}.`,
				`Do it in your proxy, or write (request, ctx, next) middleware for createApp(..., { middleware }). Then run upgrade again with --without ${missing.map(({ name }) => slug(name)).join(",")}.`,
			);
		if (replaced.length > 0)
			this.report(
				"changed",
				"express-middleware",
				node,
				`${what}: ${list(replaced)}. ${replaced.map(({ name }) => V5_MIDDLEWARE[name]).join(" and ")} of ${MIDDLEWARE_ENTRY} will do it.`,
				"Compare the response headers before and after, above all if you pass options.",
			);
	}

	/** The names of the functions in `add()`'s argument. */
	private handlersIn(node: TS.Expression | undefined): Array<string> {
		const { ts } = this.p;
		if (!node) return ["middleware"];
		node = this.p.unwrap(node);
		if (ts.isObjectLiteralExpression(node)) {
			for (const property of node.properties)
				if (
					ts.isPropertyAssignment(property) &&
					property.name.getText() === "middlewares"
				)
					return this.handlersIn(property.initializer);
			return ["middleware"];
		}
		if (ts.isArrayLiteralExpression(node))
			return node.elements.flatMap((element) => this.handlersIn(element));
		if (ts.isCallExpression(node) || ts.isNewExpression(node))
			node = node.expression;
		if (ts.isPropertyAccessExpression(node)) return [node.name.text];
		return [ts.isIdentifier(node) ? node.text : "middleware"];
	}

	private errorHandler(value: unknown, node: TS.CallExpression): void {
		const options = (value ?? {}) as Record<string, unknown>;
		if (value === UNKNOWN) {
			this.report(
				"blocked",
				"unknown-code",
				node,
				"The options of setErrorHandler() are not written in the code.",
				"Write them out: setErrorHandler({ problemJson: true }).",
			);
			return;
		}
		this.problemJson = options.problemJson === true;
		if (options.errorHandler)
			this.lose(node, "setErrorHandler() has a handler of its own", [
				{ name: "error-handler", shown: "the error handler" },
			]);
		if (options.enableExceptionFilters)
			this.lose(node, "setErrorHandler() turns on exception filters", [
				{ name: "exception-filters", shown: "exception filters" },
			]);
	}

	// ── main.ts ────────────────────────────────────────────────────────

	/** The entry point starts the application with `bootstrap(App)` as a statement. */
	private main(): void {
		const { p } = this;
		const { ts } = p;
		const path = join(p.sourceRoot, `${p.entryPoint}.ts`);
		const file = p.files.find((one) => p.path(one) === path);
		if (!file) {
			this.report(
				"blocked",
				"unknown-code",
				this.app,
				`The entry point ${path} is not in the project.`,
				"Name it in expressots.config.ts (entryPoint, sourceRoot), and include it in tsconfig.json.",
			);
			return;
		}
		let call: TS.CallExpression | undefined;
		p.walk(file, (node) => {
			if (p.v4Call(node) === "bootstrap")
				call = node as TS.CallExpression;
		});
		const options = p.literal(call?.arguments[1]);
		const statement =
			call !== undefined &&
			file.statements.some(
				(one) =>
					ts.isExpressionStatement(one) &&
					p.unwrap(one.expression) === call,
			);
		if (
			!statement ||
			p.classOf(call!.arguments[0]) !== this.app ||
			options === UNKNOWN
		)
			this.report(
				"blocked",
				"unknown-code",
				call ?? file.statements[0] ?? file,
				`upgrade does not know how ${path} starts the application.`,
				`Start it with one statement of its own: void bootstrap(${p.name(this.app)}, { port: 3000 }).`,
			);
	}
}

/** `rateLimit`, `rate-limit` and `Rate-Limit` are one name. */
function slug(name: string): string {
	return name
		.trim()
		.replace(/([a-z0-9])([A-Z])/g, "$1-$2")
		.toLowerCase();
}

function list(losses: ReadonlyArray<Loss>): string {
	return losses.map(({ shown }) => shown).join(", ");
}
