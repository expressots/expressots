# Authorization System - Architecture

> 🎯 **Audience**: Framework developers and contributors

This document explains the internal architecture, design decisions, and implementation details of the ExpressoTS authorization system.

---

## Overview

The authorization system provides a flexible, extensible guard-based authorization mechanism with:

- **Guard Discovery**: Auto-discovery via `@Guard()` decorator
- **Priority Execution**: Guards execute in priority order
- **Caching**: Request-scoped caching of guard results
- **Multi-Tenancy**: The tenant's id is on the guard's context, to pass to your services

---

## Architecture Diagram

```mermaid
graph TD
    A[Request] --> B[GuardExecutor]
    B --> C[GuardRegistry]
    C --> D{Guard Found?}
    D -->|Yes| E[Get Guard Instance]
    D -->|No| F[Create New Instance]
    E --> G[Check Cache]
    F --> G
    G -->|Cached| H{Allowed?}
    G -->|Not Cached| I[Execute Guard]
    I --> J[Guard.canActivate]
    J --> K{Result}
    K -->|Allow| L[Cache Result]
    K -->|Deny| M[Return Deny]
    H -->|Yes| N[Next Guard]
    H -->|No| M
    L --> N
    N --> O{More Guards?}
    O -->|Yes| G
    O -->|No| P[Allow Request]
```

---

## Core Components

### 1. GuardRegistry

**Location**: `guard-registry.ts`

**Responsibilities**:

- Auto-discovery of guards via `@Guard()` decorator
- Guard instance management
- Dependency injection for guards

**Key Design**:

- Uses Reflect metadata for discovery
- Supports guards with/without constructor arguments
- Lazy initialization pattern

### 2. GuardExecutor

**Location**: `guard-executor.ts`

**Responsibilities**:

- Execute guards in priority order
- Cache management
- Early exit on deny

**Key Design**:

- Sequential execution (not parallel)
- Request-scoped caching
- Error handling (deny on error for security)

### 3. GuardCache

**Location**: `services/guard-cache.ts`

**Responsibilities**:

- Keep what a cacheable guard answered, for the rest of the same request

**Key Design**:

- By default `GuardExecutor` keeps the results with the request itself, and they go when it does. It does not call `GuardCache`, nor a class that extends it
- An `IGuardCache` of the application is asked with a scope that is one request's alone, an opaque string. `GuardExecutor` calls its `clearScope()` with it once, when the response of that request closes
- Per-guard cache keys
- Only allowed results are cached

### 4. SecurityContext (deprecated)

**Location**: `services/security-context.ts`

**Responsibilities**:

- Hold the permissions of one user: what `preload(userId)` loaded from `IPermissionService`, and what `addPermission()` added

**Key Design**:

- A new instance for each lookup in the container, not one per HTTP request
- Loads once per user. Asked for another user, it drops what it holds and loads again
- No route or guard of the framework fills it. `RequirePermissions()` asks the principal's `hasPermission()`
- Instead of it, ask `IPermissionService` with the user's id (and the tenant's), or answer from the principal's `hasPermission()`, loaded in the AuthProvider's `getUser()`

The tenant and the session come from `IScopeExtractor` (`@expressots/adapter-express`), not from this class.

---

## Guard Execution Flow

### Step 1: Guard Discovery

```typescript
// GuardRegistry.initialize()
1. Read Reflect metadata for @Guard() decorators
2. For each guard:
   - Try to get from container (if @provide() decorated)
   - Otherwise, create instance manually
   - Set priority and cacheable metadata
   - Register in internal map
```

### Step 2: Guard Resolution

```typescript
// GuardExecutor.execute()
1. Resolve guards from registry or create new
2. Sort by priority (lower = earlier)
3. For each guard:
   - Check cache if cacheable
   - Execute guard.canActivate()
   - Cache result if allowed
   - Early exit if denied
```

### Step 3: Context Creation

