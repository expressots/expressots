# Interceptor Public API

> **Complete user-facing documentation for ExpressoTS interceptor system**

## Quick Start

Create interceptors for cross-cutting concerns:

```typescript
import {
  IInterceptor,
  ExecutionContext,
  CallHandler,
  Interceptor,
  provide,
} from "@expressots/core";

@Interceptor({ priority: 1 })
@provide(RequestLogInterceptor)
export class RequestLogInterceptor implements IInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler) {
    const { method, path } = context.getRequest();
    const response = context.getResponse();
    const start = Date.now();

    // "finish" comes when the answer is sent, on every route
    response.once("finish", () => {
      console.log(
        `${method} ${path} ${response.statusCode} ${Date.now() - start}ms`,
      );
    });

    return next.handle();
  }
}

// Apply to controller
@UseInterceptors(RequestLogInterceptor)
@controller("/users")
export class UserController {
  @Get("/")
  getUsers() {
    return this.userService.findAll();
  }
}
```

## Core Concepts

### Interceptor Pattern

Interceptors implement AOP (Aspect-Oriented Programming) for work around routes:

- **Logging**: Log requests and the status of their answers
- **Timing**: Measure how long an answer takes
- **Headers**: Set response headers
- **Refusing**: End a request by throwing an error

### What an Interceptor Can Do

The route sends its own answer and handles its own errors.

| You want to                               | Do this                                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Change what the client receives           | Shape it in the handler. What `intercept()` returns is not sent, and `next.handle()` gives `undefined` |
| Set a response header                     | Set it before `next.handle()`                                                                          |
| Measure time, read the status             | Listen to the response's `finish` event                                                                |
| Handle an error of the handler or a guard | Use an exception filter. `next.handle()` does not reject with it                                       |
| Refuse a request                          | Throw an `AppError` before `next.handle()`                                                             |
| Cache answers                             | Cache the data in a service the handler calls                                                          |

- Every path through `intercept()` calls `next.handle()`, throws, or sends an answer. Otherwise the request
  gets no answer.
- Interceptors run before the route's guards, so they do not know yet whether the caller is allowed. Leave
  answers that need a permission to the handler.
- On a route with a guard, its own or its controller's, `next.handle()` is done before the guard has decided
  and before the handler has run. On other routes it is done when the answer is out.

### Execution Pipeline

Interceptors execute in a pipeline where each wraps the next:

```
Request → Interceptor1 → Interceptor2 → Guards → Handler → Response
```

Lower priority interceptors wrap higher priority ones (run first, outermost).

## Creating Interceptors

### Basic Interceptor

```typescript
@Interceptor({ priority: 100 })
@provide(MyInterceptor)
export class MyInterceptor implements IInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler) {
    context.getResponse().setHeader("X-Api-Version", "2");

    return next.handle();
  }
}
```

### Priority System

Control execution order with priorities (lower = earlier, wraps later):

```typescript
@Interceptor({ priority: 1 })
export class FirstInterceptor {} // Runs first (outermost)

@Interceptor({ priority: 2 })
export class SecondInterceptor {} // Runs second

@Interceptor({ priority: 100 })
export class LastInterceptor {} // Runs last (default, innermost)
```

The number in `@Interceptor()` counts for a class the container has when `setupInterceptorsForExpress()` runs, with
`@provide()` or in `customInterceptors`. A field always counts: `readonly priority = 1;`. Where a number is not read
and the order differs, the start says so (EXP4017).

### Replacing an Interceptor

`container.rebind(LoggingInterceptor).to(MyLogging)` counts up to the first request that runs the class, also after
`setupInterceptorsForExpress()` and in `postServerInitialization()`. It keeps the number in `@Interceptor()`. A binding with a
condition, such as `whenTargetNamed()`, counts only where the condition does.

The same holds for `PerformanceInterceptorService`: `PerformanceInterceptor` records in the one you bind. A
subclass of it that the setup creates keeps the service it was created with, so bind yours before the setup for that.

## Execution Context

Access request, response, and container information:

