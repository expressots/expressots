# Testing Public API

> **Complete user-facing documentation for ExpressoTS testing utilities**

## Quick Start

Create a test application with minimal setup:

```typescript
import { createTestApp, type TestAppResult } from "@expressots/core/testing";

describe("UserController", () => {
  let app: TestAppResult;
  beforeAll(async () => {
    app = await createTestApp(App, { autoCleanup: false, shutdown: true });
  });
  afterAll(() => app.cleanup());

  test("GET /users returns user list", async () => {
    const response = await app.request
      .get("/users")
      .expectStatus(200)
      .execute();

    expect(response.body).toHaveLength(10);
  });
});
```

## Core Concepts

### Test Application

A test application provides:

- **Full App Instance**: Complete ExpressoTS application
- **DI Container**: Access to all services
- **Fluent Request Builder**: Chainable HTTP request builder
- **Automatic Cleanup**: Clean up after tests

### Fluent Request Builder

Chainable API for making HTTP requests:

```typescript
await request
  .get("/users")
  .set("Authorization", "Bearer token")
  .expectStatus(200)
  .expectBody<User[]>((users) => users.length > 0)
  .execute();
```

## Creating Test Applications

### Basic Test App

```typescript
const { app, container, request, cleanup } = await createTestApp(App);
```

### With Mock Providers

```typescript
const { app, container, request } = await createTestApp(App, {
  mockProviders: [
    {
      provide: UserService,
      useValue: {
        findAll: jest.fn().mockResolvedValue([mockUser]),
      },
    },
  ],
});
```

A mock is in place before the application starts: the real provider is not
made, and its `bootstrap()` does not run. This is how to keep a database out of
a test.

### With Environment Variables

```typescript
const { app, container, request } = await createTestApp(App, {
  env: {
    DATABASE_URL: "memory://test",
    API_KEY: "test-key",
  },
});
```

### With Options

```typescript
const { app, container, request } = await createTestApp(App, {
  port: 0, // Auto-assign port
  autoCleanup: false, // call cleanup() yourself; needed inside beforeAll
  shutdown: true, // cleanup() also runs shutdown() and serverShutdown()
});
```

Without `shutdown`, `cleanup()` closes the server and nothing else. 5.0 does all
of it by default. An application without `stop()` is refused with EXP4015:
update `@expressots/adapter-express` to the version of `@expressots/core`.

`skipModules` and `enableLogging` are deprecated: they have no effect, and
setting one logs a warning (EXP4015).

- Instead of `skipModules`, replace what the module's providers open with
  `mockProviders`.
- Instead of `enableLogging`, let the application log its requests:
  `this.Middleware.logger({ disableInTest: false })` in `configureServices()`.
  Without that option it is silent in tests. In v5, put `requestLog()` from
  `@expressots/micro/middleware` in the `middleware` of `createApp()`.

Requests to `baseUrl` always come from the same client address within an
application, so a rate limit counts them together. Which loopback address it is
depends on the machine, so do not expect a certain one. This holds for
`request`, `snapshotRequest()`, `loadTest()` and your own client. To test with
two clients, write `127.0.0.1` and `[::1]` in the URL. The name in the URL and
in the `Host` header is `localhost`.

### A v5 Application

`createTestApp()` also takes the `app` that `createApp()` from
`@expressots/core/next` returns. Requests are answered in process, with no port:

```typescript
import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import { app } from "../src/app";

let test: TestAppResult;
beforeAll(async () => {
  test = await createTestApp(app);
});
afterAll(() => test.cleanup());
```

Each call makes a fresh application and starts it; `cleanup()` stops it. Its
requests come from 127.0.0.1, so `rateLimit()` counts them together. The
JSDoc of `createTestApp` lists what a v5 application answers differently.

## Fluent Requests

### GET Request

```typescript
await request.get("/users").expectStatus(200).execute();
```

### POST Request

```typescript
await request
  .post("/users")
  .send({ name: "John", email: "john@example.com" })
  .expectStatus(201)
  .expectBody<User>({ name: "John" })
  .execute();
```

### PUT Request

