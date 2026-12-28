# Agent instructions

**ExpressoTS 5**: import from `@expressots/core`. It has v4's names, but not v4's `AppExpress`, `CreateModule` or `@body()`, nor NestJS's `@Injectable`, `@Module`, `@UseGuards`.

Read once: `tail -n +1 src/*.ts src/*/*.ts test/*.ts jest.config.ts .env.example` is all a small change needs; in a grown project, name the features you change in place of `src/*/*.ts`. Then write code and test and run `npm test`, all in one step. A whole feature:

## A feature

```ts
// src/notices/notice.repository.ts
import { provideSingleton } from "@expressots/core";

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
    type Input,
} from "@expressots/core";
import { z } from "zod";
import { Roles } from "../auth/roles";
import type { Account } from "../auth/token.authenticator";
import { NoticeRepository, type Notice } from "./notice.repository";

const List = {
    params: z.object({ topic: z.string().max(20) }),
    public: true,
};
const Add = {
    params: List.params,
    body: z.strictObject({ text: z.string().min(1).max(500) }),
    status: StatusCode.Created,
    guards: [Roles.require<Account>("admin")],
};

@controller("/notices")
export class NoticeController {
    private readonly notices = inject(NoticeRepository);

    @GET("/:topic", List)
    list({ params }: Input<typeof List>): Notice[] {
        const found = this.notices.find(params.topic);
        if (!found) throw new AppError("No such topic", StatusCode.NotFound);
        return found;
    }

    @POST("/:topic", Add)
    add({ params, body, principal }: Input<typeof Add>): Notice {
        const from = principal.details.name;
        return this.notices.add(params.topic, { ...body, from });
    }
}

// src/notices/notice.module.ts
import { createModule } from "@expressots/core";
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
    // .auth(token) sends a Bearer token, .set(name, value) any header.
    // jest.config.ts makes the tokens for tests; the server's are in .env.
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

- **Every route needs a caller**, but for `public: true`. `principal` is typed only where the route names a guard: `requireAuth<Account>()` for any caller. The service checks that a record belongs to `principal`, and answers 404 if not.
- Route options: `{ params, query, body, headers, status, guards, interceptors, middleware, maxBodySize, public }`; in a const, `Input<typeof X>` types the handler. It gets one object, `{ body, params, query, headers, cookies, principal, request, env }`, and returns a value (JSON), a string (plain text) or a `Response`; nothing is a 204.
- Your own guard, for a route's `guards` (`type Guard` is core's), runs before the schemas:
  `export const own: Guard<Account> = { name: "own", check: ({ request, principal }) => request.headers.get("x-name") === principal?.details.name };`
  Only `true` passes; else a 401 without a caller, a 403 with one, or the `AppError` that `check` throws.
- `params` and `query` are text: `z.coerce.number()`, `z.stringbool()`. A schema answers 400; for a 422, throw `new AppError(message, StatusCode.UnprocessableEntity)`.
- Use cases, repositories and providers are `@provideSingleton()`, or `@provide()` for one per request; no module lists them. A module lists controllers, event handlers and values: `{ provide: NAME, useValue }` with `NAME = token<string>("NAME")`.
- Events: `inject(EventEmitter).emit(new Event(...))`; a class marked `@onEvent(Event)` has `handle(event)`.
- Environment variables: in `src/env.ts`, `.env` and `.env.example`; one with no default also at the top of `jest.config.ts` (`process.env.X ??= "test"`). Read them with `inject(ENV)`, never `process.env`. A secret gets no default. Another value in a test: `mockProviders: [{ provide: ENV, useValue: { ...env, X: "y" } }]` in `createTestApp`.

`docs/agents.md` has the rest: authenticators, bodies, uploads, cookies, CORS, security headers, access log, rate limit, start and stop, mocks, OpenAPI, Workers, type files, generators, error codes.

## Commands

- `npm test`: the wiring check, types and tests of all of `src/app.ts`; `test/built/` builds, runs `src/main.ts` as production does and calls it. A trial by hand proves nothing more. Not covered: `npm run dev` and your `.env`.
- Every error prints its `Fix:`. `TS1241` on a route: handler and options do not fit; `"unknown option"` names a misspelt one.