```typescript
async intercept(context: ExecutionContext, next: CallHandler) {
  // Get request
  const request = context.getRequest();
  const method = request.method;
  const path = request.path;

  // Get response
  const response = context.getResponse();

  // Get container
  const container = context.getContainer();

  // Get scoped service
  const userService = context.getScoped(UserService);

  // Get controller and handler info
  const controllerClass = context.getClass();
  const handlerName = context.getHandler();

  // Get route info
  const route = context.getRoute();
  // { path, method, params, query }

  // Share data with the interceptors that run after this one
  context.setData("startTime", Date.now());
  const startTime = context.getData<number>("startTime");

  return next.handle();
}
```

## Conditional Interceptors

Run interceptors conditionally:

```typescript
import { whenInterceptor } from "@expressots/core";

// Conditional interceptor
const conditionalLogging = whenInterceptor(
  (context) => context.getRequest().path.startsWith("/api"),
  LoggingInterceptor,
);

@UseInterceptors(conditionalLogging)
@controller("/api")
export class ApiController {}
```

`unlessInterceptor()` takes the same arguments and skips the interceptor when the condition is true. A
condition that throws is logged, and the interceptor is skipped.

## Interceptor Composition

Combine multiple interceptors:

```typescript
import { pipeInterceptors } from "@expressots/core";

const pipeline = pipeInterceptors(PerformanceInterceptor, LoggingInterceptor);

@UseInterceptors(pipeline)
@controller("/users")
export class UserController {}
```

The group runs as if the route listed its members: by priority, not in the order written. That order decides only
between equal priorities. `combineInterceptors()` does the same. Its name says that all of them are required.

## Built-in Interceptors

Name them on a route or a controller. They need no setup.

### Logging Interceptor

Writes two debug lines: before the route, and when `next.handle()` is done. It does not log the handler's errors.

```typescript
import { LoggingInterceptor } from "@expressots/core";

@UseInterceptors(LoggingInterceptor)
export class UserController {}
```

### Performance Interceptor

For routes without a guard. On a route with one it records about 0 ms.

```typescript
import { PerformanceInterceptor } from "@expressots/core";

@UseInterceptors(PerformanceInterceptor)
export class UserController {}
```

The numbers stand per route, under the method and the route's path with its version and without the global prefix:

```typescript
const metrics = container.get(PerformanceInterceptorService).getMetrics();
metrics["GET /users/:id"]; // { avgTime, maxTime, minTime, callCount, slowCalls, … } of all users
```

The container has this service once `setupInterceptorsForExpress()` has run, or after you bind it yourself as a
singleton. Without either, `container.get()` gives a new, empty one, and `getMetrics()` answers `{}`.

The warning about a slow call names the address that was called. When you call `recordCall(key, …)` yourself, pass
the route's pattern: each different key is kept until `clearMetrics()`.

### Timeout Interceptor

For routes without a guard. On a route with one it has no effect. It answers 408; the handler is not stopped.

```typescript
import { TimeoutInterceptor } from "@expressots/core";

@UseInterceptors(new TimeoutInterceptor({ timeout: 5000 }))
export class UserController {}
```

## Applying Interceptors

### Controller Level

```typescript
@UseInterceptors(LoggingInterceptor, PerformanceInterceptor)
@controller("/users")
export class UserController {}
```

### Method Level

```typescript
@controller("/users")
export class UserController {
  @UseInterceptors(LoggingInterceptor)
  @Get("/")
  getUsers() {
    return this.userService.findAll();
  }
}
```

There is no global level: name the interceptors on each controller.

## Advanced Patterns

### Refusing a Request

What an interceptor throws before `next.handle()` is the answer:

```typescript
@Interceptor({ priority: 10 })
@provide(JsonOnlyInterceptor)
export class JsonOnlyInterceptor implements IInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.getRequest();

    if (request.method === "POST" && !request.is("application/json")) {
      throw new AppError("Send JSON.", 415);
    }

    return next.handle();
  }
}
```

