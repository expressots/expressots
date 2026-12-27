# Agent instructions

ExpressoTS **v5 preview**: import from `@expressots/core/next`. It has v4's names, but not v4's `AppExpress`, `CreateModule`, `@body()` or `@param()`, nor NestJS's `@Injectable`, `@Module`, `@UseGuards`, `canActivate`, `ExecutionContext`.

`cat src/app.ts src/env.ts src/auth/*.ts src/<feature>/*.ts test/*.ts` shows all that a change to a feature touches. The example below is a whole feature with its test: code and test fit in one step, and `npm test` checks the wiring and the types of both.

## A feature

```ts
// src/notices/notice.repository.ts
import { provideSingleton } from "@expressots/core/next";

export type Notice = { text: string; from: string };

@provideSingleton()
export class NoticeRepository {
    private readonly topics = new Map<string, Notice[]>();

    find(topic: string): Notice[] | undefined {
        return this.topics.get(topic);
    }

    add(topic: string, notice: Notice): Notice {
        this.topics.set(topic, [...(this.find(topic) ?? []), notice]);
        return notice;
    }
}

// src/notices/notice.controller.ts
import {
    AppError,
    GET,
    POST,
    StatusCode,
    controller,
    inject,
    type Principal,
} from "@expressots/core/next";
import { z } from "zod";
import { Roles } from "../auth/roles";
import type { Account } from "../auth/token.authenticator";
import { NoticeRepository, type Notice } from "./notice.repository";

const Params = z.object({ topic: z.string().max(20) });
type Params = z.infer<typeof Params>;
const Body = z.strictObject({ text: z.string().min(1) });
type Body = z.infer<typeof Body>;

@controller("/notices")
export class NoticeController {
    private readonly notices = inject(NoticeRepository);

    @GET("/:topic", { params: Params, public: true })
    list({ params }: { params: Params }): Notice[] {
        const found = this.notices.find(params.topic);
        if (!found) throw new AppError("No such topic", StatusCode.NotFound);
        return found;
    }

    @POST("/:topic", {
        params: Params,
        body: Body,
        status: StatusCode.Created,
        guards: [Roles.require<Account>("admin")],
    })
    add(input: {
        params: Params;
        body: Body;
        principal: Principal<Account>;
    }): Notice {
        const { params, body, principal } = input;
        const from = principal.details.name;
        return this.notices.add(params.topic, { text: body.text, from });
    }
}

// src/notices/notice.module.ts
import { createModule } from "@expressots/core/next";
import { NoticeController } from "./notice.controller";

export const NoticeModule = createModule([NoticeController]);

// src/app.ts: one import, one more module; keep the options
// import { NoticeModule } from "./notices/notice.module";
// export const app = createApp([AppModule, UserModule, AuditModule, NoticeModule], {

// test/notices.spec.ts
import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";
import { env } from "../src/env";

let test: TestAppResult;
beforeAll(async () => {
    test = await createTestApp(app);
});
afterAll(() => test.cleanup());

it("lets an admin add a notice, and everyone read it", async () => {
    const add = (token: string, body: object) =>
        test.request.post("/api/notices/news").auth(token).send(body);
    const notice = { text: "Hello" };
    await add(env.MEMBER_TOKEN, notice).expectStatus(403).execute();
    await add(env.ADMIN_TOKEN, { text: "" }).expectStatus(400).execute();
    await add(env.ADMIN_TOKEN, notice).expectStatus(201).execute();
    const { body } = await test.request.get("/api/notices/news").execute();
    expect(body).toEqual([{ text: "Hello", from: "Ada" }]);
});
```

## Rules

- **Every route needs a caller**, except with `public: true`. `principal` is typed only where the route names a guard: `requireAuth<Account>()` for any caller.
- Route options: `{ params, query, body, headers, status, guards, interceptors, middleware, maxBodySize, public }`. The handler gets one object: `{ body, params, query, headers, cookies, principal, request, env }`. It returns a value (JSON), a string (plain text) or a `Response`; nothing is a 204.
- A body with at least one of its fields and no other: `z.strictObject({ … }).partial().refine((b) => Object.keys(b).length > 0, "Give a field")`.
- Use cases, repositories and providers are `@provideSingleton()`, or `@provide()` for one per request; no module lists them. A module lists controllers, event handlers and values: `{ provide: NAME, useValue }` with `NAME = token<string>("NAME")`.
- A controller keeps no state: a mutable field stops the start (EXP1010).
- A guard of your own: `const x: Guard<Account> = { name: "x", check: ({ request, params, query, env, principal }) => … }`. Only `true` lets the request through; else 401 without a caller, 403 with one. `public: true` drops the application's guards, not the route's own. Compare a secret in constant time.
- Environment variables: in the schema of `src/env.ts`, in `.env` and `.env.example`; one with no default also at the top of `jest.config.ts` (`process.env.X ??= "test-value"`). Read them with `inject(ENV)`, never `process.env`. A secret gets no default.
- Larger features split into `x.dto.ts`, `x.entity.ts` and `verb-x.usecase.ts`.

`docs/agents.md` has the rest: guards and authenticators, uploads, cookies, CORS and security headers, access log, rate limit, `bootstrap()` and `shutdown()`, mocks and variables in tests, events, OpenAPI, Workers, type files, generators, error codes.

## Commands

- `npm test`: the wiring check, then the tests. `npm run build` compiles; `npm run dev` serves.
- `npm run inspect` lists routes, guards and providers.
- Every error prints its `Fix:`. `TS1241` on a route: the handler's type does not fit the route's options; the two types follow it.
