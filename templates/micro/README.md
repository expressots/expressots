# ExpressoTS Micro

A lightweight, minimal ExpressoTS v4 microservice template. Ships with the `micro()` fluent API plus working examples for circuit breakers, service discovery, service clients, and serverless deployments.

Choose this template when you want:

- **Sub-100 ms cold starts** — no DI container.
- **Single-file Express apps** that scale through composition rather than module wiring.
- **Serverless deployments** to AWS Lambda, Vercel, Cloudflare Workers.

Need DI, scopes, lifecycle hooks, or large-scale modular layout? Start a v5 project, or use the **`application`** template to stay on v4:

```bash
expressots new my-app                                          # v5
expressots new my-app -p npm --compat --template application   # v4
```

## Quick start

It needs Node.js 22.15 or newer.

```bash
npm install
cp .env.example .env # optional: PORT and NODE_ENV
npm run dev          # tsx --watch on src/api.ts
npm run build        # tsc to dist/
npm run prod         # node dist/src/api.js with NODE_ENV=production
```

The default app responds on <http://localhost:3000/>.

`src/api.ts` loads `.env` when it is started, and not when a test imports it. Tests need no `.env`.

## Project structure

```
src/
└── api.ts                          # Single-file app — fluent micro() API

examples/                           # Reference recipes — run with npm run example:*
├── circuit-breaker.example.ts      # CircuitBreaker integration
├── service-discovery.example.ts    # Static + dynamic discovery
├── service-client.example.ts       # HTTP client with retries + breaker
├── serverless-lambda.example.ts    # AWS Lambda deployment
└── full-di-api.example.ts          # createMicroAPI(), deprecated: for apps that use it

test/
└── api.spec.ts                     # Jest, against the app from src/api.ts
```

## Defining routes

```ts
import { micro } from "@expressots/adapter-express";

const app = micro();

// Return value is auto-serialised as JSON.
app.get("/users", () => ({ users: [] }));

// Pull the request via the second arg.
app.post("/users", (req) => req.body);

// Route parameters.
app.get("/users/:id", (req) => ({ id: req.params.id }));

// Use res directly when you need full control.
app.post("/custom", (_, res) => res.status(201).json({ created: true }));

app.listen(3000);
```

## Middleware

```ts
// Global
app.use((req, _res, next) => {
    console.log(`${req.method} ${req.path}`);
    next();
});

// Path scoped
app.use("/api", authMiddleware);

// Per-route, before the handler
app.get("/admin", requireAdmin, () => ({ ok: true }));
```

## Validating a body

Put `validateBody(schema)` in front of the handler. The schema is a zod schema, a yup schema or a class-validator class. The handler only runs for a body that satisfies it; any other body is answered with 400 and the list of fields that failed.

```ts
import { micro, validateBody } from "@expressots/adapter-express";
import { z } from "zod";

const CreateUser = z.object({
    name: z.string().min(1),
    email: z.email(),
});

app.post("/users", validateBody(CreateUser), (req) => {
    const user = req.body as z.infer<typeof CreateUser>;
    return { created: user.name };
});
```

## Error handling

