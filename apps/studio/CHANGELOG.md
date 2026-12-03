# @expressots/studio

## 4.4.0

### Minor Changes

- 5740bed: `expressots inspect` prints the project's structure in one call: routes, controllers, services, providers, middleware, modules, and who asks the container for what.

  Until now that picture existed only in the Studio UI, or had to be pieced
  together by reading the source file by file. `expressots inspect` prints it as
  text; `expressots inspect --json` prints one JSON object and nothing else, so it
  can be piped into a parser.

  - Read from source: nothing in the project is executed, and no application has
    to be running. It shows what the code declares.
  - Routes are listed as the application serves them, with the global prefix
    applied, each with its controller, handler, file and line, and the class of
    its body when one is declared.
  - File paths are relative to the project and every list is sorted, so the
    output is the same on any machine and can be compared between runs.
  - `--src <path>` picks the folder to scan (default `./src`). A folder that
    does not exist is an error, not an empty report.

  It needs `@expressots/studio` in the project and does not install it for you.

  The report carries `"schemaVersion": 1`. Fields may be added without changing
  it; a renamed or removed field will change it.

- Errors that say what to change, check and inspect, one JSON error shape.

### Patch Changes

- 79713f2: Move Studio to current dependency lines.

  - `@expressots/studio-agent`: OpenTelemetry moves to the current SDK line
    (`@opentelemetry/api` 1.10, `sdk-node` 0.301, `resources` 3,
    `auto-instrumentations-node` 0.83). The deprecated
    `@opentelemetry/sdk-trace-node` is replaced by `@opentelemetry/sdk-trace`.
  - `@expressots/studio`: `open` 11.

- Updated dependencies [d4a92e2]
- Updated dependencies [bb563dd]
- Updated dependencies [5740bed]
- Updated dependencies
- Updated dependencies [79713f2]
  - @expressots/studio-agent@4.4.0

## 4.3.1

### Patch Changes

- Studio accepts local connections only and no longer records credentials.
- 92fd135: Restrict who can connect to the Studio agent.

  The agent's WebSocket server now binds to `127.0.0.1` instead of every network
  interface, accepts browser connections only from loopback origins (or ones
  listed in `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS`), and supports a connection token
  (`EXPRESSOTS_STUDIO_TOKEN`). Binding to another interface with
  `EXPRESSOTS_STUDIO_HOST` requires a token; one is generated and printed when
  none is set.

  Recorded exchanges no longer store credentials. `Authorization`, `Cookie`,
  `Set-Cookie` and API-key header values, all cookie values, and well-known
  credential fields in JSON bodies (`password`, `token`, `access_token`,
  `client_secret`, `apiKey` and similar) are replaced with `[REDACTED]`, in
  requests and responses. Exchanges recorded by an earlier version are cleaned
  the first time the agent starts. Replaying a recorded request sends it without
  those values. Set `EXPRESSOTS_STUDIO_REDACT=false` to keep the previous
  behaviour.

  Request bodies are now recorded. The agent's middleware runs ahead of the
  application's body parser, so the parsed body was never captured; it is now
  stored once the request has been handled, with the same redaction.

  The agent also writes a `.gitignore` into `.studio/`, and the project
  templates ignore that directory, so the recording database is not committed.

  The Studio UI server binds to `127.0.0.1` as well. Set
  `EXPRESSOTS_STUDIO_UI_HOST` to serve it on another interface. Settings now
  says how to pass a token in the agent URL.

  If you run Studio against an agent inside a container or VM, set
  `EXPRESSOTS_STUDIO_HOST=0.0.0.0` and pass the token from Studio by adding
  `?token=<value>` to the agent URL.

- Updated dependencies
- Updated dependencies [92fd135]
  - @expressots/studio-agent@4.3.1

## 4.3.0

### Minor Changes

- Release v4.3.0

### Patch Changes

- Updated dependencies
  - @expressots/studio-agent@4.3.0

## 4.2.1

### Patch Changes

- Release v4.2.1
- Updated dependencies
  - @expressots/studio-agent@4.2.1

## 4.2.0

### Minor Changes

- Cloudflare workers + small fixes on adapter

### Patch Changes

- Updated dependencies
  - @expressots/studio-agent@4.2.0

## 4.1.1

### Patch Changes

- Readme tags update
- Updated dependencies
  - @expressots/studio-agent@4.1.1

## 4.1.0

### Minor Changes

- Project monorepo & small fixes

### Patch Changes

- Updated dependencies
  - @expressots/studio-agent@4.1.0
