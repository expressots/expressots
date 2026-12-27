/**
 * Each rule for a module's classes: the code that must be reported, and a
 * near miss that must not. Every case is a module of one project, so the
 * compiler reads them once.
 */

import type { Finding } from "../../src/upgrade/findings";
import { appWith, project, removeProjects, rules, run } from "./project";

jest.setTimeout(60_000);
afterAll(removeProjects);

const IMPORTS = `import {
    All, body, controller, cookies, Delete, FileUpload, Get, getHttpContext, headers, Http, next, param, Patch, Post, principal, Put,
    query, request, response, validatedBody, validatedParam, validatedQuery, Version,
} from "@expressots/adapter-express";
import {
    AppError, Container, combineGuards, CreateModule, EventEmitter, Guard, GuardResult, inject, InMemoryDBProvider, injectable,
    Interceptor, Logger, LoggingInterceptor, NotFoundError, OnEvent, OnEvents, optional, provide, provideSingleton,
    provideTransient, RequireAuthentication, RequireOwnership, RequireRoles, StatusCode, UseGuards, UseInterceptors,
    When, type CallHandler, type ExecutionContext, type GuardContext, type IGuard, type IInterceptor, type Principal,
} from "@expressots/core";
import { type Authenticator } from "@expressots/core/next";
import { IsString } from "class-validator";
import { z } from "zod";
import { audit, type Caller, type Credentials, Existing, handlerPath, KEY } from "../shared";
`;

/** A controller with one route, and the classes before it. */
const route = (body: string, before = "", options = "") =>
	`${before}\n@controller("/CASE")\n${options}\nexport class C {\n${body}\n}\nexport const CASE = CreateModule([C]);`;
/** Classes listed beside no controller. */
const listed = (body: string, names: string) =>
	`${body}\nexport const CASE = CreateModule([${names}]);`;

const EVENT = "export class Happened { constructor(readonly id: string) {} }\n";

