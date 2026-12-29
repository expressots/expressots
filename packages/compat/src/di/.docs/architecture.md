# Dependency Injection - Architecture

> 🎯 **Audience**: Framework developers and contributors

This document explains how ExpressoTS integrates with InversifyJS and the ExpressoTS-specific extensions.

---

## Overview

ExpressoTS uses InversifyJS as its dependency injection container. The `di/` folder contains:

- **InversifyJS Core**: Full InversifyJS library (re-exported)
- **ExpressoTS Extensions**: Binding decorators and scope management

---

## Architecture

```
di/
├── inversify.ts (re-exports InversifyJS APIs)
├── binding-decorator/ (ExpressoTS extensions)
│   ├── fluentProvide() - Fluent binding API
│   ├── buildProviderModule() - Auto-discovery
│   └── provide() - Simple binding decorator
├── scope/ (Built-in scopes, and the refusal of custom ones)
│   └── scope-registry.ts - Scope store management
└── [InversifyJS internals] (container, planning, resolution, etc.)
```

---

## ExpressoTS Extensions

### 1. Binding Decorators

**Location**: `binding-decorator/`

**Purpose**: Simplify provider registration with decorators

**Key Components**:

- `fluentProvide()` - Fluent API for bindings
- `provide()` - Simple decorator
- `buildProviderModule()` - Auto-discovery module

**How It Works**:

1. Classes decorated with `@provide()` store metadata
2. `buildProviderModule()` reads metadata
3. Creates ContainerModule with all bindings
4. Loaded automatically by AppContainer

### 2. Scope Registry

**Location**: `scope/scope-registry.ts`

**Purpose**: Stores of instances by scope name. Deprecated: the container no longer uses it

**Key Features**:

- One store for each scope name, shared by all requests and all users
- `scope/scope.ts` refuses a binding with a custom scope (EXP4013), and keeps no instance of one

---

## Integration with ExpressoTS

### Provider Auto-Discovery

```typescript
// 1. Decorate class
@provide(IService)
export class MyService {}

// 2. buildProviderModule() discovers it
const module = buildProviderModule();

// 3. AppContainer loads it automatically
container.load(buildProviderModule());
```

### Custom Scopes

A custom scope is a name. `inScope("tenant")` and `@provideInScope(X, "tenant")` would give one instance for the application, not one for each tenant, so they are refused (EXP4013): an application does not start with one, and no container gives an instance of one, not even a child made for one request. Register a singleton, and pass the id in each call:

```typescript
@provideSingleton(TenantSettings)
export class TenantSettings {
  constructor(@inject(SettingsStore) private readonly store: SettingsStore) {}

  find(tenantId: string) {
    return this.store.findByTenant(tenantId);
  }
}
```

---

## Related Code

- **InversifyJS**: Full library in `di/` folder
- **AppContainer**: `../application/application-container.ts`
- **Scope Decorators**: `../decorator/scope-binding.ts`

---

## See Also

- [Public API](./di-public-api.md) - User-facing documentation
- [InversifyJS Docs](https://github.com/inversify/InversifyJS) - Complete InversifyJS guide