```typescript
await request
  .put("/users/123")
  .send({ name: "Jane" })
  .expectStatus(200)
  .execute();
```

### DELETE Request

```typescript
await request.delete("/users/123").expectStatus(204).execute();
```

### Request Headers

```typescript
await request
  .get("/users")
  .set("Authorization", "Bearer token")
  .set("X-API-Key", "key")
  .execute();
```

### Query Parameters

```typescript
await request.get("/users").query({ page: 1, limit: 10 }).execute();
```

### Authorization

```typescript
await request.get("/users").auth("token", "Bearer").execute();
```

## Assertions

### Status Assertions

```typescript
await request.get("/users").expectStatus(200).execute();
```

### Body Assertions

```typescript
// The body has at least these properties
await request.get("/users/123").expectBody<User>({ name: "John" }).execute();

// Predicate: it must return true
await request
  .get("/users")
  .expectBody<User[]>((users) => users.length > 0)
  .execute();
```

### Header Assertions

```typescript
await request
  .get("/users")
  .expectHeaders({
    "Content-Type": /^application\/json/, // a string must be the whole value
    "X-Request-ID": /^[a-f0-9-]+$/,
  })
  .execute();
```

### Performance Assertions

```typescript
await request
  .get("/users")
  .expectTime({ lessThan: 100 }) // Response time < 100ms
  .execute();

await request
  .get("/users")
  .expectTime({ between: [50, 100] }) // Response time between 50-100ms
  .execute();
```

### Custom Assertions

```typescript
await request
  .get("/users")
  .expect((response) => {
    expect(response.headers["x-pagination"]).toBeDefined();
    expect(JSON.parse(response.headers["x-pagination"])).toHaveProperty(
      "total",
    );
  })
  .execute();
```

## Mock Providers

### Basic Mock

```typescript
const { app, container, request } = await createTestApp(App, {
  mockProviders: [
    {
      provide: UserService,
      useValue: {
        findAll: jest.fn().mockResolvedValue([mockUser]),
        findById: jest.fn().mockResolvedValue(mockUser),
      },
    },
  ],
});
```

### Factory Mock

```typescript
const { app, container, request } = await createTestApp(App, {
  mockProviders: [
    {
      provide: UserService,
      useFactory: () => ({
        findAll: jest.fn().mockResolvedValue([mockUser]),
      }),
    },
  ],
});
```

### Class Mock

```typescript
class MockUserService {
  findAll() {
    return Promise.resolve([mockUser]);
  }
}

const { app, container, request } = await createTestApp(App, {
  mockProviders: [
    {
      provide: UserService,
      useClass: MockUserService,
    },
  ],
});
```

### Using mockProvider Helper

```typescript
import { mockProvider } from "@expressots/core";

// `mocks` has the dependencies of UserService, by the name of their class.
const { service, mocks } = mockProvider(UserService, {
  mocks: {
    UserRepository: { findById: jest.fn().mockResolvedValue(mockUser) },
  },
});

await service.getUser("123");
expect(mocks.UserRepository.findById).toHaveBeenCalledWith("123");
```

## Snapshot Testing

### Basic Snapshot

```typescript
import { snapshotRequest } from "@expressots/core";

await snapshotRequest(testApp).get("/users").expectSnapshot();
```

### Snapshot with Options

```typescript
await snapshotRequest(testApp)
  .get("/users")
  .expectSnapshot({
    ignore: ["createdAt", "updatedAt"],
    name: "user-list",
  });
```

### Update Snapshot

```typescript
await snapshotRequest(testApp).get("/users").updateSnapshot();
```

## Load Testing

### Basic Load Test

```typescript
import { loadTest } from "@expressots/core";

const results = await loadTest(testApp, {
  endpoint: "/users",
  method: "GET",
  concurrent: 100,
  duration: "10s",
});

console.log(`Throughput: ${results.throughput} req/s`);
console.log(`Average: ${results.averageResponseTime}ms`);
console.log(`P95: ${results.p95ResponseTime}ms`);
```

### Load Test with Assertions

