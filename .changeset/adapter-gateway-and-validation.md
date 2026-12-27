---
"@expressots/adapter-express": patch
---

The gateway proxy, the service client and validation:

- `ServiceProxy` answers 400 when the path after `pathRewrite` does not start with a single `/`, cannot be decoded or has a `.` or `..` segment.
- `ServiceProxy` passes a redirect of the service on to the caller, with its `Location`.
- `ServiceProxy` and `ServiceClient` retry and count for the circuit breaker only failures of the service: no connection, no answer in time and, in `ServiceClient`, a 5xx. `CircuitBreaker.execute()` takes a second argument, `isFailure(error)`, that says which errors count.
- `ServiceClient` calls only the origin of its `baseUrl` and refuses a path that leads to another one. Put each value into a path with `encodeURIComponent()`. A redirect to another origin is followed without the configured headers.
- Each parameter of a handler is validated by the schema its decorator names, otherwise by its type: `@validatedQuery(QueryDto) query, @body() dto: CreateDto` validates both.
