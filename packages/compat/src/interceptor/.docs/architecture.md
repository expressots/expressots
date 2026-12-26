# Interceptor Architecture

> **Internal architecture and design decisions for ExpressoTS interceptor system**

## Overview

The interceptor system provides AOP (Aspect-Oriented Programming) capabilities with:

- Pipeline-based execution
- Priority-based ordering
- Conditional execution
- Interceptor composition
- Execution context management

## Architecture Components

### 1. Interceptor Registry (`interceptor-registry.ts`)

Central registry for interceptors.

**Responsibilities:**

- Register interceptors
- Discover interceptors from container
- Manage interceptor metadata
- Sort interceptors by priority

**Key Methods:**

- `initialize()` - Resolve every `@Interceptor()` class bound in the container
- `get()` - Get the instance of a class: from the registry, the container, or `new`
- `getAll()` - Get all instances by priority
- `register()` - Register an instance

### 2. Interceptor Executor (`interceptor-executor.ts`)

Executes interceptors in pipeline order.

**Responsibilities:**

- Build interceptor pipeline
- Execute interceptors in order
- Handle conditional interceptors
- Handle composed interceptors
- Manage execution flow

**Key Methods:**

- `execute()` - Resolve the interceptors, sort them, build the pipeline and run it

### 3. Execution Context (`execution-context.ts`)

Provides access to request context.

**Responsibilities:**

- Provide request/response access
- Provide container access
- Resolve services
- Store custom data
- Provide route information

**Implementation:**

- `ExpressExecutionContext` - Express-specific implementation

### 4. Interceptor Decorators (`interceptor-decorators.ts`)

Decorators for configuring interceptors.

**Decorators:**

- `@Interceptor()` - Configure interceptor
- `@UseInterceptors()` - Apply interceptors

**Metadata Keys:**

- `INTERCEPTOR_METADATA_KEY.interceptor` - Priority and class of an interceptor
- `INTERCEPTOR_METADATA_KEY.controllerInterceptors` - Interceptors of a controller
- `INTERCEPTOR_METADATA_KEY.methodInterceptors` - Interceptors of a method

### 5. Conditional Interceptor (`conditional-interceptor.ts`)

Wrapper for conditional interceptor execution.

**Features:**

- Evaluate condition before execution
- Skip the interceptor if the condition is not met, or throws
- Support async conditions

### 6. Interceptor Composition (`interceptor-composition.ts`)

Utilities for composing interceptors.

`pipeInterceptors()` and `combineInterceptors()` do the same: they group interceptors, and the group is
resolved to its members before the sort. The `mode` they set is not read.

## Data Flow

```
Request arrives
    ↓
InterceptorExecutor.execute()
    ↓
Evaluate conditions, resolve instances
    ↓
Sort by priority (lower = earlier)
    ↓
Interceptor1 (priority: 1)
    ↓ next.handle()
Interceptor2 (priority: 100)
    ↓ next.handle()
The route: guards → handler → answer or exception filters
```

The way back differs with the route, because the pipeline does not wait for guards:

|                                                 | Route without a guard                   | Route with a guard           |
| ----------------------------------------------- | --------------------------------------- | ---------------------------- |
| `next.handle()` is done                         | after the handler, with the answer sent | before the guard has decided |
| It gives the innermost interceptor              | `undefined`                             | `undefined`                  |
| It rejects for an error of the handler or guard | no                                      | no                           |

What the outermost interceptor returns is stored on the response as `__expressotsInterceptorResult`, which
nothing reads. An error an interceptor throws reaches the interceptors outside it, then the error handling.

### Priority System

- **Lower Priority = Earlier Execution** (wraps later interceptors)
- **Higher Priority = Later Execution** (wrapped by earlier interceptors)
- **Default Priority = 100**

### Execution Order

1. `intercept()` runs up to `next.handle()`, from the lowest priority to the highest
2. The route starts: its guards, then its handler
3. The code after `next.handle()` runs, in reverse order. On a route with a guard, step 2 goes on meanwhile

## Conditional Execution

### Condition Evaluation

1. **Sync Condition**: Evaluate immediately
2. **Async Condition**: Await async condition
3. **Skip on False**: Skip interceptor if the condition is false, or true for `unlessInterceptor()`
4. **Skip on Error**: A condition that throws is logged, and the interceptor is skipped

### Conditional Types

- **Function**: `(context) => boolean`
- **Async Function**: `async (context) => boolean`

## Interceptor Composition

Interceptors of a group run one after the other, sorted by priority together with those beside the group:

```
Interceptor1 → Interceptor2 → Interceptor3 → Route
```

## Execution Context

### Context Creation

Context is created per request with:

- Request object
- Response object
- DI container (request-scoped)
- Route information
- Custom data storage

### Services

Get a service from the container. Its registration decides how long the instance lives:

```typescript
const userService = context.getScoped(UserService);
```

### Custom Data

Share data between the interceptors of a request. The handler does not see it:

```typescript
context.setData("startTime", Date.now());
const startTime = context.getData<number>("startTime");
```

## Extension Points

### Custom Interceptors

Create custom interceptors:

```typescript
@Interceptor({ priority: 50 })
export class CustomInterceptor implements IInterceptor {
  async intercept(context: ExecutionContext, next: CallHandler) {
    // Custom logic
    return next.handle();
  }
}
```

### Custom Execution Context

Extend ExecutionContext for custom behavior:

```typescript
export class CustomExecutionContext extends ExpressExecutionContext {
  // Custom methods
}
```

## Performance Considerations

1. **Per Request**: Conditions are evaluated, the list is sorted and the pipeline is built for each request
2. **Interceptor Caching**: The registry keeps one instance of each class
3. **No Interceptors**: A route without interceptors does not pass through the executor

## Design Decisions

### Why Pipeline Pattern?

- **Flexibility**: Easy to add/remove interceptors
- **Composability**: Interceptors compose naturally
- **Predictability**: Clear execution order

### Why Priority System?

- **Control**: Control execution order
- **Dependencies**: Handle interceptor dependencies
- **Flexibility**: Easy to reorder interceptors

### Why Execution Context?

- **Access**: Access to request/response/container
- **Data Sharing**: Share data between interceptors

### Why Conditional Execution?

- **Performance**: Skip unnecessary interceptors
- **Flexibility**: Run interceptors conditionally

## Future Enhancements

1. **Async Composition**: Better async composition support
2. **Interceptor Metrics**: Performance metrics for interceptors
3. **Interceptor Testing**: Testing utilities for interceptors
4. **Interceptor Debugging**: Debug tools for interceptor execution

---

**See Also:**

- [Public API](./interceptor-public-api.md) - User-facing documentation
