/**
 * A DI container in a single file, with `createMicroAPI()`
 *
 * `createMicroAPI()` is deprecated and goes in v6: take `micro()` for one file,
 * and a v5 project or the `application` template for dependency injection.
 *
 *     expressots new my-app                                          # v5
 *     expressots new my-app -p npm --compat --template application   # v4
 *
 * This example stays for the applications that use it. It wires up:
 *  - a DI container
 *  - a structured Logger
 *  - JSON parsing + a custom logging middleware
 *  - a typed singleton service
 *  - a 404 + error handler
 *
 * Run with: npm run example:full-di-api
 */

import { createMicroAPI } from "@expressots/adapter-express";
import { injectable, Logger } from "@expressots/core";

const microAPI = createMicroAPI();

microAPI.setGlobalRoutePrefix("/api/v1");

const container = microAPI.Container;
const logger = new Logger().withContext("FullDiApi");

@injectable()
class UserRepository {
    private users = [
        { id: "1", name: "Alice", email: "alice@example.com" },
        { id: "2", name: "Bob", email: "bob@example.com" },
    ];

    findAll() {
        return this.users;
    }

    findById(id: string) {
        return this.users.find((u) => u.id === id);
    }

    create(user: { name: string; email: string }) {
        const newUser = { id: String(Date.now()), ...user };
        this.users.push(newUser);
        return newUser;
    }
}

container.addSingleton(UserRepository);

const app = microAPI.build();

app.Middleware.parse();

app.Middleware.add((req, _res, next) => {
    logger.info(`${req.method} ${req.url}`);
    next();
});

app.Route.get("/", (_req, res) => {
    res.json({
        message: "Welcome to ExpressoTS Micro API with DI",
        version: "1.0.0",
    });
});

app.Route.get("/users", (_req, res) => {
    const repo = container.get(UserRepository);
    res.json(repo.findAll());
});

app.Route.get("/users/:id", (req, res) => {
    const repo = container.get(UserRepository);
    const user = repo.findById(String(req.params.id));

    if (!user) {
        res.status(404).json({ error: "User not found" });
        return;
    }

    res.json(user);
});

app.Route.post("/users", (req, res) => {
    const repo = container.get(UserRepository);
    const user = repo.create(req.body);
    res.status(201).json(user);
});

app.Route.get("/health", (_req, res) => {
    res.json({
        status: "healthy",
        timestamp: new Date().toISOString(),
    });
});

// A problem document for every error a route throws. An AppError keeps its
// status and message. Any other error is logged, and in production the client
// gets a 500 with a fixed sentence.
app.Middleware.setErrorHandler({ problemJson: true });

app.listen(3000, {
    appName: "Full DI API Example",
    appVersion: "1.0.0",
});

/**
 * Choosing the right API:
 *
 * | API                  | When to use                                          |
 * |----------------------|------------------------------------------------------|
 * | micro()              | Single-file APIs, serverless, sub-100ms cold start   |
 * | createMicroAPI()     | Deprecated: only applications that already use it    |
 * | v5 project, or the   | DI, modules, lifecycle hooks, interceptors, guards,  |
 * | `application` tpl    | events, large codebases                              |
 *
 * Going further:
 *  - https://doc.expresso-ts.com/docs/guides/micro-api
 *  - https://doc.expresso-ts.com/docs/core/first-steps
 */
