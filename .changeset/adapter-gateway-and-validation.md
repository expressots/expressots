---
"@expressots/adapter-express": patch
---

The gateway proxy, the service client, validation and the middleware of `createMicroAPI()`:

- `ServiceProxy` answers 400 when the path after `pathRewrite` does not start with a single `/`, cannot be decoded or has a `.` or `..` segment. An empty path is `/`.
- `ServiceProxy` follows a redirect inside the service and passes one that leads to another origin, or to a path that would be answered with 400, on to the caller, with its `Location`.
- `ServiceProxy` and `ServiceClient` count for the circuit breaker only failures of the service: no connection, no answer in time and, in `ServiceClient`, a 5xx. These are retried, and in `ServiceClient` a 408 and a 429 too. `CircuitBreaker.execute()` takes a second argument, `isFailure(error)`, that says which errors count.
- `ServiceClient` calls only the origin of its `baseUrl`. Put each value into a path with `encodeURIComponent()`. A redirect to another origin is followed without the configured headers, except from `http` to `https` on the same host with the default ports; credentials such as `Authorization` are left out there too.
- Each parameter of a handler is validated by the schema its decorator names, otherwise by its type: `@validatedQuery(QueryDto) query, @body() dto: CreateDto` validates both.
- `createMicroAPI()` runs an `ExpressoMiddleware` given to `Middleware.add()`, in the order it was added, and names an entry that it cannot run.

What changes for a running application:

- A path with a `.` or `..` segment, or one that cannot be decoded, gets 400 from `ServiceProxy`.
- A redirect to another origin reaches the caller of `ServiceProxy` as the 3xx it is. So does a redirect of the service from `http` to `https`. `ServiceClient` follows it without your headers; a 307 or 308 sends the body there, as `fetch` does.
- `ServiceClient` refuses an absolute URL to another origin. Create a `ServiceClient` with that `baseUrl`.
- `ServiceClient` throws a 4xx other than 408 and 429 at once, without another try.
- With `addValidation()`, a typed parameter beside one that names a schema is checked by the class-validator rules of its class: a value that breaks them gets 400. A value that keeps them reaches the handler as before, as it arrived: nothing is converted or left out, whatever `defaultOptions` says, and additional fields are no error. `autoDetection: false` turns the check off.
- That check needs `class-transformer`. When it is missing, the application starts as before and logs the warning `EXP3002` with the fix: install it.
- An `ExpressoMiddleware` added to a `createMicroAPI()` application runs.