/** The case's name, its code, and every finding it gives. */
// prettier-ignore
const CASES: Array<[string, string, Array<string>]> = [
	// express-response
	["request()", route(`@Get("/") a(@request() req: any) { return { a: 1 }; }`), ["blocked express-response"]],
	["next()", route(`@Get("/") a(@next() n: any) { return { a: 1 }; }`), ["blocked express-response"]],
	["an undecorated parameter", route(`@Get("/") a(req: any) { return { a: 1 }; }`), ["blocked express-response"]],
	// express-middleware on a route
	["route middleware", route(`@Get("/", audit) a() { return { a: 1 }; }`), ["blocked express-middleware"]],
	// express-guard
	["a guard that reads a header", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(G) class G implements IGuard { async canActivate(context: GuardContext) { return context.request.header("x") === "1"; } }`, "@UseGuards(G)"), ["blocked express-guard", "changed guard-status"]],
	["a guard that hides the context in a pattern", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(G) class G implements IGuard { async canActivate({ principal, response }: GuardContext) { return !!principal && !!response; } }`, "@UseGuards(G)"), ["blocked express-guard", "changed guard-status"]],
	["a guard that passes the context on", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(G) class G implements IGuard { async canActivate(context: GuardContext) { return check(context); } }\nconst check = (c: unknown) => !!c;`, "@UseGuards(G)"), ["blocked express-guard", "changed guard-status"]],
	["v4's generated guard", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(G) class G { canActivate(req: any, res: any, next: any): any { next(); } }`, "@UseGuards(G)"), ["blocked express-guard", "changed guard-status"]],
	["a guard with an error of its own", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(G) class G implements IGuard { async canActivate(context: GuardContext) { return GuardResult.deny(new AppError("no", 403)); } }`, "@UseGuards(G)"), ["blocked express-guard", "changed guard-status"]],
	["a guard on the principal and the path", route(`@Get("/:id") a(@param("id") id: string) { return { id }; }`,
		`@Guard({ priority: 5 }) @provide(G) class G implements IGuard { priority = 5; async canActivate(context: GuardContext) { if (context.route.params.id === "x") return GuardResult.deny(); return context.principal.isInRole("a"); } }`, "@UseGuards(G)"), ["changed guard-status"]],
	["a guard that asks isAuthenticated(), and no provider that says what it asks", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(G) class G implements IGuard { async canActivate({ principal }: GuardContext) { return principal.isAuthenticated(); } }`, "@RequireAuthentication() @UseGuards(G)"), ["blocked no-v5-form", "changed guard-status"]],
	["a guard that throws", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(G) class G implements IGuard { async canActivate(context: GuardContext) { if (!context.route.params.id) throw new AppError("no", 423); return true; } }`, "@UseGuards(G)"), ["changed guard-status", "changed guard-status"]],
	["a guard with a check() of its own", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(G) class G implements IGuard { async canActivate() { return this.check(); } check() { return true; } }`, "@UseGuards(G)"), ["blocked unknown-code", "changed guard-status"]],
	["a guard made with new", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(G) class G implements IGuard { async canActivate() { return true; } }`, "@UseGuards(new G())"), ["blocked unknown-code"]],
	// express-interceptor
	["an interceptor that reads the request", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(I) class I implements IInterceptor { async intercept(context: ExecutionContext, next: CallHandler) { context.getRequest(); return next.handle(); } }`, "@UseInterceptors(I)"), ["blocked express-interceptor"]],
	["an interceptor that only goes on", route(`@Get("/") a() { return { a: 1 }; }`,
		`@Interceptor({ priority: 5 }) @provide(I) class I implements IInterceptor { readonly priority = 5; async intercept(_context: ExecutionContext, next: CallHandler) { return await next.handle(); } }`, "@UseInterceptors(I)"), []],
	["an interceptor that shapes the answer", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(I) class I implements IInterceptor { async intercept(_c: ExecutionContext, next: CallHandler) { const data = await next.handle(); return { data }; } }`, "@UseInterceptors(I)"), ["blocked express-interceptor"]],
	["an interceptor that returns nothing", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(I) class I implements IInterceptor { async intercept(_c: ExecutionContext, next: CallHandler): Promise<any> { await next.handle(); } }`, "@UseInterceptors(I)"), ["blocked express-interceptor"]],
	["an interceptor that catches", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(I) class I implements IInterceptor { async intercept(_c: ExecutionContext, next: CallHandler) { try { return await next.handle(); } catch (error) { throw error; } } }`, "@UseInterceptors(I)"), ["changed express-interceptor"]],
	["an interceptor that takes next apart", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(I) class I implements IInterceptor { async intercept(_c: ExecutionContext, { handle }: CallHandler) { return handle(); } }`, "@UseInterceptors(I)"), ["blocked unknown-code"]],
	["an interceptor made with new", route(`@Get("/") a() { return { a: 1 }; }`,
		`class I implements IInterceptor { async intercept(_c: ExecutionContext, next: CallHandler) { return next.handle(); } }`, "@UseInterceptors(new I())"), ["blocked unknown-code"]],
	["a route's interceptor outside the controller's", route(`@Get("/") @UseInterceptors(J) a() { return { a: 1 }; }`,
		`@provide(I) class I implements IInterceptor { async intercept(_c: ExecutionContext, next: CallHandler) { return next.handle(); } }
@Interceptor() @provide(J) class J implements IInterceptor { priority = 1; async intercept(_c: ExecutionContext, next: CallHandler) { return next.handle(); } }`, "@UseInterceptors(I)"), ["blocked express-interceptor"]],
	["an interceptor of the framework", route(`@Get("/") a() { return { a: 1 }; }`, "", "@UseInterceptors(LoggingInterceptor)"), ["blocked no-v5-form"]],
	["an interceptor that counts", route(`@Get("/") a() { return { a: 1 }; }`,
		`@provide(I) class I implements IInterceptor { private n = 0; async intercept(_c: ExecutionContext, next: CallHandler) { this.n++; return next.handle(); } }`, "@UseInterceptors(I)"), ["blocked request-scope"]],
	// the principal
	["principal() on an open route", route(`@Get("/") a(@principal() user: Principal<{ id: string }>) { return { id: user.details.id }; }`), ["blocked no-v5-form"]],
	["a member of a principal of its own", route(`@Get("/") @RequireAuthentication() a(@principal() user: Caller) { return { can: user.can("x") }; }`), ["blocked no-v5-form"]],
	["the principal's details and roles", route(`@Get("/") @RequireAuthentication() async a(@principal() user: Principal<{ id: string }>) { return { id: user.details.id, admin: await user.isInRole("admin") }; }`), []],
	["a guard inside a decorator of the project", route(`@Get("/") @Admin() a() { return { a: 1 }; }`, `const roles = () => RequireRoles("admin");\nconst Admin = () => roles();`), ["blocked unknown-code"]],
	["a decorator of the project with no v4 in it", route(`@Get("/") @Timed() a() { return { a: 1 }; }`, `const Timed = () => (_t: object, _k: string, d: PropertyDescriptor) => d;`), ["blocked unknown-code"]],
	["a decorator of the project on a controller", route(`@Get("/") a() { return { a: 1 }; }`, `const Timed = () => (_t: Function) => undefined;`, "@Timed()"), ["blocked unknown-code"]],
	["a decorator of the project on a guard's canActivate()", route(`@Get("/") a() { return { a: 1 }; }`,
		`const Timed = () => (_t: object, _k: string, _d: PropertyDescriptor) => undefined;\n@provide(G) class G implements IGuard { @Timed() async canActivate(context: GuardContext) { return context.principal.isInRole("a"); } }`, "@UseGuards(G)"), ["blocked unknown-code", "changed guard-status"]],
	["a decorator of the project where v5 changes no argument", route(`@Get("/") a() { return { a: this.b() }; } @Timed() b() { return 1; }`, `const Timed = () => (_t: object, _k: string, d: PropertyDescriptor) => d;`), []],
	["a decorator of another package on a route", route(`@Get("/") @IsString() a() { return { a: 1 }; }`), ["blocked unknown-code"]],
	["guarded routes in a base class", route(`@Get("/") a() { return { a: 1 }; }`, `abstract class Base { @Get("/b") @RequireRoles("admin") b() { return { b: 1 }; } }`).replace("class C {", "class C extends Base {"), ["blocked unknown-code"]],
	// guard-status
	["a role guard alone", route(`@Get("/") @RequireRoles("admin") a() { return { a: 1 }; }`), ["changed guard-status"]],
	["a role guard under authentication, which v4 runs first", route(`@Get("/") @RequireAuthentication() @RequireRoles("admin") a() { return { a: 1 }; }`), ["changed guard-status"]],
	["a role guard above authentication", route(`@Get("/") @RequireRoles("admin") @RequireAuthentication() a() { return { a: 1 }; }`), []],
	["the caller behind a guard that asks for none", route(`@Get("/") @UseGuards(G) a(@principal() user: Principal<{ id: string }>) { return { id: user.details.id }; }`,
		`@provide(G) class G implements IGuard { async canActivate() { return true; } }`), ["changed guard-status", "changed guard-status"]],
	["a role guard after authentication", route(`@Get("/") @RequireRoles("admin") a() { return { a: 1 }; }`, "", "@RequireAuthentication()"), []],
	// bodies
	["body()", route(`@Post("/") a(@body() dto: Credentials) { return { a: dto.email }; }`), ["blocked unvalidated-body"]],
	["a zod schema", route(`@Post("/") a(@validatedBody(S) dto: z.infer<typeof S>) { return dto; }`, "const S = z.object({ a: z.string() });"), []],
	["a class-validator class", route(`@Post("/") a(@validatedBody(Dto) dto: Dto) { return { a: dto.a }; }`, "class Dto { @IsString() a!: string; }"), ["blocked class-schema"]],
	["a class-validator class on body()", route(`@Post("/") a(@body() dto: Dto) { return { a: dto.a }; }`, "class Dto { @IsString() a!: string; }"), ["blocked class-schema"]],
	["an object that is no schema", route(`@Post("/") a(@validatedBody(S) dto: any) { return { a: 1 }; }`, "const S = { a: 1 };"), ["blocked class-schema"]],
	["a schema and no type", route(`@Post("/") a(@validatedBody(z.object({ a: z.string() })) dto) { return { a: 1 }; }`), ["blocked unknown-code"]],
	["the body twice", route(`@Post("/") a(@validatedBody(S) dto: z.infer<typeof S>, @validatedBody(S) again: z.infer<typeof S>) { return { dto, again }; }`, "const S = z.object({ a: z.string() });"), ["blocked unknown-code"]],
	["the whole query with a type nothing checks", route(`@Get("/") a(@query() all: { page: string }) { return { all }; }`), ["blocked param-type"]],
	["the whole query by any name", route(`@Get("/") a(@query() all: Record<string, any>) { return { all }; }`), []],
	["a schema for one name", route(`@Get("/:id") a(@validatedParam("id", z.string()) id: string) { return { id }; }`), ["blocked unknown-code"]],
	// empty-get
	["a GET that can be undefined", route(`@Get("/") a() { return [1].find((n) => n > 1); }`), ["blocked empty-get"]],
	["a GET that can be null, in a promise", route(`@Get("/") async a(): Promise<{ a: 1 } | null> { return null; }`), ["blocked empty-get"]],
	["a GET that can be null, in a promise of a class of its own", route(`@Get("/") a() { return new Found<{ a: 1 } | null>(null); }`, "class Found<T> implements PromiseLike<T> { constructor(private one: T) {} then<A = T, B = never>(ok?: ((one: T) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) { return Promise.resolve(this.one).then(ok, no); } }"), ["blocked empty-get"]],
	["a GET of a promise of a class of its own", route(`@Get("/") a() { return new Found({ a: 1 }); }`, "class Found<T> implements PromiseLike<T> { constructor(private one: T) {} then<A = T, B = never>(ok?: ((one: T) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) { return Promise.resolve(this.one).then(ok, no); } }"), []],
	["a GET that returns nothing", route(`@Get("/") a() {}`), ["blocked empty-get"]],
	["a GET of any", route(`@Get("/") a(): any { return 1; }`), ["changed empty-get"]],
	["a GET that throws", route(`@Get("/") a() { const n = [1].find((n) => n > 1); if (!n) throw new NotFoundError("n"); return { n }; }`), []],
	// v4 dropped the value of these, and v5 says status: 204
	["a PUT that returns a value", route(`@Put("/") a() { return { a: 1 }; }`), []],
	["a DELETE that returns nothing", route(`@Delete("/:id") async a(@param("id") id: string): Promise<void> { void id; }`), []],
	["204 with a value", route(`@Http(204) @Post("/") a() { return { a: 1 }; }`), []],
	["204 with text on a PUT", route(`@Http(StatusCode.NoContent) @Put("/") a() { return "Ok"; }`), []],
	["204 with any", route(`@Http(204) @Delete("/") a(): any { return 1; }`), []],
	["204 with any on a GET, a 404 when empty", route(`@Http(204) @Get("/") a(): any { return 1; }`), ["changed empty-get"]],
	["a GET that returns text with a status", route(`@Http(202) @Get("/") a() { return "Ok"; }`), ["changed string-html"]],
	["a status on two routes", route(`@Http(202) @Post("/") @Post("/b") a() { return { a: 1 }; }`), ["blocked unknown-code"]],
	["a POST that returns text", route(`@Post("/") a() { return "Ok"; }`), ["changed string-html"]],
	["a GET that returns text", route(`@Get("/") a() { return "Ok"; }`), ["changed string-html"]],
	["a DELETE that returns text v4 dropped", route(`@Delete("/") a() { return "Ok"; }`), []],
	["a POST that returns nothing", route(`@Post("/") a() {}`), []],
	["a named status", route(`@Http(StatusCode.Accepted) @Post("/") a() { return { a: 1 }; }`), []],
	["a status from elsewhere", route(`@Http(Number(process.env.S)) @Post("/") a() { return { a: 1 }; }`), ["blocked unknown-code"]],
	// param-type
	["a boolean path parameter", route(`@Get("/:on") a(@param("on") on: boolean) { return { on }; }`), ["changed param-type"]],
	["a number on a POST", route(`@Post("/:id") a(@param("id") id: number) { return { id }; }`), ["blocked param-type"]],
	["a parameter the handler parses", route(`@Get("/:id") a(@param("id") id: string) { return { id: Number(id) }; }`), ["changed param-type"]],
	["a number in the query", route(`@Get("/") a(@query("page") page: number) { return { page }; }`), ["blocked param-type"]],
	["a path parameter the path has not", route(`@Get("/:id") a(@param("userId") id: string) { return { id }; }`), ["blocked unknown-code"]],
	["the rest of a path", route(`@Get("/*rest") a(@param("rest") rest: string) { return { rest }; }`), ["changed param-type"]],
	["strings", route(`@Get("/") a(@query("p") p: string | undefined, @headers("user-agent") ua: string, @cookies("sid") sid: string) { return { p, ua, sid }; }`), ["changed param-type"]],
	// paths
	["a path with a pattern", route(`@Get("/:id(\\\\d+)") a() { return { a: 1 }; }`), ["blocked no-v5-form"]],
	["a path in a const", route(`@Get(handlerPath) a() { return { a: 1 }; }`), []],
	["a path from the environment", route(`@Get(process.env.P!) a() { return { a: 1 }; }`), ["blocked unknown-code"]],
	// no-v5-form, from the table
	["Version", route(`@Get("/") a() { return { a: 1 }; }`, "", `@Version("1")`), ["blocked no-v5-form"]],
	["All", route(`@All("/") a() { return { a: 1 }; }`), ["blocked no-v5-form"]],
	["RequireOwnership", route(`@Get("/:id") @RequireAuthentication() @RequireOwnership() a() { return { a: 1 }; }`), ["blocked no-v5-form"]],
	["FileUpload", route(`@Post("/") @FileUpload({ fieldName: "a" }) a() { return { a: 1 }; }`), ["blocked no-v5-form"]],
	["a function of the file", route(`@Get("/") a() { return who(); }`, "const who = () => ({ at: getHttpContext({} as never) });"), ["blocked no-v5-form"]],
	// injection
	["a string token", route(`@inject("IClock") private clock: any;\n@Get("/") a() { return { a: 1 }; }`), ["blocked string-token"]],
	["a string token in a const", route(`@inject(KEY) private clock: any;\n@Get("/") a() { return { a: 1 }; }`), ["blocked string-token"]],
	["a class provided for a string", listed(`@provide("IClock") class Clock {}`, "Clock"), ["blocked string-token"]],
	["the container", route(`@inject(Container) private c: Container;\n@Get("/") a() { return { a: 1 }; }`), ["blocked no-v5-form", "blocked unknown-code"]],
	["a logger and an emitter", route(`constructor(@inject(Logger) private readonly l: Logger, @inject(EventEmitter) private readonly e: EventEmitter) {}\n@Get("/") a() { return { a: 1 }; }`), []],
	["a parameter used in the constructor", listed(`@provideSingleton(P) class P {}\n@provideSingleton(Q) class Q { constructor(@inject(P) p: P) { void p; } }`, "Q"), ["blocked unknown-code"]],
	["a parameter used through this", listed(`@provideSingleton(P) class P { go() {} }\n@provideSingleton(Q) class Q { constructor(@inject(P) private readonly p: P) { this.p.go(); } }`, "Q"), []],
	["an interface in the constructor", listed(`@provideSingleton(Q) class Q { constructor(private readonly p: Credentials) {} }`, "Q"), ["blocked unknown-code"]],
	["a class by its type alone", listed(`@provideSingleton(P) class P {}\n@provideSingleton(Q) class Q { constructor(private readonly p: P) {} }`, "Q"), []],
	["a v4 base class", listed(`@provideSingleton(P) class P {}\n@provideSingleton(Q) class Q extends P {}`, "Q"), ["blocked unknown-code"]],
	["@injectable()", listed(`@injectable() class P {}`, "P"), ["blocked no-v5-form"]],
	// lifetimes
	["a singleton with a per-request class", listed(`@provide(P) class P { items: string[] = []; }\n@provideSingleton(Q) class Q { @inject(P) private p: P; }`, "Q"), ["changed request-scope", "blocked request-scope"]],
	["a field set in a method", listed(`@provide(P) class P { readonly last: string = ""; set(v: string) { (this as any).x = v; } }\n@provide(Q) class Q { @inject(P) private p: P; swap(p: P) { this.p = p; } }`, "P, Q"), ["changed request-scope", "changed request-scope"]],
	["a value of its own at each start", listed(`@provide(P) class P { readonly id = Math.random(); }`, "P"), ["changed request-scope"]],
	["a value every start has", listed(`@provide(P) class P { readonly port = Number(process.env.PORT ?? 3000); }`, "P"), []],
	["a field set in a pattern", listed(`@provide(P) class P { readonly a: string = ""; set(v: string[]) { [(this as any).a] = v; } }`, "P"), ["changed request-scope"]],
	["a class that hands itself on", listed(`@provide(P) class P { go() { keep(this); } }\nconst keep = (one: unknown) => void one;`, "P"), ["changed request-scope"]],
	["a provider with a token of its own", listed(`abstract class Repo { abstract all(): string[]; }\n@provide(Repo) class Memory extends Object implements Repo { items: string[] = []; all() { return this.items; } }\n@provideSingleton(Q) class Q { @inject(Repo) private r: Repo; }`, "Q"), ["changed request-scope", "blocked request-scope"]],
	["a transient class", listed(`@provideTransient(P) class P { items: string[] = []; }`, "P"), []],
	// events
	["an event with a retry", listed(`${EVENT}@provide(H) @OnEvent(Happened, { retry: 3 } as any) class H { async handle(e: Happened) { void e; } }`, "H"), ["blocked event-options"]],
	["@When and @OnEvents", listed(`${EVENT}@provide(H) @When(() => true) @OnEvents([Happened]) class H { async handle(e: Happened) { void e; } }`, "H"), ["blocked event-options", "blocked event-options"]],
	["emitAndWait()", route(`@inject(EventEmitter) private e: EventEmitter;\n@Post("/") async a() { await this.e.emitAndWait(new Happened("1")); return { a: 1 }; }`, EVENT), ["blocked event-options"]],
	["a handler nobody lists, found by its event", route(`@inject(EventEmitter) private e: EventEmitter;\n@Post("/") async a() { await this.e.emit(new Happened("1")); return { a: 1 }; }`,
		`${EVENT}@provide(H) @OnEvent(Happened) class H { private seen = 0; async handle(e: Happened) { this.seen++; void e; } }`), ["blocked request-scope"]],
	// life cycle
	["shutdown(signal)", listed(`@provideSingleton(P) class P { shutdown(signal?: string) { console.log(signal); } }`, "P"), ["changed shutdown-signal"]],
	["shutdown()", listed(`@provideSingleton(P) class P { shutdown() {} }`, "P"), []],
	// the module
	["a module with bindings", `@provideSingleton(P) class P {}\nexport const CASE = CreateModule([P], (bind) => { void bind; });`, ["blocked unknown-code"]],
	["a module that is not CreateModule", "export const CASE: any = Object({});", ["blocked unknown-code"]],
	["a class of another package", listed("", "InMemoryDBProvider"), ["blocked unknown-code"]],
];

