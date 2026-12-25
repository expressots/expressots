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
} from "./names";
import {
	byHand,
	handlersIn,
	looksLikeAuth,
	named,
	slug,
	whyAuth,
	withoutNames,
	ANY_CASE,
	REFUSE_FIRST,
} from "./express";
import { join } from "./paths";
import { type Project, UNKNOWN } from "./project";
import {
	asValue,
	type Carried,
	isExpressSetting,
	isSetter,
	isWithin,
	reached,
	TrustValue,
	usesOf,
} from "./trust-proxy";

const HOOKS = [
	"globalConfiguration",
	"configureServices",
	"postServerInitialization",
	"serverShutdown",
];
/** Where v4 reads the proxies as it starts, in the order it runs them. */
const STARTING = ["globalConfiguration", "constructor", "configureServices"];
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

/**
 * Names `--without` takes whether or not the project has them: what upgrade
 * itself calls middleware. A command that worked goes on working once the
 * middleware is gone.
 */
const OWN_NAMES = new Set([
	...Object.values(LOST_MIDDLEWARE),
	..."helmet lusca cors rate-limit csrf custom".split(" "),
	..."error-handler exception-filters logger compress".split(" "),
]);

/** The options of the cors package that `cors()` of v5 has too. */
const CORS_OPTIONS = [
	"origin",
	"credentials",
	"methods",
	"allowedHeaders",
	"exposedHeaders",
	"maxAge",
];
/** What v5's replacement answers differently, as its finding says it. */
const DIFFERS: Readonly<Record<string, string>> = {
	helmet: "secureHeaders() sends four of helmet's headers: Content-Security-Policy, Strict-Transport-Security and the others only when you give them a value.",
	cors: "cors() names the request headers a page may send (Content-Type, Authorization, X-Requested-With) and lets a browser keep that answer for 10 minutes.",
};
/** v5 has nothing under these names because it needs nothing: what to do with the code. */
const ERRORS: ReadonlyMap<string, string> = new Map([
	[
		"exception-filters",
		"Throw new AppError(message, status) where a filter chose the answer: v5 answers every error as a problem document, with the message in `detail` and the name of the status in `title`. Then take enableExceptionFilters out of setErrorHandler(), and delete the filters.",
	],
	[
		"error-handler",
		"Throw new AppError(message, status) where the handler chose the answer: v5 answers every error as a problem document. Then take errorHandler out of setErrorHandler().",
	],
]);
/** What v4 reads of a body when it is told to, and nothing says how much. */
const V4_BODY_LIMIT = 100 * 1024;

/** Middleware v4 applies: what it is called, and what a message says of it. */
interface Loss {
	name: string;
	shown: string;
	/** What upgrade writes for it: `cors({ origin: "*" })`. */
	v5?: string;
	/** What the finding adds. */
	note?: string;
	/** What it is in `V5_BY_HAND`, if v5 has it. */
	byHand?: string;
	/** It looks like authentication: without it, routes are open. */
	isAuth?: boolean;
	/** That is only because it can end a request without passing it on. */
	isGate?: boolean;
	/** The package it is of, whose code nobody read. */
	unread?: string;
	/** The path it was on, if not on every one. */
	path?: string;
	/** A function, added by hand: only its code says what it does. */
	isAdded?: boolean;
}

const REQUEST_LOG: Loss = {
	name: "logger",
	shown: "request logging",
	byHand: "request-log",
};
const COMPRESSION: Loss = { name: "compress", shown: "compression" };

/** How `main.ts` starts the application. */
export interface Start {
	file: TS.SourceFile;
	/** `bootstrap(App, …)` */
	call: TS.CallExpression;
	/** The port, as the code says it. */
	port?: TS.Expression;
	/** `loadEnvSync(…);` */
	env?: TS.ExpressionStatement;
	/** An earlier run's `serve(app, { fallback })`, in the place of `bootstrap(App)`. */
	serving?: {
		call: TS.CallExpression;
		fallback: TS.ObjectLiteralElementLike;
	};
	/** What `setTrustProxy()` gives v4, for `serve()`, which does not have it yet. */
	trustProxy?: Carried;
}

/** `export const app = createApp([…], { … })`, which an earlier run wrote beside the class. */
export interface V5Half {
	call: TS.CallExpression;
	modules: TS.ArrayLiteralExpression;
	options?: TS.ObjectLiteralExpression;
}

export interface AppReading {
	prefix: string;
	authProvider?: Class;
	/** The modules given to `configContainer()`. */
	modules?: TS.Expression;
	/** The prefix, as the code says it. */
	prefixNode?: TS.Expression;
	/** What replaces v4's middleware, by v4's name: `cors({ origin: "*" })`. */
	middleware: Map<string, string>;
	/** The largest body v4 reads, in bytes. Nothing where it is not told to read any. */
	bodyLimit?: number;
	/** Which bodies v4 is told to read. */
	parsed: { json: boolean; forms: boolean; cookies: boolean };
	start?: Start;
	/** The modules on v5 already, in a project that is on both. */
	v5?: V5Half;
	/** What kept some callers out, or may have, and `--without` accepted losing. */
	openings: Array<Opening>;
	/** What `--without` does not know, and the names it could have had. */
	mistyped: { names: Array<string>; known: Array<string> };
}

