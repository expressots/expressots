/** The rewrites of `routes.ts` and `guards.ts`, before and after: see `cases.ts`. */

import { type Case, checkCases } from "./cases";
import { appWith, project, rules, run } from "./project";

// prettier-ignore
const ROUTES: Array<Case> = [
	{
		name: "path parameters, with what v4 converts",
		list: "One",
		before: `import { controller, Delete, Get, param, Patch } from "@expressots/adapter-express";

@controller("/one")
export class One {
    @Get("/:id")
    get(@param("id") id: string) { return { id }; }

    @Get("/:org/users/:id")
    two(@param("org") org: string, @param("id") userId: number) { return { org, userId }; }

    @Patch("/:id/:on")
    turn(@param("id") id: string, @param("id") again: string, @param("on") on: boolean) { return { id, again, on }; }

    @Delete("/:id")
    async remove(@param() all: Record<string, string>): Promise<void> { void all; }
}
`,
		after: `import { controller, DELETE, GET, PATCH } from "@expressots/core/next";
import { z } from "zod";

@controller("/one")
export class One {
    @GET("/:id", { params: z.object({ id: z.string() }) })
    get({ params: { id } }: { params: { id: string } }) { return { id }; }

    @GET("/:org/users/:id", {
        params: z.object({ org: z.string(), id: z.coerce.number() }),
    })
    two({
        params: { org, id: userId },
    }: {
        params: { org: string; id: number };
    }) { return { org, userId }; }

    @PATCH("/:id/:on", {
        params: z.object({ id: z.string(), on: z.string().transform((value) => value === "true" || value === "1") }),
        status: 204,
    })
    turn({
        params: { id, id: again, on },
    }: {
        params: { id: string; on: boolean };
    }) { return { id, again, on }; }

    @DELETE("/:id")
    async remove({
        params: all,
    }: {
        params: Record<string, string>;
    }): Promise<void> { void all; }
}
`,
	},
	{
		name: "query values, which may be missing",
		list: "One",
		before: `import { controller, Get, query } from "@expressots/adapter-express";
import { z as zod } from "zod";

export const Unused = zod.string();

@controller("/one")
export class One {
    @Get("/add")
    add(@query("a") a: string, @query("b-side") b: string | undefined, @query("c") c = "3", @query("d") d?: any) { return { sum: Number(a) + Number(b) + Number(c), d }; }

    @Get("/all")
    all(@query() every) { return { every }; }
}
`,
		after: `import { controller, GET } from "@expressots/core/next";
import { z as zod } from "zod";

export const Unused = zod.string();

@controller("/one")
export class One {
    @GET("/add", {
        query: zod.object({ a: zod.string().optional(), "b-side": zod.string().optional(), c: zod.string().optional(), d: zod.string().optional() }),
    })
    add({
        query: { a, "b-side": b, c = "3", d },
    }: {
        query: { a?: string; "b-side"?: string; c?: string; d?: any };
    }) { return { sum: Number(a) + Number(b) + Number(c), d }; }

    @GET("/all")
    all({ query: every }: { query: Record<string, string | Array<string>> }) { return { every }; }
}
`,
	},
	{
		name: "headers and cookies, which nothing checks",
		list: "One",
		before: `import { controller, cookies, Get, headers } from '@expressots/adapter-express'

@controller('/one')
export class One {
	@Get('/')
	get(@headers('User-Agent') agent: string, @headers('X-Tenant') tenant: string | undefined, @cookies('sid') sid?: string) {
		return { agent, tenant, sid }
	}
}
`,
		after: `import { controller, GET } from '@expressots/core/next'

@controller('/one')
export class One {
	@GET('/')
	get({
		headers: { 'user-agent': agent, 'x-tenant': tenant },
		cookies: { sid },
	}: {
		headers: Record<string, string>;
		cookies: { sid?: string };
	}) {
		return { agent, tenant, sid }
	}
}
`,
	},
	{
		name: "the schemas the code names",
		list: "One",
		before: `import { controller, Post, validatedBody, validatedHeaders, validatedParam, validatedQuery } from "@expressots/adapter-express";
import type { z } from "zod";
import { Body, Head, Page, Path } from "./schemas";

@controller("/one")
export class One {
    /** Adds one. */
    @Post("/:id") // by id
    create(
        // from the path
        @validatedParam(Path) path: z.infer<typeof Path>,
        @validatedQuery(Page) { page }: z.infer<typeof Page>,
        @validatedHeaders(Head) head,
        @validatedBody(Body) body: z.infer<typeof Body>,
    ): { ok: boolean } {
        return { ok: !!path.id && page > 0 && !!head && !!body.name };
    }
}
`,
		after: `import { controller, POST, StatusCode } from "@expressots/core/next";
import type { z } from "zod";
import { Body, Head, Page, Path } from "./schemas";

@controller("/one")
export class One {
    /** Adds one. */
    // from the path
    @POST("/:id", {
        params: Path,
        query: Page,
        headers: Head,
        body: Body,
        status: StatusCode.Created,
    }) // by id
    create({
        params: path,
        query: { page },
        headers: head,
        body,
    }: {
        params: z.infer<typeof Path>;
        query: z.infer<typeof Page>;
        headers: z.infer<typeof Head>;
        body: z.infer<typeof Body>;
    }): { ok: boolean } {
        return { ok: !!path.id && page > 0 && !!head && !!body.name };
    }
}
`,
		files: { "schemas.ts": `import { z } from "zod";
export const Path = z.object({ id: z.string() });
export const Page = z.object({ page: z.coerce.number() });
export const Head = z.object({ "x-id": z.string() });
export const Body = z.object({ name: z.string() });
` },
	},
	{
		name: "statuses, where v5's own would be another",
		list: "One",
		before: `import { controller, Delete, Get, Http, Patch, Post, Put } from "@expressots/adapter-express";
import { StatusCode } from "@expressots/core";

@controller("/one")
export class One {
    @Post("/made")
    made() { return { a: 1 }; }

    @Http(StatusCode.Accepted)
    @Post("/taken")
    taken() { return { a: 1 }; }

    @Post("/ok")
    @Http(200)
    ok() { return { a: 1 }; }

    @Post("/text")
    text() { return "made"; }

    @Post("/nothing")
    nothing(): void {}

    @Http(200)
    @Post("/quiet")
    quiet(): void {}

    @Get("/told")
    @Http(202)
    told() { return "later"; }

    @Put("/dropped")
    dropped() { return { a: 1 }; }

    @Delete("/gone")
    @Http(204)
    gone(): void {}

    @Http(204)
    @Post("/kept")
    kept() { return { a: 1 }; }

    @Put("/any")
    @Http(StatusCode.NoContent)
    async any(): Promise<any> { return { a: 1 }; }

    @Patch("/null")
    @Http(204)
    empty() { return null; }

    @Get("/a")
    @Get("/b")
    either() { return { a: 1 }; }
}
`,
		after: `import {
    controller,
    DELETE,
    GET,
    PATCH,
    POST,
    PUT,
} from "@expressots/core/next";
import { StatusCode } from "@expressots/core";

@controller("/one")
export class One {
    @POST("/made", { status: StatusCode.Created })
    made() { return { a: 1 }; }

    @POST("/taken", { status: StatusCode.Accepted })
    taken() { return { a: 1 }; }

    @POST("/ok")
    ok() { return { a: 1 }; }

    @POST("/text", { status: StatusCode.Created })
    text() { return "made"; }

    @POST("/nothing", { status: StatusCode.Created })
    nothing(): void {}

    @POST("/quiet", { status: 200 })
    quiet(): void {}

    @GET("/told", { status: 202 })
    told() { return "later"; }

    @PUT("/dropped", { status: 204 })
    dropped() { return { a: 1 }; }

    @DELETE("/gone", { status: 204 })
    gone(): void {}

    @POST("/kept", { status: 204 })
    kept() { return { a: 1 }; }

    @PUT("/any", { status: StatusCode.NoContent })
    async any(): Promise<any> { return { a: 1 }; }

    @PATCH("/null", { status: 204 })
    empty() { return null; }

    @GET("/a")
    @GET("/b")
    either() { return { a: 1 }; }
}
`,
	},
	{
		name: "names the file gives v4's",
		list: "One",
		before: `import * as http from "@expressots/adapter-express";
import { Get as Read, Post } from "@expressots/adapter-express";

@http.controller("/one")
export class One {
    @Read("/")
    get(@http.query("q") q?: string) { return { q }; }

    @Post("/")
    public async create(): Promise<{ a: number }> { return { a: 1 }; }
}
`,
		after: `import { controller, GET, POST, StatusCode } from "@expressots/core/next";
import { z } from "zod";

@controller("/one")
export class One {
    @GET("/", { query: z.object({ q: z.string().optional() }) })
    get({ query: { q } }: { query: { q?: string } }) { return { q }; }

    @POST("/", { status: StatusCode.Created })
    public async create(): Promise<{ a: number }> { return { a: 1 }; }
}
`,
	},
	{
		name: "a controller that keeps data is made per request",
		list: "One",
		before: `import { controller, Get } from "@expressots/adapter-express";

@controller("/one")
export class One {
    private seen: Array<string> = [];

    @Get("/")
    get() { this.seen.push("a"); return { seen: this.seen }; }
}
`,
		after: `import { controller, GET } from "@expressots/core/next";

@controller("/one", { scope: "request" })
export class One {
    private seen: Array<string> = [];

    @GET("/")
    get() { this.seen.push("a"); return { seen: this.seen }; }
}
`,
	},
	{
		name: "interceptors, in v4's order",
		list: "One",
		before: `import { controller, Get } from "@expressots/adapter-express";
import { UseInterceptors } from "@expressots/core";
import { Early, Late, Plain } from "./around";

@UseInterceptors(Plain, Early)
@controller("/one")
export class One {
    @Get("/")
    @UseInterceptors(Late)
    get() { return { a: 1 }; }

    @UseInterceptors(Plain)
    @UseInterceptors(Late, Plain)
    @Get("/two")
    two() { return { a: 1 }; }
}
`,
		after: `import { controller, GET } from "@expressots/core/next";
import { Early, Late, Plain } from "./around";

@controller("/one", { interceptors: [Early, Plain] })
export class One {
    @GET("/", { interceptors: [Late] })
    get() { return { a: 1 }; }

    @GET("/two", { interceptors: [Plain, Plain, Late] })
    two() { return { a: 1 }; }
}
`,
		filesAfter: { "around.ts": `import { Logger } from "@expressots/core";
import {
    type Interceptor,
    type InterceptorContext,
    provideSingleton,
} from "@expressots/core/next";

export class Early implements Interceptor {
    intercept(context: InterceptorContext, next: () => Promise<unknown>): Promise<unknown> { return next(); }
}

@provideSingleton()
export class Late implements Interceptor {
    // After the others.

    private readonly logger = new Logger();

    async intercept(_context: InterceptorContext, next: () => Promise<string>) {
        this.logger.info("late");
        const value = await next();
        return value;
    }
}

export class Plain implements Interceptor {
    async intercept(_, next) { return await next(); }
}
` },
		files: { "around.ts": `import { CallHandler, ExecutionContext, IInterceptor, inject, Interceptor, Logger, provide } from "@expressots/core";

@Interceptor()
export class Early implements IInterceptor<unknown> {
    priority = 5;

    intercept(context: ExecutionContext, next: CallHandler): Promise<unknown> { return next.handle(); }
}

@provide(Late)
export class Late implements IInterceptor {
    // After the others.
    priority = 200;

    constructor(@inject(Logger) private readonly logger: Logger) {}

    async intercept(_context: ExecutionContext, next: CallHandler<string>) {
        this.logger.info("late");
        const value = await next.handle();
        return value;
    }
}

export class Plain implements IInterceptor {
    async intercept(_, next) { return await next.handle(); }
}
` },
	},
];