const NAMES = CASES.map((_, index) => `Case${index}Module`);
let findings: Array<Finding>;

beforeAll(() => {
	const files: Record<string, string> = {
		"src/app.ts": appWith(`[${NAMES.join(", ")}]`, {
			before: NAMES.map(
				(name, index) =>
					`import { ${name} } from "./cases/case-${index}";`,
			).join("\n"),
		}),
		"src/shared.ts": `import { type Principal, provideSingleton } from "@expressots/core";
import { type Authenticator } from "@expressots/core/next";
export const audit = (_req: unknown, _res: unknown, next: () => void) => next();
export interface Credentials { email: string; age?: number; tags: Array<string>; role: "a" | "b"; on: boolean }
export interface Caller extends Principal { can(what: string): boolean }
export class Existing implements Authenticator { authenticate() { return undefined; } }
export const handlerPath = "/named";
export const KEY = Symbol("clock");
`,
	};
	CASES.forEach(([, code], index) => {
		files[`src/cases/case-${index}.ts`] =
			`${IMPORTS}\n${code.replace(/"\/CASE"/g, `"/case-${index}"`).replace(/CASE/g, NAMES[index])}\n`;
	});
	({ findings } = run(project(files)));
});

it.each(CASES.map(([name, , expected], index) => [name, index, expected]))(
	"%s",
	(_name, index, expected) => {
		const own = findings
			// What reads process.env as it loads is said of no module.
			.filter(
				({ file, rule }) =>
					file === `src/cases/case-${index}.ts` &&
					rule !== "env-order",
			)
			.sort((a, b) => a.line - b.line);
		expect(rules(own).sort()).toEqual(
			[...(expected as Array<string>)].sort(),
		);
		for (const { module, message, fix } of own) {
			expect(module).toBe(NAMES[index as number]);
			expect(message).toMatch(/\.$/);
			expect(fix).toMatch(/\S.*[.)]$/);
		}
	},
);