`src/api.ts` calls `app.setErrorHandler({ problemJson: true })`. Every failure is then answered in one shape, an [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem document sent as `application/problem+json`:

```json
{
    "type": "https://doc.expresso-ts.com/docs/errors/not-found",
    "title": "Not Found",
    "status": 404,
    "detail": "User with id 42 not found",
    "instance": "/users/42"
}
```

Throw an `AppError` for a failure you expect. Its message is sent as `detail`:

```ts
import { AppError } from "@expressots/core";

app.get("/users/:id", (req) => {
    const user = users.get(req.params.id);
    if (!user) throw AppError.notFound("User", req.params.id);
    return user;
});
```

Any other error is answered with 500 and logged. Its message is sent outside production only.

To answer errors your own way, pass a function instead:

```ts
app.setErrorHandler((err, _req, res, _next) => {
    res.status(500).json({ error: "Something went wrong" });
});
```

## `micro()` options

```ts
const app = micro({
    autoParseJson: true, // default true
    globalPrefix: "/api", // optional
    showBanner: true, // default true
});
```

## Advanced features

### Circuit breaker

```ts
import { CircuitBreaker } from "@expressots/adapter-express";

const breaker = new CircuitBreaker({
    failureThreshold: 5,
    successThreshold: 2,
    timeout: 60_000,
});

app.get("/external", async () =>
    breaker.execute(async () =>
        (await fetch("https://api.example.com/data")).json(),
    ),
);
```

### Service discovery

```ts
import { ServiceDiscovery } from "@expressots/adapter-express";

const discovery = new ServiceDiscovery({ type: "static" });
discovery.registerService({
    id: "user-service-1",
    name: "user-service",
    host: "localhost",
    port: 3001,
    health: "healthy",
    lastCheck: new Date(),
});

const instance = discovery.getService("user-service"); // round-robin LB
```

### Service client

```ts
import { ServiceClient } from "@expressots/adapter-express";

const client = new ServiceClient({
    name: "user-service",
    baseUrl: "http://localhost:3001",
    timeout: 5_000,
    retries: 3,
    circuitBreaker: { failureThreshold: 5, timeout: 60_000 },
});

app.get("/users", () => client.get("/api/users"));
```

### Serverless

```ts
import { awsLambdaAdapter } from "@expressots/adapter-express";

// In your Lambda handler file:
export const handler = awsLambdaAdapter(app, {
    binaryContentTypes: ["application/pdf", "image/*"],
});
```

See [`examples/serverless-lambda.example.ts`](./examples/serverless-lambda.example.ts) for the full setup including `serverless.yml`. Read [Micro API + serverless](https://doc.expresso-ts.com/docs/guides/micro-api) for body / base64 / binary handling.

## Running the examples

Every example under `examples/` is a self-contained script:

```bash
npm run example:circuit-breaker
npm run example:service-discovery
npm run example:service-client
npm run example:full-di-api
```

## When to graduate to the application template

You need to move when:

- You want **dependency injection** with `@provide` / `@inject`.
- You want **lifecycle hooks** (`IBootstrap`, `IShutdown`, `postConstruct`, `preDestroy`).
- You want **interceptors / guards / event handlers** auto-discovered from the container.
- You're carrying more than a handful of routes and middleware in `src/api.ts`.

Run the first for a new v5 project, the second to stay on v4:

```bash
expressots new my-app                                          # v5
expressots new my-app -p npm --compat --template application   # v4
```

`createMicroAPI()`, a container in a single file, is deprecated and goes in v6: take `micro()` for one file, and one of these two for dependency injection.

See the [Application template README](https://github.com/expressots/templates/tree/main/application) for the full layout and the [`application` template starter](https://doc.expresso-ts.com/docs/core/first-steps).

## Testing

```ts
import { request } from "@expressots/core/testing";
import type { AddressInfo } from "net";
import { app } from "../src/api";

describe("Micro API", () => {
    let api: ReturnType<typeof request>;

    beforeAll(async () => {
        await app.listen(0);
        const { port } = app.getHttpServer()!.address() as AddressInfo;
        api = request(`http://localhost:${port}`);
    });

    afterAll(async () => {
        await new Promise<void>((resolve) =>
            app.getHttpServer()!.close(() => resolve()),
        );
    });

    it("answers a body that breaks the schema with 400", async () => {
        const response = await api
            .post("/echo")
            .send({ message: "" })
            .expectStatus(400)
            .execute();

        expect(response.body.errors[0].field).toBe("message");
    });
});
```

The test imports the app that `src/api.ts` exports, so it exercises the routes the service really has.

## Learn more

- [ExpressoTS docs](https://doc.expresso-ts.com/)
- [Micro API guide](https://doc.expresso-ts.com/docs/guides/micro-api)
- [Microservices architecture](https://doc.expresso-ts.com/docs/guides/micro-api)
- [CLI reference](https://doc.expresso-ts.com/docs/cli/overview)
- [GitHub](https://github.com/expressots) · [Discord](https://discord.gg/PyPJfGK)

## License

[MIT](LICENSE.md)