const AUTHENTICATOR = {
	"src/authenticator.ts": `import { type Authenticator, provideSingleton } from "@expressots/core/next";
@provideSingleton()
export class Tokens implements Authenticator { authenticate() { return undefined; } }
`,
};

// prettier-ignore
const GUARDED: Array<Case> = [
	{
		name: "guards, the caller, and what v4 leaves open",
		list: "One, Two",
		before: `import { controller, Get, Post, principal } from "@expressots/adapter-express";
import { combineGuards, Principal, RequireAuth, RequireAuthentication, RequireRole, RequireRoles, UseGuards } from "@expressots/core";
import { Caller, Free, Owner, User } from "./guards";

@controller("/one")
@RequireAuthentication()
export class One {
    @Get("/")
    get() { return { a: 1 }; }

    @Get("/me")
    me(@principal() user: Principal<User>) { return { id: user.details.id }; }

    @Get("/caller")
    @RequireRoles("admin", "owner")
    caller(@principal() caller: Caller) { return { id: caller.details.id }; }

    @Post("/both")
    @UseGuards(combineGuards(Owner, RequireRole("admin")), RequireAuth())
    both() { return { a: 1 }; }
}

@controller("/two")
export class Two {
    @Get("/open")
    open() { return { a: 1 }; }

    @Get("/free")
    @UseGuards(Free)
    free() { return { a: 1 }; }

    @Get("/owner")
    @UseGuards(Free, Owner)
    owner(@principal() user) { return { roles: user.isInRole("a") }; }

    @Get("/typed")
    @UseGuards(Free)
    typed(@principal() user: Principal<User>) { return { id: user.details.id }; }
}
`,
		after: `import {
    controller,
    GET,
    POST,
    type Principal,
    requireAuth,
    requireRoles,
    StatusCode,
} from "@expressots/core/next";
import { Caller, Free, Owner, User } from "./guards";

@controller("/one", { guards: [requireAuth()] })
export class One {
    @GET("/")
    get() { return { a: 1 }; }

    @GET("/me", { guards: [requireAuth<User>()] })
    me({ principal: user }: { principal: Principal<User> }) { return { id: user.details.id }; }

    @GET("/caller", {
        guards: [requireRoles<Caller["details"]>("admin", "owner")],
    })
    caller({ principal: caller }: { principal: Caller }) { return { id: caller.details.id }; }

    @POST("/both", {
        status: StatusCode.Created,
        guards: [requireAuth(), Owner, requireRoles("admin")],
    })
    both() { return { a: 1 }; }
}

@controller("/two")
export class Two {
    @GET("/open", { public: true })
    open() { return { a: 1 }; }

    @GET("/free", { guards: [Free], public: true })
    free() { return { a: 1 }; }

    @GET("/owner", { guards: [requireAuth(), Owner, Free] })
    owner({ principal: user }: { principal: Principal }) { return { roles: user.isInRole("a") }; }

    @GET("/typed", { guards: [requireAuth<User>(), Free] })
    typed({ principal: user }: { principal: Principal<User> }) { return { id: user.details.id }; }
}
`,
		filesAfter: { "guards.ts": `import {
    type Guard,
    type GuardContext,
    type Principal,
    provideSingleton,
} from "@expressots/core/next";

export interface User { id: string }
export interface Caller extends Principal<User> {}

/** Its own, or an admin. */
@provideSingleton()
export class Owner implements Guard {
    readonly name = "Owner";

    async check({ principal: who, params }: GuardContext): Promise<boolean> {
        if (!who) return false;
        // An admin may.
        if (await who.isInRole("admin")) return true;
        const { id } = who.details as User;
        return params.id === id ? true : false;
    }
}

export class Free implements Guard {
    readonly name: string = "free";
    check(context: GuardContext): boolean | Promise<boolean> { return Promise.resolve(this.result(context.params["id"] !== "x")); }
    private result(ok: boolean): boolean { return ok ? true : false; }
}
` },
		files: { "guards.ts": `import { Guard, GuardContext, GuardResult, IGuard, Principal, provide } from "@expressots/core";

export interface User { id: string }
export interface Caller extends Principal<User> {}

/** Its own, or an admin. */
@Guard({ priority: 5 })
@provide(Owner)
export class Owner implements IGuard {
    readonly priority = 7;
    cacheable = true;

    async canActivate({ principal: who, route }: GuardContext): Promise<boolean | GuardResult> {
        // An admin may.
        if (await who.isInRole("admin")) return GuardResult.allow();
        const { id } = who.details as User;
        return route.params.id === id ? GuardResult.allow() : GuardResult.deny();
    }
}

export class Free implements IGuard {
    readonly name: string = "free";
    canActivate(context: GuardContext): Promise<GuardResult> { return Promise.resolve(this.result(context.route.params["id"] !== "x")); }
    private result(ok: boolean): GuardResult { return ok ? GuardResult.allow() : GuardResult.deny(); }
}
` },
	},
];

