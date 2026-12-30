/**
 * v4's names, by what becomes of them in v5. A value imported from
 * ExpressoTS that is in none of these tables blocks its module:
 * `upgrade` does not guess.
 */

import { SCOPE_FIX } from "../check/custom-scopes";

/**
 * The entry of `@expressots/micro` that exports `cors()` and
 * `secureHeaders()`. Named in one place: it is built separately.
 */
export const MIDDLEWARE_ENTRY = "@expressots/micro/middleware";

/**
 * Middleware v5 has, by what v4 loses. `upgrade` writes helmet's and CORS's
 * where v4 turns them on by their options; the rest is the user's to add.
 */
export const V5_BY_HAND: Readonly<
	Record<string, { call: string; from: string }>
> = {
	"rate-limit": { call: "rateLimit()", from: "@expressots/micro/node" },
	helmet: { call: "secureHeaders()", from: MIDDLEWARE_ENTRY },
	cors: { call: "cors()", from: MIDDLEWARE_ENTRY },
	"request-log": { call: "requestLog()", from: MIDDLEWARE_ENTRY },
};

/** The Express packages that do what {@link V5_BY_HAND} names. */
export const BY_HAND_PACKAGES: Readonly<Record<string, string>> = {
	"express-rate-limit": "rate-limit",
	helmet: "helmet",
	cors: "cors",
	morgan: "request-log",
	"pino-http": "request-log",
};

/**
 * Packages whose Express middleware asks nobody who they are: losing it lets
 * no caller in. Code of any other package is not read, and may refuse. A name
 * goes here only if that holds with every option of the package.
 */
export const OPEN_PACKAGES: ReadonlySet<string> = new Set([
	...Object.keys(BY_HAND_PACKAGES),
	// Express itself: express.json(), express.static(), express.Router()
	..."express body-parser cookie-parser compression".split(" "),
	..."multer express-fileupload connect-busboy express-formidable".split(" "),
	..."serve-static serve-favicon serve-index method-override".split(" "),
	..."connect-history-api-fallback swagger-ui-express".split(" "),
	// Headers and what a request carries
	..."hsts nocache hpp x-powered-by helmet-csp referrer-policy".split(" "),
	..."express-mongo-sanitize express-xss-sanitizer xss-clean".split(" "),
	..."express-useragent request-ip response-time connect-timeout".split(" "),
	..."express-request-id express-correlation-id cls-rtracer".split(" "),
	..."express-http-context connect-flash express-ejs-layouts".split(" "),
	..."i18n i18next-http-middleware express-async-handler".split(" "),
	// Logs, metrics and limits
	..."express-winston express-pino-logger express-prom-bundle".split(" "),
	..."express-status-monitor @sentry/node express-slow-down".split(" "),
	// A CSRF token and a schema say nothing of who calls.
	..."csurf csrf-csrf csrf-sync lusca express-validator celebrate".split(" "),
]);

export const ROUTE_DECORATORS: Readonly<Record<string, string>> = {
	Get: "GET",
	Post: "POST",
	Put: "PUT",
	Patch: "PATCH",
	Delete: "DELETE",
};

/** Beside every advice to return roles: v4's `isInRole()` often says yes to an administrator, whatever the name. */
export const ADMIN_ROLE =
	"Where isInRole() lets an administrator into everything, give them a role only for the routes that asked for that role in v4, not for those a different check protected, as a session or a key: it did not let them in.";
export const OWN_MODULE =
	"Keep this controller on v4, in a module of its own, so that the others can move";
const OWN_GUARD =
	"Write a guard class whose canActivate() reads only context.principal and context.route.params, and name it in @UseGuards()";
const OWN_INTERCEPTOR =
	"Write an interceptor class that only calls next.handle(), or remove it";
/** The fix of EXP4013, which 5.0 gives for a scope of the project's own. */
const OWN_SCOPE = `For a scope of your own, register it ${SCOPE_FIX} For one instance per request use @provide(X), for a new one each time @provideTransient(X)`;
const NO_LAZY = "Use CreateModule([...])";
const ONE_ROUTE_PER_METHOD =
	"Write one method for each HTTP method, with @Get, @Post, @Put, @Patch or @Delete";