it("reports nothing outside the cases", () => {
	expect(
		findings.filter(
			({ file, rule }) =>
				!file.startsWith("src/cases/") && rule !== "mixed-state",
		),
	).toEqual([]);
});

it("writes a schema that fits the body's type", () => {
	const index = CASES.findIndex(([name]) => name === "body()");
	expect(
		findings.find(({ file }) => file === `src/cases/case-${index}.ts`)?.fix,
	).toContain(
		'z.object({ email: z.string(), age: z.number().optional(), tags: z.array(z.string()), role: z.enum(["a", "b"]), on: z.boolean() })',
	);
});

it("lets a guard ask isAuthenticated() where the provider only looks for a caller", () => {
	const index = CASES.findIndex(([name]) => name.includes("isAuthenticated"));
	const [, code] = CASES[index];
	const [blocked, ...others] = findings.filter(
		({ file, rule }) =>
			file === `src/cases/case-${index}.ts` && rule === "no-v5-form",
	);
	expect(others).toEqual([]);
	expect(blocked.message).toContain("does not find the AuthProvider");

	const found = run(
		project({
			"src/app.ts": appWith("[CASE]", {
				before: `import { CASE } from "./cases/case";\nimport { Callers } from "./callers";`,
				configure:
					"setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, Callers);",
			}),
			"src/callers.ts": `import { provide } from "@expressots/core";
import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provide(Callers) export class Callers { async getUser(req: any): Promise<any> { return { details: { id: req.id }, isAuthenticated: async () => Boolean(req.id), isInRole: async () => false, isResourceOwner: async () => false }; } }
@provideSingleton() export class Known implements Authenticator { authenticate() { return undefined; } }
`,
			"src/cases/case.ts": `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule, provide, RequireAuthentication, UseGuards, type GuardContext, type IGuard } from "@expressots/core";
${code}
`,
		}),
	).findings;
	expect(rules(found)).toEqual([
		"changed auth-provider", // Nothing uses v4's provider any more.
		"changed legacy-decorators",
		"changed auth-provider", // Whom authenticate() returns undefined for.
		"changed guard-status",
	]);
});