```typescript
const results = await loadTest(testApp, {
  endpoint: "/users",
  concurrent: 1000,
  duration: "30s",
  assertions: {
    maxErrorRate: 0.01, // Max 1% errors
    minThroughput: 100, // Min 100 req/s
    maxP95: 200, // Max P95 < 200ms
  },
});

expect(results.assertionsPassed).toBe(true);
```

### Load Test with Progress

```typescript
const results = await loadTest(testApp, {
  endpoint: "/users",
  concurrent: 100,
  duration: "10s",
  onProgress: (progress) => {
    console.log(`RPS: ${progress.rps}, Completed: ${progress.completed}`);
  },
});
```

## Database Testing

### Create Test Database

```typescript
import { createTestDatabase } from "@expressots/core";

const db = await createTestDatabase({
  type: "in-memory",
  fixtures: [
    {
      table: "users",
      data: [mockUser1, mockUser2],
    },
  ],
});
```

### Database Operations

```typescript
// Insert
await db.insert("users", { name: "John", email: "john@example.com" });

// Find
const users = await db.find<User>("users", { name: "John" });

// Update
await db.update("users", { id: 1 }, { name: "Jane" });

// Delete
await db.delete("users", { id: 1 });

// Reset
await db.reset(); // Reset to initial fixtures
```

## Mock Context

### Create Mock Context

```typescript
import { mockContext } from "@expressots/core";

const context = mockContext({
  user: { id: 123, role: "admin" },
  headers: { "x-api-key": "test-key" },
  params: { id: "456" },
  query: { page: "1" },
});
```

### Use Mock Context

```typescript
const context = mockContext({ user: { id: 123 } });

// Use in tests
const controller = container.get(UserController);
const result = await controller.getUser(context.request);
```

## API Reference

### `createTestApp(appClass, options?)`

Creates a test application.

**Parameters:**

- `appClass`: Application class
- `options`: Test app options

**Returns:** `TestAppResult` - Test app result

### `createFluentRequest(baseUrl)`

Creates fluent request builder.

**Parameters:**

- `baseUrl`: The `baseUrl` of a test application

**Returns:** `FluentRequestBuilder` - Request builder

### `mockProvider(serviceClass, options?)`

Creates mock provider.

**Parameters:**

- `serviceClass`: Service class to mock
- `options`: Mock options

**Returns:** `MockProviderResult` - Mock provider result

### `snapshotRequest(testApp)`

Creates snapshot request builder.

**Parameters:**

- `testApp`: What `createTestApp()` returned

**Returns:** `SnapshotRequestBuilder` - Snapshot builder

### `loadTest(testApp, options)`

Runs load test.

**Parameters:**

- `testApp`: What `createTestApp()` returned
- `options`: Load test options

**Returns:** `LoadTestResults` - Load test results

### `createTestDatabase(options)`

Creates test database.

**Parameters:**

- `options`: Database options

**Returns:** `ITestDatabase` - Test database

### `mockContext(options)`

Creates mock context.

**Parameters:**

- `options`: Context options

**Returns:** `MockContext` - Mock context

## Troubleshooting

### Test App Not Starting

1. **Check port**: Ensure port is available
2. **Check dependencies**: Ensure all dependencies are available
3. **Check the error**: `createTestApp()` rejects with the error of the start

### Mock Providers Not Working

1. **Check registration**: Ensure providers are registered correctly
2. **Check scope**: Ensure providers are in correct scope
3. **Check overrides**: Verify overrides are applied

### Fluent Requests Failing

1. **Check status**: Verify expected status matches actual
2. **Check body**: Verify body structure matches expected
3. **Check headers**: Verify headers are set correctly

## Best Practices

1. **Clean Up**: Always call cleanup after tests
2. **Isolate Tests**: Use separate test apps for each test suite
3. **Mock External Services**: Mock external API calls
4. **Use Fixtures**: Use database fixtures for consistent data
5. **Test Edge Cases**: Test error cases and edge cases
6. **Performance Tests**: Use load tests for performance validation
7. **Snapshot Tests**: Use snapshots for regression testing

---

**See Also:**

- [Architecture Guide](./architecture.md) - Internal implementation
- [Examples](./examples/) - Code examples
- [Application Bootstrap](../application/.docs/bootstrap-public-api.md) - Application setup