/** Names with no v5 form, and what to do in v4 first. */
export const NO_V5_FORM: Readonly<Record<string, string>> = {
	// Routes
	Version: 'Put the version in the path, as in @controller("/v1/users")',
	All: ONE_ROUTE_PER_METHOD,
	Method: ONE_ROUTE_PER_METHOD,
	Head: "Remove it: v5 answers HEAD with the GET route of the same path",
	FileUpload: `${OWN_MODULE}. To move it, write it for v5 by hand in a createModule([...]) that createApp() lists: @POST("/avatar", { maxBodySize: 5 * 1024 * 1024 }), and in the handler, for one file, const { avatar } = (body ?? {}) as { avatar?: unknown }; if (!(avatar instanceof File)) throw new AppError("Send one file as avatar", 400). Not request.formData(): the body is read by then. maxBodySize is for the whole form; without it, over 1 MiB is a 413`,
	Render: OWN_MODULE,
	Accept: OWN_MODULE,
	Consumes: OWN_MODULE,
	Produces: OWN_MODULE,
	CsvOptions: OWN_MODULE,
	XmlOptions: OWN_MODULE,
	YamlOptions: OWN_MODULE,
	StreamResponse: OWN_MODULE,
	Validate:
		"Name the schema on the parameter: @validatedBody(schema), @validatedQuery(schema) or @validatedParam(schema)",
	params: "Use the decorator of the part you need: @param(), @query(), @headers() or @cookies()",
	injectHttpContext:
		"Take what the handler needs as parameters, and pass it to the service",
	getHttpContext:
		"Take what the handler needs as parameters, and pass it to the service",
	Catch: "Throw new AppError(message, status): v5 answers every error as a problem document",
	UseFilters:
		"Throw new AppError(message, status): v5 answers every error as a problem document",
	// Guards
	RequireOwnership:
		"Check the owner in the service, after loading the record, and throw new AppError(message, StatusCode.Forbidden)",
	RequireResourceOwner:
		"Check the owner in the service, after loading the record, and throw new AppError(message, StatusCode.Forbidden)",
	RequirePermissions: OWN_GUARD,
	RequirePermission: OWN_GUARD,
	RequirePolicy: OWN_GUARD,
	PermissionGuard: OWN_GUARD,
	AttributeBasedGuard: OWN_GUARD,
	ResourceOwnerGuard: OWN_GUARD,
	RoleGuard: "Use @RequireRoles(...)",
	AuthenticatedGuard: "Use @RequireAuthentication()",
	whenGuard: OWN_GUARD,
	sequenceGuards: "List the guards: @UseGuards(A, B)",
	// Interceptors
	PerformanceInterceptor: OWN_INTERCEPTOR,
	LoggingInterceptor: OWN_INTERCEPTOR,
	TimeoutInterceptor: OWN_INTERCEPTOR,
	whenInterceptor: OWN_INTERCEPTOR,
	unlessInterceptor: OWN_INTERCEPTOR,
	pipeInterceptors: "List the interceptors: @UseInterceptors(A, B)",
	combineInterceptors: "List the interceptors: @UseInterceptors(A, B)",
	// The container
	injectable: "Use @provide(X)",
	named: "Give each implementation its own class, and inject that class",
	tagged: "Give each implementation its own class, and inject that class",
	targetName: "Remove it",
	multiInject: "Inject one class that holds the list",
	unmanaged:
		"Pass the value from a provider: v5 creates a class with no arguments",
	postConstruct:
		"Rename the method to bootstrap(), and implement IBootstrap on a @provideSingleton() class",
	preDestroy:
		"Rename the method to shutdown(), and implement IShutdown on a @provideSingleton() class",
	provideInScope: OWN_SCOPE,
	Provider: OWN_SCOPE,
	scope: OWN_SCOPE,
	CreateLazyModule: NO_LAZY,
	createLazyModule: NO_LAZY,
	LazyModule: NO_LAZY,
	setupLazyLoadingForExpress: NO_LAZY,
	ContainerModule: "Use CreateModule([...]) with @provide() classes",
	createModule: "Use CreateModule([...]) with @provide() classes",
	// Express in a class
	ExpressoMiddleware:
		"Write it as micro middleware, in the options of the routes it is for: { middleware: [check] }. Where it is for every route, in those of createApp(). A check of the path there needs lower case: v5 matches paths in any case",
};

const OWN_LOOK_UP =
	"Put the look-up in a class of yours, marked @provideSingleton(X), and inject that: it moves as it is. To guard a whole route, let your Authenticator return the permission as a role, and use @RequireRoles()";
const NO_PART =
	"It is a part of v4 itself, so take it out. Keep what you need of it in a class of yours, marked @provideSingleton(X)";

/** String tokens v4 binds itself: no class of the project can take their place. */
export const V4_TOKENS: ReadonlyMap<string, string> = new Map(
	Object.entries({
		IPermissionService: OWN_LOOK_UP,
		ISecurityContext: OWN_LOOK_UP,
		IPermissionHierarchy:
			'Take it out, and let your Authenticator return the roles a role includes too, as in roles: ["admin", "user"]',
		IGuardCache: NO_PART,
		IScopeExtractor: NO_PART,
	}),
);