To check who may call a route, use a guard: `@RequireAuthentication()`, `@RequireRoles()` or `@UseGuards()`.

### Handling Errors

Errors of handlers and guards go to the exception filters. `@UseFilters` needs `this.Middleware.setErrorHandler({ enableExceptionFilters: true })`:

```typescript
@Catch(PaymentError)
export class PaymentErrorFilter extends BaseExceptionFilter {
  catch(error: PaymentError, context: ExceptionContext) {
    this.sendErrorResponse(context, 402, {
      title: "Payment failed",
      status: 402,
    });
  }
}

@UseFilters(PaymentErrorFilter)
@controller("/orders")
export class OrderController {}
```

## API Reference

### `IInterceptor`

Interface for interceptors.

**Methods:**

- `intercept(context: ExecutionContext, next: CallHandler): Promise<T>` - Runs before the route. What it returns goes to the interceptor outside it, not to the client

**Properties:**

- `priority?: number` - Execution priority (default: 100)

### `ExecutionContext`

Provides access to request context.

**Methods:**

- `getRequest(): Request` - Get Express request
- `getResponse(): Response` - Get Express response
- `getContainer(): Container` - Get DI container
- `getScoped<T>(identifier): T` - Get a service from the container
- `getClass(): NewableFunction` - Get controller class
- `getHandler(): string` - Get handler method name
- `getRoute(): RouteInfo` - Get route information
- `getData<T>(key): T | undefined` - Get custom data
- `setData<T>(key, value): void` - Set custom data

### `CallHandler`

Handler for continuing execution.

**Methods:**

- `handle(): Promise<T>` - Run the next interceptor, or the route. Gives what the next interceptor returned, `undefined` from the route

### `@Interceptor(options)`

Decorator to configure interceptor.

**Options:**

- `priority: number` - Execution priority

### `@UseInterceptors(...interceptors)`

Decorator to apply interceptors to controller or method.

**Parameters:**

- `...interceptors`: Interceptor classes or instances

### `whenInterceptor(condition, interceptor)`

Create conditional interceptor.

**Parameters:**

- `condition`: Condition function
- `interceptor`: Interceptor to conditionally execute

### `pipeInterceptors(...interceptors)`

Group interceptors. They run by priority, together with those beside the group.

**Parameters:**

- `...interceptors`: Interceptors to pipe

### `combineInterceptors(...interceptors)`

The same as `pipeInterceptors()`.

**Parameters:**

- `...interceptors`: Interceptors to combine

## Troubleshooting

### Interceptor Not Executing

1. **Check the route**: `@UseInterceptors()` on it or its controller names the interceptor
2. **Check the condition**: One that throws in `whenInterceptor()` skips the interceptor and logs the error
3. **Check registration**: The container has a class that injects something: `@provide()` on it, or
   `customInterceptors: [X]` in `setupInterceptorsForExpress()`. The start names one that is missing (EXP4017)

### The Request Gets No Answer

1. **Check every path**: Each one calls `next.handle()`, throws, or sends an answer

### A Time Is Always About 0 ms

1. **Check for a guard**: On a guarded route `next.handle()` does not wait for the handler. Use the response's `finish` event

### Wrong Execution Order

1. **Check priorities**: Lower priority = earlier execution
2. **Check the setup**: Without `setupInterceptorsForExpress()` only a `priority` field on the class counts (EXP4017)

### Context Not Available

1. **Take it from `intercept()`**: It is the first argument, and cannot be injected

## Best Practices

1. **Single Responsibility**: One interceptor, one concern
2. **Use Priorities**: Set appropriate priorities for execution order
3. **Go On**: End with `return next.handle()`, unless you refuse the request
4. **Leave Answers and Errors**: Shape answers in the handler, and handle errors in exception filters
5. **Document Interceptors**: Document what each interceptor does
6. **Test Interceptors**: Write tests for interceptors
7. **Reuse Built-ins**: Use the built-in interceptors on routes without a guard

---

**See Also:**

- [Architecture Guide](./architecture.md) - Internal implementation
- [Middleware](../middleware/.docs/) - Middleware system
