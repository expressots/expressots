# Container Module - Architecture

> 🎯 **Audience**: Framework developers and contributors

This document explains the internal architecture of the container module system.

---

## Overview

The container module system provides a simplified API for creating InversifyJS ContainerModules, making it easier to:

- Register controllers with automatic symbol generation
- Compose multiple modules
- Add custom bindings alongside controllers

---

## Architecture Diagram

```mermaid
graph TD
    A[CreateModule controllers] --> B[Create Symbols]
    B --> H[Bind Symbols to Controllers]
    H --> I{Custom Bindings?}
    I -->|Yes| J[Execute Bindings Callback]
    I -->|No| K[Return ContainerModule]
    J --> K
```

---

## Core Components

### 1. CreateModule

**Location**: `container-module.ts:227`

**Responsibilities**:

- Create ContainerModule from controllers
- Execute custom bindings callbacks

**Key Design**:

- Flexible parameter handling
- Symbol-based controller identification

### 2. combineModules

**Location**: `container-module.ts:55`

**Responsibilities**:

- Combine multiple modules into one
- Sequential module loading

**Key Design**:

- Creates wrapper ContainerModule
- Calls each module's registry in order

### 3. createModule

**Location**: `container-module.ts:100`

**Responsibilities**:

- Create module from simple callback
- Support both simple and extended callbacks

**Key Design**:

- Wraps callback in ContainerModule
- Supports `(bind)` and `(bind, unbind, isBound, rebind)` signatures

### 4. scope Decorator

**Location**: `container-module.ts:119`

**Responsibilities**:

- None left: it is deprecated in favour of `@provideSingleton()`

**Key Design**:

- Stores the scope in metadata; registers nothing

---

## Symbol Generation

Controllers are identified using symbols:

```typescript
const symbol = Symbol.for(controller.name);
```

**Benefits**:

- Unique identification
- No string collisions
- Works with minification

---

## Scope Resolution

Requests make a controller in the container's default scope: `Scope.Request`, or the `defaultScope` given to `configContainer()`. The scope parameter of `CreateModule()` and `@scope()` only reach a symbol binding that requests do not use.

---

## Module Composition

Modules can be combined:

```typescript
const module1 = CreateModule([Controller1]);
const module2 = createModule((bind) => {
  /* ... */
});
const combined = combineModules(module1, module2);
```

**Implementation**:

- Creates wrapper ContainerModule
- Calls each module's registry sequentially
- All bindings are registered in order

---

## Extension Points

### Custom Scopes

```typescript
createModule((bind) => {
  bind<IService>("IService").to(Service).inScope("custom-scope");
});
```

Refused (EXP4013): an application does not start with one, and no container gives an instance of one. Use `inSingletonScope()`.

### Extended Callbacks

```typescript
createModule((bind, unbind, isBound, rebind) => {
  if (isBound("IService")) {
    rebind<IService>("IService").to(NewService);
  }
});
```

---

## Related Code

- **BaseModule**: `container-module.ts`
- **InversifyJS ContainerModule**: `../di/inversify`

---

## See Also

- [Public API](./container-module-public-api.md) - User-facing documentation