export interface Opening {
	node: TS.Node;
	shown: string;
	/** What it is called, without its path. */
	name: string;
	/** The path it was on, without the prefix. Every one if there is none. */
	path?: string;
	/** It looks like authentication: no route it was on may say `public`. */
	isAuth: boolean;
	/** That is only because it can end a request without passing it on. */
	isGate?: boolean;
	/** The package it is of, whose code nobody read. */
	unread?: string;
	/** What it is in `V5_BY_HAND`, if v5 has it. */
	byHand?: string;
}

export class AppRules {
	private readonly without: ReadonlySet<string>;
	private readonly dropped: Array<Loss> = [];
	private readonly reading: AppReading = {
		prefix: "",
		middleware: new Map(),
		parsed: { json: false, forms: false, cookies: false },
		openings: [],
		mistyped: { names: [], known: [] },
	};
	private problemJson = false;
	/** `this.setTrustProxy(…)` as statements of their own, and the hook of each. */
	private readonly settings: Array<{
		hook: string;
		call: TS.CallExpression;
	}> = [];
	/** Every call about proxies a hook gets to. */
	private readonly proxied = new Set<TS.Node>();
	/** What to say of them, once every hook is read. */
	private readonly unmoved: Array<() => void> = [];
	/** What `--without` can name here. */
	private readonly names = new Set<string>();

	constructor(
		private readonly p: Project,
		private readonly app: Class,
		without: ReadonlyArray<string>,
		private readonly report: Report,
	) {
		this.without = new Set(without.map(slug).filter(Boolean));
	}