```typescript
// GuardContext creation
1. Extract scope from request (tenant, session, etc.)
2. Get principal from AuthProvider
3. Create request-scoped child container
4. Build route metadata
5. Provide helper methods (getScoped, getTenantId, etc.)
```

---

## Priority System

Guards execute in priority order, those of the controller and the method sorted together. With equal priority the controller's run first, then the method's. The priority in `@Guard()` counts for a guard passed as a class; an instance has its `priority` property, or 100.

- **1-10**: Authentication guards (must run first)
- **50-100**: Authorization guards (roles, permissions)
- **100+**: Resource guards (ownership, attributes)

**Example**:

```typescript
@Guard({ priority: 1 })   // Runs first
AuthenticatedGuard

@Guard({ priority: 50 })  // Runs second
RoleGuard

@Guard({ priority: 100 }) // Runs third
ResourceOwnerGuard
```

---

## Caching Strategy

### Cache Scope

- **Request-scoped**: A result counts for one request. An `IGuardCache` of the application is told with `clearScope()` when its response closes
- **Per-guard**: Each guard has its own cache key
- **Allow-only**: Only allowed results are cached (security)

### Cache Key Generation

**Default**:

```typescript
`${guard.constructor.name}#${numberOfTheInstance}:${method}:${path}`;
```

**Custom**:

```typescript
guard.cacheKey = (context) => `user:${context.principal.details.id}`;
```

---

## Multi-Tenancy Support

### Tenant Scope

- Extracted from request (header, param, etc.)
- Available via `context.getTenantId()`
- One instance of a service serves all tenants, so pass it the id

### Services and Tenants

```typescript
container.bind("IPermissionService").to(MyPermissionService).inSingletonScope();

// In a guard
permissions.hasPermission(userId, "users:write", context.getTenantId());
```

---

## Permission Hierarchy

No guard reads it. `RequireRoles()` asks the principal's `isInRole()` and `RequirePermissions()` its `hasPermission()`; a role that includes others is the principal's answer to give:

```typescript
const INCLUDED: Record<string, Array<string>> = {
  admin: ["moderator", "user"],
  moderator: ["user"],
};

async isInRole(role: string): Promise<boolean> {
  return this.details.roles.some(
    (own) => own === role || INCLUDED[own]?.includes(role),
  );
}
```

`AuthorizationConfig.permissionHierarchy` is deprecated. It only configures the `IPermissionHierarchy` service, which stays bound for code that asks it directly.

---

## Extension Points

### Custom Guards

1. Implement `IGuard` interface
2. Decorate with `@Guard()`
3. Apply with `@UseGuards()`

### Custom Scope Extractors

Bind your own `IScopeExtractor` (`@expressots/adapter-express`) before the setup, which keeps it:

```typescript
container.bind("IScopeExtractor").to(MyScopeExtractor).inSingletonScope();
setupAuthorizationForExpress(container, {}, this.Middleware, MyAuthProvider);
```

`AuthorizationConfig.scopeExtractors` is deprecated: neither function is called.

### Custom Cache Keys

```typescript
@Guard({ cacheable: true })
export class MyGuard implements IGuard {
  cacheKey = (context) => `custom:${context.principal.details.id}`;
}
```

---

## Performance Considerations

### Caching

- Reduces redundant guard executions
- Request-scoped: by default the results go with the request
- Only caches allowed results

### Priority Ordering

- Early exit on deny (fail fast)
- Authentication checks run first (cheap)
- Expensive checks run later (if needed)

### Guard Instance Reuse

- Guards are resolved from registry when possible
- Reduces object creation overhead

---

## Related Code

- **GuardRegistry**: `guard-registry.ts`
- **GuardExecutor**: `guard-executor.ts`
- **GuardCache**: `services/guard-cache.ts`
- **SecurityContext** (deprecated): `services/security-context.ts`
- **PermissionService**: `services/permission-service.ts`

---

## See Also

- [Public API](./authorization-public-api.md) - User-facing documentation
- [Examples](./examples/) - Code examples