/** Names a rule of their own looks at, or that become a v5 name unchanged in meaning. */
export const HANDLED: ReadonlySet<string> = new Set([
	...Object.keys(ROUTE_DECORATORS),
	..."controller Http param query headers cookies body principal request response next".split(
		" ",
	),
	..."validatedBody validatedQuery validatedParam validatedHeaders".split(
		" ",
	),
	..."provide provideSingleton provideTransient inject optional".split(" "),
	..."CreateModule combineModules AppExpress AppContainer Scope".split(" "),
	..."OnEvent OnEvents When Event EventEmitter".split(" "),
	..."RequireAuthentication RequireRoles RequireAuth RequireRole UseGuards combineGuards Guard GuardResult".split(
		" ",
	),
	..."UseInterceptors Interceptor".split(" "),
]);

/**
 * Values of `@expressots/core` that need neither v4's container nor
 * Express: they work in a v5 application as they are.
 */
export const PLAIN: ReadonlySet<string> = new Set(
	(
		"AppError NotFoundError ValidationErrorClass Report StatusCode " +
		"FrameworkError problemFromError problemInstance statusOfError statusTitle " +
		"ERROR_TYPE_BASE_URI ERROR_TYPE_BLANK errorTypeUri errorTypeUriForStatus PROBLEM_JSON " +
		"isProductionEnvironment ServerEnvironment isCheckRun loadEnvSync " +
		"defineConfig Env envString envNumber envBoolean envEnum envUrl envPort envSecret envJson envArray envIs envWhen createSecretValue isSecretValue " +
		"Logger LogLevel parseLogLevel logLevelToString shouldLog LogPerformance LogMethod LogContext Timer measurePerformance measurePerformanceSync redact " +
		"InMemoryDBProvider BaseRepository InMemoryAdapter InMemoryDatabase Entity PrimaryKey AutoGenerate Index Unique Nullable Default HasMany HasOne BelongsTo ManyToMany SchemaRegistry IdGenerator " +
		"UniqueConstraintError EntityNotFoundError EntityAlreadyExistsError MaxRecordsExceededError EntityValidationError"
	).split(" "),
);

/**
 * The security presets of `Middleware.security()`, as `@expressots/compat` 5
 * has them: a preset without a `cors.origin` allows no other website.
 * `test/upgrade/presets.spec.ts` compares both tables with compat's own.
 */
export const SECURITY_PRESETS: Readonly<
	Record<string, Record<string, unknown>>
> = {
	standard: { headers: "helmet", rateLimit: false },
	// `origin: false` turns the cors package off: no header is sent.
	strict: {
		headers: "helmet",
		cors: { origin: false, credentials: true },
		rateLimit: { windowMs: 60000, max: 60 },
	},
	api: {
		headers: "helmet",
		cors: {
			methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
			allowedHeaders: [
				"Content-Type",
				"Authorization",
				"X-Requested-With",
			],
		},
		rateLimit: { windowMs: 60000, max: 100 },
	},
	minimal: { headers: false, rateLimit: false },
	relaxed: { headers: false, cors: { origin: true }, rateLimit: false },
};

const limited = (limit: string, extended = true) => ({
	json: { limit },
	urlencoded: { extended, limit },
});

/** The built-in middleware presets of `@expressots/compat` 5: what each turns on. */
export const MIDDLEWARE_PRESETS: Readonly<
	Record<string, Record<string, unknown>>
> = {
	api: {
		parse: limited("10mb"),
		logger: { implementation: "auto" },
		security: "api",
		compress: { level: 6 },
	},
	web: {
		parse: { ...limited("5mb"), cookies: true },
		logger: { implementation: "auto" },
		security: "standard",
		compress: true,
	},
	spa: { parse: limited("5mb"), security: "standard", compress: true },
	microservice: { parse: limited("1mb", false), compress: { level: 6 } },
	graphql: {
		parse: { json: { limit: "50mb" } },
		security: {
			headers: "helmet",
			cors: { methods: ["GET", "POST", "OPTIONS"] },
		},
		compress: true,
	},
	minimal: { parse: true },
	development: {
		parse: limited("50mb"),
		logger: { implementation: "morgan", options: { format: "dev" } },
		security: "relaxed",
	},
	production: {
		parse: limited("10mb"),
		logger: { implementation: "auto", disableInTest: true },
		security: "strict",
		compress: { level: 6 },
	},
};
