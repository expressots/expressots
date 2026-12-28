/**
 * Names people write from NestJS and from v4 that v5's `@expressots/core`
 * does not have, and what to write in their place. A test runs and compiles
 * every `write`, so each works as it stands with classes of its names.
 *
 * Loaded only when an application does not start.
 */

/** Where `write` goes, as the fix says it. */
type Place =
	| "above the class"
	| "above the method"
	| "above a class with handle(event)"
	| "as a member of the class"
	| "in the handler"
	| "in place of the class"
	| "in its place";

/** What to write for some names. */
export interface Replacement {
	/** Names of v4's core or adapter; NestJS may have them too. */
	v4?: string;
	/** Names of NestJS, or of another v5 package, alone. */
	other?: string;
	write: string;
	place: Place;
	/** Where names in `write` come from that core does not export. */
	from?: string;
	/** What else has to be true. */
	note?: string;
}

const MICRO = "@expressots/micro/middleware";
const NODE = "@expressots/micro/node";

const route = (method: string): Replacement => ({
	v4: method[0] + method.slice(1).toLowerCase(),
	write: `@${method}("/")`,
	place: "above the method",
});

export const REPLACEMENTS: ReadonlyArray<Replacement> = [
	// Classes
	{
		other: "Injectable Service Repository",
		v4: "injectable",
		write: "@provideSingleton()",
		place: "above the class",
	},
	{
		other: "Controller",
		write: '@controller("/users")',
		place: "above the class",
	},
	{
		v4: "Version",
		write: '@controller("/v1/users")',
		place: "above the class",
	},
	{
		v4: "Scope",
		write: '@controller("/users", { scope: "request" })',
		place: "above the class",
		note: "For a provider, @provide() is one instance per request, @provideSingleton() one for all.",
	},
	{
		other: "Module",
		v4: "CreateModule ContainerModule CreateLazyModule createLazyModule",
		write: "export const UserModule = createModule([UserController, UserService]);",
		place: "in its place",
		note: "Modules it imports go in createApp([...]).",
	},
	// Routes
	...["GET", "POST", "PUT", "PATCH", "DELETE"].map(route),
	{
		v4: "Http Method",
		write: '@GET("/")',
		place: "above the method",
		note: "Its siblings are @POST, @PUT, @PATCH and @DELETE.",
	},
	{
		v4: "UseGuards RequireAuthentication RequireAuth",
		write: '@GET("/", { guards: [requireAuth()] })',
		place: "above the method",
	},
	{
		v4: "RequireRoles RequireRole",
		other: "Roles",
		write: '@GET("/", { guards: [requireRoles("admin")] })',
		place: "above the method",
	},
	{
		v4: "RequirePermissions RequirePermission",
		write: '@GET("/", { guards: [requireRoles("orders:read")] })',
		place: "above the method",
		note: "v5 has no permissions beside roles: your Authenticator has to return them in roles.",
	},
	{
		v4: "RequireOwnership RequireResourceOwner",
		write: 'export const isOwner: Guard = { name: "isOwner", check: () => false };',
		place: "in its place",
		note: "List it in guards: [isOwner]. It refuses everybody until check({ principal, params }) compares the caller with params, as your isResourceOwner() did.",
	},
	{
		other: "Public",
		write: '@GET("/", { public: true })',
		place: "above the method",
	},
	{
		v4: "UseInterceptors",
		write: '@GET("/", { interceptors: [TimingInterceptor] })',
		place: "above the method",
	},
	{
		v4: "Validate ValidateDTO",
		other: "UsePipes ValidationPipe",
		write: '@POST("/", { body: CreateUserSchema })',
		place: "above the method",
	},
	{
		other: "HttpCode",
		write: '@POST("/", { status: StatusCode.Created })',
		place: "above the method",
	},
	{
		v4: "FileUpload",
		other: "UploadedFile FileInterceptor",
		write: '@POST("/avatar", { maxBodySize: 5 * 1024 * 1024, body: z.object({ avatar: z.file() }) })',
		place: "above the method",
		from: "zod",
	},
	// Answers
	{
		other: "Header",
		write: 'return Response.json({ ok: true }, { headers: { "x-name": "value" } });',
		place: "in the handler",
	},
	{
		other: "Redirect",
		write: 'return new Response(null, { status: 302, headers: { location: "/users" } });',
		place: "in the handler",
	},
	{
		other: "HttpStatus",
		write: "StatusCode.Created",
		place: "in its place",
	},
	{
		v4: "NotFoundError Report Catch UseFilters BaseExceptionFilter",
		other: "HttpException NotFoundException",
		write: 'throw new AppError("No such user", StatusCode.NotFound);',
		place: "in its place",
		note: "v5 answers every error as a problem document, without a filter.",
	},
	...(
		[
			["BadRequestException", "BadRequest"],
			["UnauthorizedException", "Unauthorized"],
			["ForbiddenException", "Forbidden"],
			["ConflictException", "Conflict"],
			["InternalServerErrorException", "InternalServerError"],
		] as const
	).map(([other, status]): Replacement => ({
		other,
		write: `throw new AppError("What went wrong", StatusCode.${status});`,
		place: "in its place",
	})),
	// Providers
	{
		other: "Inject InjectRepository",
		write: "private readonly users = inject(UserRepository);",
		place: "as a member of the class",
	},
	{
		v4: "optional",
		other: "Optional",
		write: "private readonly users = inject(UserRepository, { optional: true });",
		place: "as a member of the class",
	},
	{
		v4: "postConstruct",
		other: "OnModuleInit",
		write: "async bootstrap(): Promise<void> {}",
		place: "as a member of the class",
	},
	{
		v4: "preDestroy",
		other: "OnModuleDestroy",
		write: "async shutdown(): Promise<void> {}",
		place: "as a member of the class",
	},
	{
		v4: "OnEvent",
		write: "@onEvent(UserCreated)",
		place: "above a class with handle(event)",
		note: "List that class in a createModule([...]).",
	},
	// Guards and interceptors
	{
		other: "AuthGuard",
		v4: "AuthenticatedGuard",
		write: "requireAuth()",
		place: "in its place",
	},
	{
		v4: "RoleGuard",
		other: "RolesGuard",
		write: 'requireRoles("admin")',
		place: "in its place",
		note: 'Name the roles it lets in, in place of "admin".',
	},
	{
		v4: "Guard PermissionGuard ResourceOwnerGuard AttributeBasedGuard RequirePolicy whenGuard sequenceGuards",
		other: "CanActivate",
		write: 'export const isAdmin: Guard = { name: "isAdmin", check: ({ principal }) => principal?.isInRole("admin") === true };',
		place: "in its place",
		note: "List it in guards: [isAdmin], and write in check() what yours checked.",
	},
	{
		v4: "Interceptor",
		other: "NestInterceptor",
		write: 'export const timing: Interceptor = { name: "timing", intercept: async (context, next) => await next() };',
		place: "in its place",
		note: "List it in interceptors: [timing], and write in intercept() what yours did.",
	},
	{
		v4: "ExpressoMiddleware Middleware",
		other: "NestMiddleware",
		write: 'createApp([UserModule], { middleware: [cors({ origin: "https://app.example.com" }), secureHeaders()] })',
		place: "in its place",
		from: MICRO,
	},
	// The application
	{
		v4: "AppExpress AppContainer",
		other: "NestFactory",
		write: "export const app = createApp([UserModule]);",
		place: "in its place",
	},
	{
		v4: "bootstrap",
		other: "serve",
		write: "serve(app, { port: 3000 })",
		place: "in its place",
		from: NODE,
		note: "app is what createApp() returns.",
	},
	{
		v4: "loadEnvSync defineConfig Env envString envNumber envBoolean envEnum envUrl envPort envSecret ServerEnvironment",
		other: "ConfigService ConfigModule",
		write: "export const env = defineEnv(z.object({ PORT: z.coerce.number().default(3000) }));",
		place: "in its place",
		from: "zod",
	},
	{
		v4: "Logger",
		other: "ConsoleLogger",
		write: 'console.log("...")',
		place: "in its place",
		note: "requestLog() of @expressots/micro/middleware logs each request.",
	},
	// Of v5, in another package
	...(
		[
			["cors", 'cors({ origin: "https://app.example.com" })', MICRO],
			["secureHeaders", "secureHeaders()", MICRO],
			["requestLog", "requestLog()", MICRO],
			["rateLimit", "rateLimit()", NODE],
		] as const
	).map(([other, call, from]): Replacement => ({
		other,
		write: `{ middleware: [${call}] }`,
		place: "in its place",
		from,
		note: "It is an option of createApp() and of a route.",
	})),
];