describe("routes", () => checkCases(ROUTES));
describe("guards", () => checkCases(GUARDED, AUTHENTICATOR));

describe("a project without zod", () => {
	const at = (parameters: string, body: string) =>
		run(
			project({
				"src/app.ts": appWith("[CreateModule([One])]", {
					before: `import { One } from "./one";`,
				}),
				"src/one.ts": `import { ${parameters.startsWith("@body") ? "body, " : ""}controller, Get, param, query } from "@expressots/adapter-express";

@controller("/one")
export class One {
    @Get("/:id")
    get(${parameters}) { return ${body}; }
}
`,
			}),
		);

	it("gets no schema", () => {
		const { ok, changes } = at(
			`@param("id") id: string, @query("q") q: any`,
			"{ id, q }",
		);
		expect(ok).toBe(true);
		const { edits } = changes.find(({ file }) => file === "src/one.ts")!;
		expect(edits.map((edit) => edit.new).join("\n")).toBe(
			`import { controller, GET } from "@expressots/core/next";
    @GET("/:id")
    get({
        params: { id },
        query: { q },
    }: {
        params: Record<string, string>;
        query: Record<string, string | Array<string>>;
    }) { return { id, q }; }`,
		);
	});

	it("cannot convert a number", () => {
		const { findings } = at(`@param("id") id: number`, "{ id }");
		expect(rules(findings)).toEqual(["blocked param-type"]);
		expect(findings[0].fix).toContain("Install zod");
	});

	it("is told to install it for a body's schema", () => {
		const { findings } = at(`@body() dto: { a: string }`, "{ a: dto.a }");
		expect(rules(findings)).toEqual(["blocked unvalidated-body"]);
		expect(findings[0].fix).toContain(
			"A schema that fits: z.object({ a: z.string() }). Install zod 3.24 or later first.",
		);
	});
});

it("marks open routes public also while only v4 has an authenticator", () => {
	const { changes } = run(
		project({
			"src/app.ts": appWith("[HealthModule]", {
				before: `import { HealthModule } from "./health";
import { Users } from "./users.provider";`,
				configure:
					"setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, Users);",
			}),
			"src/users.provider.ts": `import { provide } from "@expressots/core";
@provide(Users)
export class Users { async getUser(): Promise<any> { return {}; } }
`,
			"src/health.ts": `import { controller, Get } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";

@controller("/health")
export class Health {
    @Get("/")
    get() { return { ok: true }; }
}

export const HealthModule = CreateModule([Health]);
`,
		}),
	);
	expect(JSON.stringify(changes)).toContain(
		'@GET(\\"/\\", { public: true })',
	);
});
