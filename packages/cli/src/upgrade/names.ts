/**
 * v4's names, by what becomes of them in v5. A value imported from
 * ExpressoTS that is in none of these tables blocks its module:
 * `upgrade` does not guess.
 */

/**
 * The entry of `@expressots/micro` that exports `cors()` and
 * `secureHeaders()`. Named in one place: it is built separately.
 */
export const MIDDLEWARE_ENTRY = "@expressots/micro/middleware";

/** Middleware v4 applies that {@link MIDDLEWARE_ENTRY} replaces. */
export const V5_MIDDLEWARE: Readonly<Record<string, string>> = {
	helmet: "secureHeaders()",
	cors: "cors()",
};

/**
 * Middleware v5 has and `upgrade` does not write, by what v4 calls it: a
 * rate limit belongs on single routes, and what to log is the user's to say.
 */
export const V5_BY_HAND: Readonly<Record<string, string>> = {
	"rate-limit":
		"put rateLimit() of @expressots/micro/node on single routes such as sign-in (behind a proxy it needs trustProxy, an option of serve())",
	"request-log": `add requestLog() of ${MIDDLEWARE_ENTRY} to the middleware of createApp()`,
};

/** The Express packages that do what {@link V5_BY_HAND} names. */
export const BY_HAND_PACKAGES: Readonly<Record<string, string>> = {
	"express-rate-limit": "rate-limit",
	morgan: "request-log",
	"pino-http": "request-log",
};

export const ROUTE_DECORATORS: Readonly<Record<string, string>> = {
	Get: "GET",
	Post: "POST",
	Put: "PUT",
	Patch: "PATCH",
	Delete: "DELETE",
};

const OWN_MODULE =
	"Keep this controller on v4, in a module of its own, so that the others can move";
const OWN_GUARD =
	"Write a guard class whose canActivate() reads only context.principal and context.route.params, and name it in @UseGuards()";
const OWN_INTERCEPTOR =
	"Write an interceptor class that only calls next.handle(), or remove it";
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
	FileUpload: OWN_MODULE,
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
	provideInScope:
		"Use @provideSingleton(X), @provide(X) (per request) or @provideTransient(X)",
	Provider:
		"Use @provideSingleton(X), @provide(X) (per request) or @provideTransient(X)",
	scope: "Use @provideSingleton(X), @provide(X) (per request) or @provideTransient(X)",
	CreateLazyModule: NO_LAZY,
	createLazyModule: NO_LAZY,
	LazyModule: NO_LAZY,
	setupLazyLoadingForExpress: NO_LAZY,
	ContainerModule: "Use CreateModule([...]) with @provide() classes",
	createModule: "Use CreateModule([...]) with @provide() classes",
	// Express in a class
	ExpressoMiddleware:
		"Write it as an interceptor, or as micro middleware for createApp(..., { middleware })",
};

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

/** The security presets of v4's `Middleware.security()`, as their losses. */
export const SECURITY_PRESETS: Readonly<
	Record<string, Record<string, unknown>>
> = {
	standard: { headers: "helmet", cors: true, rateLimit: false },
	// `origin: false` turns the cors package off: no header is sent.
	strict: {
		headers: "helmet",
		cors: { origin: false },
		rateLimit: { windowMs: 60000, max: 60 },
	},
	api: {
		headers: "helmet",
		cors: { origin: true, credentials: true },
		rateLimit: { windowMs: 60000, max: 100 },
	},
	minimal: { headers: false, cors: true, rateLimit: false },
	relaxed: { headers: false, cors: true, rateLimit: false },
};

const limited = (limit: string) => ({
	json: { limit },
	urlencoded: { limit },
});

/** v4's built-in middleware presets: what each turns on. */
export const MIDDLEWARE_PRESETS: Readonly<
	Record<string, Record<string, unknown>>
> = {
	api: {
		parse: limited("10mb"),
		logger: true,
		security: "api",
		compress: true,
	},
	web: {
		parse: limited("5mb"),
		logger: true,
		security: "standard",
		compress: true,
	},
	spa: { parse: limited("5mb"), security: "standard", compress: true },
	microservice: { parse: limited("1mb"), compress: true },
	graphql: {
		parse: { json: { limit: "50mb" } },
		security: {
			headers: "helmet",
			cors: { origin: true, methods: ["GET", "POST", "OPTIONS"] },
		},
		compress: true,
	},
	minimal: {},
	development: {
		parse: limited("50mb"),
		logger: true,
		security: "relaxed",
	},
	production: {
		parse: limited("10mb"),
		logger: true,
		security: "strict",
		compress: true,
	},
};