/** The part of the handler's object that has what a parameter decorator gave. */
export const PARTS: Readonly<Record<string, string>> = {
	Body: "body",
	body: "body",
	validatedBody: "body",
	UploadedFile: "body",
	UploadedFiles: "body",
	Param: "params",
	Params: "params",
	param: "params",
	params: "params",
	validatedParam: "params",
	Query: "query",
	query: "query",
	validatedQuery: "query",
	Headers: "headers",
	headers: "headers",
	validatedHeaders: "headers",
	Cookies: "cookies",
	cookies: "cookies",
	Req: "request",
	Request: "request",
	request: "request",
	User: "principal",
	CurrentUser: "principal",
	principal: "principal",
};

/** Parameters that write the answer, which v5's handler returns. */
export const ANSWERS: ReadonlySet<string> = new Set(
	"Res Response response Next next".split(" "),
);

/** Of `PARTS` and `ANSWERS`, v4's own. */
const V4_PARAMETERS = new Set(
	(
		"body param params query headers cookies request response principal next " +
		"validatedBody validatedParam validatedQuery validatedHeaders"
	).split(" "),
);

const has = (names: string | undefined, name: string): boolean =>
	names?.split(" ").includes(name) ?? false;

export const replacementOf = (name: string): Replacement | undefined =>
	REPLACEMENTS.find(({ v4, other }) => has(v4, name) || has(other, name));

/** Whether v4's core or adapter has the name, which is EXP1012. */
export const isOfV4 = (name: string): boolean =>
	V4_PARAMETERS.has(name) || REPLACEMENTS.some(({ v4 }) => has(v4, name));

/** The value names of core that `write` uses, for the import. */
export const namesIn = (
	write: string,
	core: ReadonlySet<string>,
): Array<string> => [
	...new Set(
		(
			write
				.replace(/"[^"]*"/g, "")
				.match(/(?<![.\w])[A-Za-z]\w*(?!\w|\s*:)/g) ?? []
		).filter((name) => core.has(name)),
	),
];