	check(): AppReading {
		const { ts } = this.p;
		this.place();
		const isKnown = this.v5Half();
		for (const member of this.app.members) {
			if (ts.isPropertyDeclaration(member)) {
				if (this.container(member.initializer)) continue;
				if (this.setsProxies("constructor", member)) continue;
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
		if (this.reading.v5) this.sameOptions(this.reading.v5);
		this.report(
			"changed",
			"error-shape",
			this.app,
			this.problemJson
				? "Error documents lose the members `code` and `error`, which say `status` and `detail` again. Validation errors gain `in`, and guards refuse with another `detail`."
				: "Errors are answered as `{ code, error }`. They will be problem documents (application/problem+json).",
			this.problemJson
				? "Let clients read `status`, and `errorCode` where there is one."
				: "To make most of the change in v4 first, call this.Middleware.setErrorHandler({ problemJson: true }) in configureServices().",
		);
		if (isKnown) this.main();
		this.trustProxy();
		this.reading.mistyped = {
			names: [...this.without].filter(
				(name) => !this.names.has(name) && !OWN_NAMES.has(name),
			),
			known: [...this.names].sort(),
		};
		if (this.dropped.length > 0) {
			const shown = [...new Set(this.dropped.map((one) => one.shown))];
			const adding = byHand(this.dropped);
			const rest = this.dropped.filter((one) => !one.byHand);
			const errors = rest.some(({ name }) => ERRORS.has(name));
			const other = rest.some(({ name }) => !ERRORS.has(name));
			this.report(
				"changed",
				"middleware-dropped",
				this.app,
				adding
					? `These go: ${shown.join(", ")}.`
					: `These go, and v5 has nothing in their place: ${shown.join(", ")}.`,
				[
					adding &&
						`If you need ${shown.length > 1 ? "them" : "it"}, ${adding}.`,
					other &&
						(adding
							? "v5 has nothing for the rest: do it in your proxy."
							: "Do it in your proxy if you need it."),
					errors &&
						"To choose the answer of an error, throw new AppError(message, status).",
				]
					.filter(Boolean)
					.join(" "),
			);
		}
		return this.reading;
	}

	/** Where `check` finds the application, and what goes on it. */
	private place(): void {
		const { p, app } = this;
		const path = join(p.sourceRoot, "app.ts");
		const [decorator] = p.allDecorators(app);
		if (decorator)
			this.report(
				"blocked",
				"unknown-code",
				decorator,
				`${p.name(app)} has the decorator ${short(decorator.getText())}. In v5 the application is a value, which takes none.`,
				"Take the decorator away.",
			);
		if (p.path(app.getSourceFile()) !== path)
			this.report(
				"blocked",
				"unknown-code",
				app,
				`${p.name(app)} is not in ${path}, where expressots check looks for a v5 application.`,
				`Move the class to ${path}.`,
			);
	}

	/** The application an earlier run made, for the modules that moved. False where it is not as one does. */
	private v5Half(): boolean {
		const { p, app } = this;
		const { ts } = p;
		const found: Array<TS.CallExpression> = [];
		for (const file of p.files)
			if (p.isSource(file))
				p.walk(file, (node) => {
					if (!ts.isCallExpression(node)) return;
					const origin = p.origin(node.expression);
					if (origin?.api === "v5" && origin.name === "createApp")
						found.push(node);
				});
		if (found.length === 0) return true;
		const [call] = found;
		const declared = call.parent;
		const modules = call.arguments[0] && p.valueOf(call.arguments[0]);
		const options = call.arguments[1] && p.valueOf(call.arguments[1]);
		const isHere = (node: TS.Node | undefined): boolean =>
			node?.getSourceFile() === app.getSourceFile();
		if (
			found.length > 1 ||
			!isHere(call) ||
			!ts.isVariableDeclaration(declared) ||
			declared.name.getText() !== "app" ||
			!modules ||
			!isHere(modules) ||
			!ts.isArrayLiteralExpression(modules) ||
			(options &&
				!(isHere(options) && ts.isObjectLiteralExpression(options)))
		) {
			this.report(
				"blocked",
				"unknown-code",
				found[1] ?? call,
				"upgrade adds the modules that move to the project's one v5 application, and does not know this one.",
				`Write it in ${p.path(app.getSourceFile())} as export const app = createApp([UserModule, …], { … }), with the list and the options written out, and no other.`,
			);
			return false;
		}
		this.reading.v5 = {
			call,
			modules,
			...(options && { options: options as TS.ObjectLiteralExpression }),
		};
		return true;
	}

	/**
	 * The modules that move now join an application that is there already:
	 * it must serve the same prefix, and run what replaces v4's middleware.
	 */
	private sameOptions({ call, options }: V5Half): void {
		const { p, reading } = this;
		const path = (prefix: unknown): string =>
			`/${String(prefix ?? "")}`
				.replace(/\/{2,}/g, "/")
				.replace(/(.)\/$/, "$1");
		const own = this.property(options, "prefix");
		if (path(own && p.literal(own)) !== path(reading.prefix))
			this.report(
				"blocked",
				"unknown-code",
				own ?? call,
				`createApp() has the prefix ${own?.getText() ?? '""'}, and ${p.name(this.app)} has "${reading.prefix}". The modules that move would answer at other paths.`,
				"Give both the same, written out.",
			);
		const written = this.property(options, "middleware")?.getText() ?? "";
		const missing = [...reading.middleware].filter(
			([, text]) =>
				!written.includes(text.slice(0, text.indexOf("(") + 1)),
		);
		if (missing.length > 0)
			this.report(
				"blocked",
				"express-middleware",
				call,
				`${p.name(this.app)} applies ${missing.map(([name]) => name).join(" and ")}, and createApp() has nothing in its place, so the routes that move would answer without it.`,
				`Add ${missing.map(([, text]) => text).join(", ")} of ${MIDDLEWARE_ENTRY} to middleware in createApp(). To go without, run upgrade again with --without ${missing.map(([name]) => name).join(",")}.`,
			);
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
			// Nothing after it runs.
			if (ts.isReturnStatement(statement) && !statement.expression) break;
			if (
				ts.isEmptyStatement(statement) ||
				this.isContainerAlias(statement)
			)
				continue;
			const call =
				ts.isExpressionStatement(statement) &&
				this.p.unwrap(statement.expression);
			if (call && this.isSetting(call) && STARTING.includes(name)) {
				this.settings.push({ hook: name, call });
				this.proxied.add(call);
				continue;
			}
			const isTold = this.setsProxies(name, statement);
			if (call && this.known(name, call)) continue;
			if (this.binding(statement)) continue;
			if (this.addsMiddleware(name, statement)) continue;
			if (isTold || this.isForProxies(statement, body!)) continue;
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

	/** `this.setTrustProxy(…)`, v4's own. */
	private isSetting(node: TS.Expression): node is TS.CallExpression {
		const { ts } = this.p;
		if (!isSetter(this.p, node)) return false;
		const on = (node.expression as TS.PropertyAccessExpression).expression;
		return (
			on.kind === ts.SyntaxKind.ThisKeyword ||
			on.kind === ts.SyntaxKind.SuperKeyword
		);
	}

	/**
	 * Proxies set in a way that cannot move: behind an `if`, in a loop, by a
	 * helper, once v4 listens, or with Express's own setting. True where
	 * there is one, and what to do is reported later.
	 */
	private setsProxies(hook: string, node: TS.Node): boolean {
		const { p, app } = this;
		const { ts } = p;
		const { setter, express } = reached(p, app, node);
		for (const call of [...setter, ...express]) this.proxied.add(call);
		const where =
			hook === "constructor"
				? `The constructor of ${p.name(app)}`
				: `${p.name(app)}.${hook}()`;
		const text = short(node.getText());
		if (setter.length > 0)
			this.unmoved.push(() => {
				const isStarting = STARTING.includes(hook);
				const value =
					isStarting &&
					ts.isStatement(node) &&
					asValue(p, node, this.settingBefore(hook, node));
				const example = value || "process.env.PROXY ? 1 : false";
				this.report(
					"blocked",
					"trust-proxy",
					node,
					`${where} calls setTrustProxy() ${isStarting ? "in a way upgrade cannot move" : "once v4 listens, and v5 takes the setting when it starts"}: ${text} Without it v5 would count every client behind a proxy as one address.`,
					`Write one statement of its own in globalConfiguration()${isStarting ? ", with any condition in the value" : ""}: this.setTrustProxy(${isStarting ? example : "1"}). upgrade then writes serve(app, { trustProxy: ${isStarting ? example : "1"} }) in ${this.entry()}.`,
				);
			});
		if (express.length > 0)
			this.unmoved.push(() =>
				this.expressProxies(express[0], where, true),
			);
		return setter.length + express.length > 0;
	}

	/** Express's `trust proxy`, which is not quite what `setTrustProxy()` sets. */
	private expressProxies(
		call: TS.CallExpression,
		where: string,
		isApp: boolean,
	): void {
		const trustsAll =
			(call.expression as TS.PropertyAccessExpression).name.text ===
				"enable" || this.p.literal(call.arguments[1]) === true;
		this.report(
			isApp ? "blocked" : "changed",
			"trust-proxy",
			call,
			`${where} sets Express's own "trust proxy": ${short(call.getText())} v5 has no Express, so without a setting of its own it counts every client behind a proxy as one address.`,
			`${isApp ? "Replace it with this.setTrustProxy() in globalConfiguration()" : `If it is for this application's routes, call this.setTrustProxy() in globalConfiguration() of ${this.p.name(this.app)}`}, with the number of proxies in front, as 1, or all their addresses, as ["10.0.0.0/8"]. upgrade then writes serve(app, { trustProxy: 1 }) in ${this.entry()}. ${trustsAll ? "Express's true lets a client choose its own address, so neither takes it. " : ""}The two differ where an entry of X-Forwarded-For has a port or is no address, and where it has fewer entries than there are proxies: compare req.ip before and after.`,
		);
	}

	/** The value v4 has when it comes to a statement: that of the last call before it. */
	private settingBefore(hook: string, node: TS.Node): string {
		const before = this.settings
			.filter(
				(one) =>
					STARTING.indexOf(one.hook) < STARTING.indexOf(hook) ||
					(one.hook === hook && one.call.pos < node.pos),
			)
			.sort(byStart)
			.pop();
		return before?.call.arguments[0]?.getText() ?? "false";
	}

	/** A `const` of a hook that only `setTrustProxy()` uses, whose call is reported. */
	private isForProxies(statement: TS.Statement, body: TS.Block): boolean {
		const { p } = this;
		const { ts } = p;
		if (!ts.isVariableStatement(statement)) return false;
		const calls: Array<TS.Node> = [];
		p.walk(body, (node) => {
			if (isSetter(p, node)) calls.push(node);
		});
		return statement.declarationList.declarations.every((declared) => {
			const uses = usesOf(p, declared);
			return (
				uses.length > 0 &&
				uses.every((use) => calls.some((call) => isWithin(use, call)))
			);
		});
	}

	private entry(): string {
		return join(this.p.sourceRoot, `${this.p.entryPoint}.ts`);
	}

	/**
	 * What `serve()` is told about proxies: the value v4 ends up with, which
	 * the last call gives. What cannot move is reported.
	 */
	private trustProxy(): void {
		const { p, app, settings } = this;
		const { ts } = p;
		for (const report of this.unmoved) report();
		for (const file of p.files) {
			if (!p.isSource(file)) continue;
			p.walk(file, (node) => {
				if (node === app) return false;
				if (this.proxied.has(node)) return;
				const where = `${p.path(file)}`;
				if (isExpressSetting(p, node))
					this.expressProxies(node, where, false);
				else if (isSetter(p, node))
					this.report(
						"blocked",
						"trust-proxy",
						node,
						`${where} calls setTrustProxy() from outside ${p.name(app)}: ${short(node.getText())} upgrade moves only a call in a hook of the class.`,
						`Call it in globalConfiguration() of ${p.name(app)}, as this.setTrustProxy(1). upgrade then writes serve(app, { trustProxy: 1 }) in ${this.entry()}.`,
					);
				return;
			});
		}
		const { start } = this.reading;
		if (!start || settings.length === 0) return;
		settings.sort(byStart);
		const calls = settings.map(({ call }) => call);
		const values = calls.map((call) => {
			const value = TrustValue.read(p, call, start.file, calls);
			if ("text" in value) return value;
			this.report(
				"blocked",
				"trust-proxy",
				call,
				`upgrade cannot move ${short(call.getText())} into serve(app, { trustProxy: … }) in ${this.entry()}. ${value.why}`,
				value.fix,
			);
			return undefined;
		});
		const value = values[values.length - 1];
		if (!value || values.includes(undefined)) return;
		const given = start.serving?.call.arguments[1] as
			TS.ObjectLiteralExpression | undefined;
		const own = this.property(given, "trustProxy");
		if (!own) {
			const spread = given?.properties.find(ts.isSpreadAssignment);
			if (!spread) {
				start.trustProxy = value;
				return;
			}
			return this.report(
				"blocked",
				"trust-proxy",
				spread,
				`upgrade cannot see whether ${spread.getText()} gives serve() a trustProxy, and ${p.name(app)} calls ${short(calls[calls.length - 1].getText())}.`,
				`Write it out beside fallback: trustProxy: ${value.text}.`,
			);
		}
		const [v4, v5] = [
			p.literal(calls[calls.length - 1].arguments[0]),
			p.literal(own),
		];
		const isSame =
			isWritten(v4) && isWritten(v5)
				? JSON.stringify(v4) === JSON.stringify(v5)
				: value.names.every(({ from }) => !from) &&
					value.text.replace(/\s/g, "") ===
						own.getText().replace(/\s/g, "");
		if (!isSame)
			this.report(
				"blocked",
				"trust-proxy",
				own,
				`serve() has trustProxy: ${short(own.getText())}, and ${p.name(app)} calls ${short(calls[calls.length - 1].getText())}. The two halves would see another address for one client, and a module that moves would change over.`,
				"Give both the same value, written the same way: the number of proxies in front of both.",
			);
	}

	/**
	 * Middleware that is not added by a statement of its own: behind an
	 * `if`, in a loop, or by a function that is handed `this`. It is lost as
	 * any other is. True where the statement holds nothing else to report.
	 */
	private addsMiddleware(hook: string, statement: TS.Statement): boolean {
		const { p } = this;
		const { ts } = p;
		if (!this.reachesMiddleware(statement, new Set())) return false;
		const calls: Array<{ method: string; call: TS.CallExpression }> = [];
		/** Whether an `if` does nothing but add functions, which `lose()` can name. */
		const isPlain = (node: TS.Statement | undefined): boolean => {
			if (!node || ts.isEmptyStatement(node)) return true;
			if (ts.isBlock(node)) return node.statements.every(isPlain);
			if (ts.isIfStatement(node)) {
				let calling = false;
				p.walk(node.expression, (one) => {
					if (ts.isCallExpression(one)) calling = true;
				});
				return (
					!calling &&
					!ts.isCallExpression(node.expression) &&
					isPlain(node.thenStatement) &&
					isPlain(node.elseStatement)
				);
			}
			const call =
				ts.isExpressionStatement(node) && p.unwrap(node.expression);
			if (!call || !ts.isCallExpression(call)) return false;
			const [on, method] = this.onThis(call)?.split(".") ?? [];
			if (on !== "Middleware") return false;
			calls.push({ method, call });
			return ["add", "register"].includes(method);
		};
		if (ts.isIfStatement(statement) && isPlain(statement)) {
			for (const { method, call } of calls)
				this.middleware(hook, method, call);
			return true;
		}
		this.report(
			"blocked",
			"express-middleware",
			statement,
			`${hook === "constructor" ? "The constructor" : `${hook}()`} adds Express middleware in a way upgrade cannot read: ${short(statement.getText())} v5 does not run it, so a check it makes would be lost.`,
			"Add each in a statement of its own in configureServices(): this.Middleware.add(audit). A condition goes inside the function: (req, res, next) => (isOn ? audit(req, res, next) : next()).",
		);
		return true;
	}

	/** Whether code gets at `this.Middleware` or Express's `use()`, also through a method of the class. */
	private reachesMiddleware(code: TS.Node, seen: Set<TS.Node>): boolean {
		const { p, app } = this;
		const { ts } = p;
		if (seen.has(code)) return false;
		seen.add(code);
		let reaches = false;
		p.walk(code, (node) => {
			if (reaches) return false;
			if (ts.isCallExpression(node))
				reaches =
					(ts.isPropertyAccessExpression(node.expression) &&
						node.expression.name.text === "use") ||
					(node.arguments.some(
						(one) => one.kind === ts.SyntaxKind.ThisKeyword,
					) &&
						this.namesMiddleware(node.expression));
			else if (
				ts.isPropertyAccessExpression(node) &&
				node.expression.kind === ts.SyntaxKind.ThisKeyword
			) {
				const { text } = node.name;
				const own = app.members.find(
					(one) => one.name?.getText() === text,
				);
				reaches =
					text === "Middleware" ||
					(own !== undefined && this.reachesMiddleware(own, seen));
			}
			return true;
		});
		return reaches;
	}

	/** Whether a function that is given the application may add middleware. One of a package may. */
	private namesMiddleware(called: TS.Expression): boolean {
		const { p } = this;
		const declared = p.declarationOf(called);
		return (
			!declared ||
			!p.files.includes(declared.getSourceFile()) ||
			/\bMiddleware\b|\.use\(/.test(declared.getText())
		);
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
				if (typeof prefix === "string") {
					this.reading.prefix = prefix;
					this.reading.prefixNode = node.arguments[0];
				} else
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
				this.dropped.push({
					name: method,
					shown:
						method === "setBanner"
							? "the start banner"
							: "setStudio()",
				});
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
				const given = node.arguments[1];
				const options =
					given?.getText() === "undefined"
						? undefined
						: p.literal(given);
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
				if (
					isObject(options) &&
					options.permissionHierarchy !== undefined &&
					Object.keys(Object(options.permissionHierarchy)).length > 0
				)
					this.report(
						"changed",
						"auth-provider",
						node,
						"setupAuthorizationForExpress() sets permissionHierarchy, and v5 has none: requireRoles() lets in the roles your Authenticator returns, and no role stands for another.",
						"Let authenticate() return every role v4's isInRole() says yes to for that caller, and no more. If a class reads the hierarchy, keep it in a provider of your own.",
					);
				const provider = node.arguments[3];
				if (provider) this.reading.authProvider = p.classOf(provider);
				return true;
			}
			// A route names the classes; the call decides which priorities count: `interceptor-setup.ts`.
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
				const config: Record<string, unknown> = {
					...preset,
					...(overrides as Record<string, unknown>),
				};
				// v4 merges these, and replaces the rest.
				if (isObject(config.parse))
					config.parse = {
						...Object(preset.parse),
						...config.parse,
					};
				this.parsing(config.parse, node);
				if (config.logger) this.dropped.push(REQUEST_LOG);
				if (config.compress) this.dropped.push(COMPRESSION);
				const losses = config.security
					? this.security(
							config.security,
							node,
							this.property(second, "security"),
						)
					: [];
				for (const key of ["session", "static"])
					if (config[key])
						losses.push({
							name: key,
							shown: key,
							isAuth: looksLikeAuth(key),
						});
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
					this.security(value ?? "standard", node, first),
				);
				return true;
			case "compress":
				this.dropped.push(COMPRESSION);
				return true;
			case "logger":
				this.dropped.push(REQUEST_LOG);
				return true;
			case "setErrorHandler":
				this.errorHandler(value, node);
				return true;
			case "add":
			case "register": {
				// add(fn), add({ path, middlewares: [fn] }), register(name, fn)
				const path =
					isObject(value) && typeof value.path === "string"
						? value.path
						: undefined;
				const where = path === undefined ? "" : ` on ${path}`;
				// register("auth", fn)
				const isAuth =
					method === "register" && looksLikeAuth(String(value));
				this.lose(
					node,
					`${hook}() adds Express middleware`,
					handlersIn(p, method === "register" ? second : first).map(
						(one) => ({
							...one,
							shown: `\`${one.name}\`${where}`,
							path,
							isAdded: true,
							isAuth: one.isAuth || (isAuth && !one.byHand),
							isGate: one.isGate && !isAuth,
							unread: isAuth ? undefined : one.unread,
						}),
					),
				);
				return true;
			}
		}
		const name = LOST_MIDDLEWARE[method];
		if (!name) return false;
		this.lose(node, `${hook}() calls ${method}()`, [
			{ name, shown: name, isAuth: looksLikeAuth(name) },
		]);
		return true;
	}

	private parsing(value: unknown, node: TS.Node): void {
		const { cookies, json, urlencoded } = Object(value) as Record<
			string,
			unknown
		>;
		this.reading.parsed = {
			json: json !== false,
			forms: urlencoded !== false,
			// The options of another file may turn it on.
			cookies: Boolean(cookies) || value === UNKNOWN,
		};
		const limits = [json, urlencoded]
			.filter((one) => one !== false)
			.map((one) =>
				one === UNKNOWN || value === UNKNOWN
					? undefined
					: isObject(one) && "limit" in one
						? bytesOf(one.limit)
						: V4_BODY_LIMIT,
			);
		if (limits.length === 0) return;
		if (limits.includes(undefined))
			this.report(
				"blocked",
				"unknown-code",
				node,
				"The largest body is not written in the code, and v5 needs it as maxBodySize.",
				'Write it out, as in parse({ json: { limit: "2mb" } }).',
			);
		else this.reading.bodyLimit = Math.max(...(limits as Array<number>));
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
	private security(
		value: unknown,
		node: TS.Node,
		written?: TS.Expression,
	): Array<Loss> {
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
		else if (config.headers !== false) {
			const options = this.property(written, "headers");
			losses.push({
				name: "helmet",
				shown: "helmet",
				byHand: "helmet",
				v5: `secureHeaders(${typeof config.headers === "object" && options ? options.getText() : ""})`,
			});
		}
		if (config.cors !== false) {
			const cors = this.cors(
				config.cors,
				node,
				this.property(written, "cors"),
			);
			if (cors) losses.push(cors);
		}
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
			losses.push({
				name: "rate-limit",
				shown: `rate limit${limit}`,
				byHand: "rate-limit",
			});
		}
		if (config.csrf) losses.push({ name: "csrf", shown: "CSRF" });
		if (config.custom) {
			const custom = handlersIn(
				this.p,
				this.property(written, "custom"),
			).filter((one) => one.isAuth);
			losses.push({
				name: "custom",
				shown: "security({ custom })",
				isAdded: true,
				isAuth: custom.length > 0,
				isGate: custom.every((one) => one.isGate),
			});
		}
		return losses;
	}

	/** `cors()` as v4's options have it, or nothing where they turn it off. */
	private cors(
		value: unknown,
		node: TS.Node,
		written?: TS.Expression,
	): Loss | undefined {
		const options: Record<string, unknown> = isObject(value)
			? value
			: value === UNKNOWN
				? { unknown: value }
				: { origin: true };
		const unknown = Object.keys(options).filter(
			(key) => !CORS_OPTIONS.includes(key),
		);
		if (unknown.length > 0)
			this.report(
				"blocked",
				"unknown-code",
				written ?? node,
				value === UNKNOWN
					? "The options of CORS are not written in the code."
					: `CORS is given ${unknown.join(", ")}, which cors() of v5 does not have.`,
				`Write the options out, from these: ${CORS_OPTIONS.join(", ")}.`,
			);
		const { origin = true } = options;
		if (origin === false) return undefined;
		const isAny = origin === true || origin === "*";
		const entries = [`origin: ${isAny ? '"*"' : ""}`];
		for (const key of CORS_OPTIONS) {
			const one = options[key];
			if (one === undefined || (key === "origin" && isAny)) continue;
			if (key === "credentials" && (isAny || one === false)) continue;
			// The cors package also takes "GET,POST"; v5 takes a list.
			const list =
				key !== "origin" && typeof one === "string"
					? one.split(",").map((name) => name.trim())
					: one;
			const text = isWritten(list)
				? JSON.stringify(list)?.replace(/","/g, '", "')
				: this.property(written, key)?.getText();
			if (key === "origin") entries[0] += text;
			else entries.push(`${key}: ${text}`);
		}
		return {
			name: "cors",
			shown: "CORS",
			byHand: "cors",
			v5: `cors({ ${entries.join(", ")} })`,
			note:
				isAny && options.credentials
					? 'v4 let every site call with the caller\'s cookies; origin: "*" lets every site read, without cookies. If your pages send cookies, name them: cors({ origin: "https://app.example.com", credentials: true }).'
					: undefined,
		};
	}

	/** What an object written in the code gives a property. */
	private property(
		node: TS.Expression | undefined,
		name: string,
	): TS.Expression | undefined {
		const { ts } = this.p;
		const value = node && this.p.valueOf(node);
		if (!value || !ts.isObjectLiteralExpression(value)) return undefined;
		// Text of another file may name what is not here.
		if (value.getSourceFile() !== node.getSourceFile()) return undefined;
		for (const one of value.properties) {
			if (one.name?.getText().replace(/^["']|["']$/g, "") !== name)
				continue;
			if (ts.isPropertyAssignment(one)) return one.initializer;
			if (ts.isShorthandPropertyAssignment(one)) return one.name;
		}
		return undefined;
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
		for (const { name } of losses) this.names.add(slug(name));
		const accepted = losses.filter(({ name }) =>
			this.without.has(slug(name)),
		);
		// One finding for each: with the routes that lose it, or in one line.
		const hasRoutes = ({ isAuth, isAdded, byHand, path }: Loss) =>
			isAuth || (isAdded && (!byHand || path !== undefined));
		this.dropped.push(...accepted.filter((loss) => !hasRoutes(loss)));
		this.reading.openings.push(
			...accepted
				.filter(hasRoutes)
				.map(
					({
						name,
						shown,
						path,
						isAuth,
						isGate,
						unread,
						byHand,
					}) => ({
						node,
						name,
						shown,
						path,
						isAuth: isAuth === true,
						isGate: isGate === true,
						unread,
						byHand,
					}),
				),
		);
		const left = losses.filter((loss) => !accepted.includes(loss));
		const replaced = left.filter(({ v5 }) => v5);
		const open = left.filter(({ v5, isAuth }) => !v5 && isAuth);
		if (open.length > 0)
			this.report(
				"blocked",
				"express-middleware",
				node,
				`${what}: ${list(open)}. ${whyAuth(open)}, and v5 does not run it: the routes that move would be open to anyone.`,
				`${left.some(({ unread }) => unread) ? "If it refuses nobody, as one that only sets a header, take this call away in v4 and run upgrade again. Else, before they move" : "Before they move"}, write a class that implements Authenticator, marked @provideSingleton(), both of "@expressots/core/next": authenticate(request) returns { details, roles }, or undefined for an anonymous caller. createApp() needs it as authenticate, with guards: [requireAuth()]: upgrade writes both where it writes createApp(), and does not mark the routes behind this middleware public; add them yourself to a createApp() that is there. Only then run upgrade again with --without ${withoutNames(open)}.${open.some(({ isGate }) => isGate) ? ` What it refuses besides callers nobody knows, refuse before you deploy ${REFUSE_FIRST}. ${ANY_CASE}` : ""}`,
			);
		const missing = left.filter(
			({ v5, isAuth, name }) => !v5 && !isAuth && !ERRORS.has(name),
		);
		for (const { name, shown } of left) {
			const fix = ERRORS.get(name);
			if (fix)
				this.report(
					"blocked",
					"express-middleware",
					node,
					`${what}, and v5 has no place for ${shown}.`,
					fix,
				);
		}
		if (missing.length > 0) {
			const adding = byHand(missing);
			const rest = missing.filter((one) => !one.byHand);
			const it = missing.length > 1 ? "them" : "it";
			const again = `upgrade again with --without ${withoutNames(missing)}.`;
			this.report(
				"blocked",
				"express-middleware",
				node,
				`${what}: ${list(missing)}. ${adding ? `upgrade does not replace ${it}` : "v5 has none"}, so upgraded routes would answer without ${it}.`,
				[
					rest.length > 0
						? `${adding ? `For ${list(rest)}: do` : "Do"} it in your proxy, or write (request, ctx, next) middleware for createApp(..., { middleware }). Then run ${again}`
						: `To accept that, run ${again}`,
					adding && `Once upgraded, ${adding}.`,
				]
					.filter(Boolean)
					.join(" "),
			);
		}
		// v4 goes without what is not installed. Calls from other origins
		// stay refused then: the upgrade must not open them.
		const isClosed = replaced.some(
			({ name }) => name === "cors" && !this.p.hasPackage("cors"),
		);
		const used = replaced.filter(
			({ name }) => !(isClosed && name === "cors"),
		);
		const notes = used.flatMap(({ name, note }) => [DIFFERS[name], note]);
		if (isClosed)
			notes.push(
				"The cors package is not installed, so v4 sends no CORS header, and cors() is left out. To let pages of other origins read the answers, add cors({ origin }).",
			);
		for (const { name, v5 } of used) this.reading.middleware.set(name, v5!);
		if (replaced.length > 0)
			this.report(
				"changed",
				"express-middleware",
				node,
				[
					`${what}: ${list(replaced)}.`,
					used.length > 0 &&
						`${named(used.map(({ name }) => name))} will do it.`,
					...notes,
				]
					.filter(Boolean)
					.join(" "),
				"Compare the response headers before and after, above all if you pass options.",
			);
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
		const serving = this.reading.v5 && this.serving(file);
		if (serving) {
			this.reading.start = { file, call: serving.call, serving };
			return;
		}
		let call: TS.CallExpression | undefined;
		p.walk(file, (node) => {
			if (p.v4Call(node) === "bootstrap")
				call = node as TS.CallExpression;
		});
		const isStart = (one: TS.Statement): boolean =>
			call !== undefined &&
			ts.isExpressionStatement(one) &&
			p.unwrap(one.expression) === call;
		if (
			!call ||
			!file.statements.some(isStart) ||
			p.classOf(call.arguments[0]) !== this.app
		)
			return this.report(
				"blocked",
				"unknown-code",
				call ?? file.statements[0] ?? file,
				`upgrade does not know how ${path} starts the application.`,
				`Start it with one statement of its own: void bootstrap(${p.name(this.app)}, { port: 3000 }).`,
			);

		const start: Start = { file, call };
		this.reading.start = start;
		const [, given] = call.arguments;
		const options = given ? p.literal(given) : {};
		const others = isObject(options)
			? Object.keys(options).filter(
					(key) => !["port", "appName", "appVersion"].includes(key),
				)
			: ["options of another place"];
		start.port = this.property(given, "port");
		if (
			others.length > 0 ||
			(isObject(options) && "port" in options && !start.port)
		)
			this.report(
				"blocked",
				"unknown-code",
				given,
				`bootstrap() is given ${others.join(", ") || "a port of another file"}, and serve() of v5 takes the port alone.`,
				"Leave { port: … }, written here. Load .env files with loadEnvSync({ files }) in a statement of its own.",
			);
		else if (isObject(options) && Object.keys(options).some(isBannerOption))
			this.dropped.push({
				name: "banner",
				shown: "the name and version in the start banner",
			});

		this.lateImports(file, path);

		// v5 builds the application when app.ts is imported, so before any
		// statement here. Only what cannot tell the difference may stay.
		for (const statement of file.statements) {
			if (
				isStart(statement) ||
				ts.isImportDeclaration(statement) ||
				ts.isFunctionDeclaration(statement) ||
				ts.isInterfaceDeclaration(statement) ||
				ts.isTypeAliasDeclaration(statement) ||
				(ts.isVariableStatement(statement) &&
					!this.callsProject(statement))
			)
				continue;
			const env =
				ts.isExpressionStatement(statement) &&
				p.unwrap(statement.expression);
			if (
				env &&
				p.v4Call(env) === "loadEnvSync" &&
				!start.env &&
				(env as TS.CallExpression).arguments.every(
					(one) => isWritten(p.literal(one)) && !this.hasNames(one),
				)
			) {
				start.env = statement as TS.ExpressionStatement;
				continue;
			}
			this.report(
				"blocked",
				"unknown-code",
				statement,
				`${path} runs \`${short(statement.getText())}\`. v5 builds the application when app.ts is imported, which is before this.`,
				"Move it to bootstrap() of a @provideSingleton() class that implements IBootstrap, or to a file of its own that app.ts imports first. loadEnvSync() may stay, once, with its options written out.",
			);
		}
	}

	/**
	 * `import "./env"` below the import of app.ts. In v4 it ran before
	 * `bootstrap()` made any provider; in v5 the application is there already.
	 */
	private lateImports(file: TS.SourceFile, path: string): void {
		const { p } = this;
		const { ts } = p;
		let hasApp = false;
		for (const statement of file.statements) {
			if (!ts.isImportDeclaration(statement)) continue;
			const { importClause, moduleSpecifier } = statement;
			if (importClause) {
				const from =
					p.checker.getSymbolAtLocation(moduleSpecifier)
						?.declarations?.[0];
				hasApp ||= from === this.app.getSourceFile();
			} else if (
				hasApp &&
				moduleSpecifier.getText().slice(1, -1) !== "reflect-metadata"
			)
				this.report(
					"blocked",
					"unknown-code",
					statement,
					`${path} runs ${short(statement.getText())} after the import of app.ts. v4 makes the providers later, in bootstrap(); v5 makes them when app.ts is imported, so what this sets, as .env, would come too late.`,
					`Make it the first import of ${path}, with an empty line after it, so that an editor that sorts imports leaves it there.`,
				);
		}
	}

	/** `serve(app, { …, fallback: … })` of `@expressots/micro/node`. */
	private serving(file: TS.SourceFile): Start["serving"] {
		const { p } = this;
		const { ts } = p;
		let found: Start["serving"];
		p.walk(file, (node) => {
			if (!ts.isCallExpression(node)) return;
			const origin = p.origin(node.expression);
			const options = node.arguments[1];
			if (
				origin?.name !== "serve" ||
				!origin.module.startsWith("@expressots/micro") ||
				!options ||
				!ts.isObjectLiteralExpression(options)
			)
				return;
			const fallback = options.properties.find(
				(one) => one.name?.getText() === "fallback",
			);
			if (fallback) found = { call: node, fallback };
		});
		return found;
	}

	/** Whether a value names another, which it would not find in another file. */
	private hasNames(node: TS.Expression): boolean {
		const { ts } = this.p;
		let names = ts.isIdentifier(node);
		this.p.walk(node, (one) => {
			if (
				ts.isIdentifier(one) &&
				!(
					ts.isPropertyAssignment(one.parent) &&
					one.parent.name === one
				)
			)
				names = true;
		});
		return names;
	}

	/** Whether a declaration calls code of the project, which could do anything. */
	private callsProject(node: TS.Node): boolean {
		const { ts } = this.p;
		let calls = false;
		this.p.walk(node, (one) => {
			if (ts.isFunctionLike(one)) return false;
			if (!ts.isCallExpression(one) && !ts.isNewExpression(one)) return;
			const called = this.p.declarationOf(one.expression);
			if (called && this.p.files.includes(called.getSourceFile()))
				calls = true;
		});
		return calls;
	}
}

const byStart = (a: { hook: string }, b: { hook: string }): number =>
	STARTING.indexOf(a.hook) - STARTING.indexOf(b.hook);

const isBannerOption = (key: string): boolean => key !== "port";

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** Whether a value is known at any depth. */
function isWritten(value: unknown): boolean {
	return (
		value !== UNKNOWN &&
		(!isObject(value) || Object.values(value).every(isWritten))
	);
}

/** `"10mb"` as Express reads it, in bytes. */
function bytesOf(limit: unknown): number | undefined {
	if (typeof limit === "number") return limit;
	const [, size, unit = "b"] =
		/^\s*(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?\s*$/i.exec(String(limit)) ?? [];
	return size === undefined
		? undefined
		: Math.floor(
				Number(size) *
					1024 ** ["b", "kb", "mb", "gb"].indexOf(unit.toLowerCase()),
			);
}

function list(losses: ReadonlyArray<Loss>): string {
	return losses.map(({ shown }) => shown).join(", ");
}
