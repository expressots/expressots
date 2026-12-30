<div align="center">

  <h1>@expressots/studio-agent</h1>

  <p>Instrumentation agent for ExpressoTS Studio - route discovery, tracing, and request recording.</p>

  <p>
    <a href="https://www.npmjs.com/package/@expressots/studio-agent"><img src="https://img.shields.io/npm/v/@expressots%2Fstudio-agent?style=flat-square&color=181717&logo=npm&logoColor=white" alt="npm"></a>
    <a href="https://github.com/expressots/expressots-studio/blob/main/LICENSE"><img src="https://img.shields.io/github/license/expressots/expressots-studio?style=flat-square&color=181717" alt="License"></a>
    <a href="https://discord.com/invite/PyPJfGK"><img src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord"></a>
    <a href="https://github.com/expressots/expressots/actions"><img src="https://img.shields.io/github/actions/workflow/status/expressots/expressots/ci.yml?branch=main&style=flat-square&logo=github&label=build" alt="Build"></a>
  </p>

</div>

## Features

- **Route Discovery**: Automatically scans your ExpressoTS application to discover all routes, controllers, and services
- **OpenTelemetry Tracing**: One trace for every request the agent sees, with the calls made while answering it
- **Request Recording**: Record and replay HTTP requests for debugging
- **WebSocket Communication**: Real-time updates to Studio UI
- **Metrics Collection**: P50/P95/P99 latency, error rates, and more

## Installation

```bash
npm install @expressots/studio-agent
```

Use Node 22.15 or later: that is what the OpenTelemetry packages support. On
Node 20 npm prints a warning and pnpm installs, but Yarn 1 refuses. There, put
this line in the project's `.yarnrc`:

```
--install.ignore-engines true
```

Recording requests needs the SQLite that is built into Node.js 24 or later, and
into 22 from 22.13. On an older version the application and the rest of Studio
work, and Studio says why recording stays off.

## Quick Start

```typescript
import { StudioAgent } from "@expressots/studio-agent";

const agent = new StudioAgent({
  port: 3334,
  serviceName: "my-app",
  enableRecording: true,
  appPort: 3000, // the port your application listens on, for replays
});

// Start the agent
await agent.start();

// Use the middleware, before any other: it traces and records each request.
// With a fetch handler, serve `agent.wrapFetch(handler)` instead.
app.use(agent.createMiddleware());

// Get discovered routes
const routes = agent.getRoutes();

// Stop when done
await agent.stop();
```

`stop()` also ends the commands that the agent runs (`git`, `npm audit`, a
coverage run), with all the processes they started. An "Apply fix" that is
running finishes by itself instead, also after the application has ended,
because `npm install` cut short can leave the project half installed.

## Configuration

```typescript
interface AgentConfig {
  /** Port for the agent WebSocket server (default: 3334) */
  port: number;

  /** Path to store SQLite database (default: '.studio/studio.db') */
  dbPath: string;

  /** Enable request/response recording (default: true) */
  enableRecording: boolean;

  /** Number of recorded exchanges to keep (default: 1000), and up to 50 more between two clean-ups */
  maxRecordedExchanges: number;

  /** Enable performance profiling (default: true) */
  enableProfiling: boolean;

  /** Not applied: every request is traced */
  traceSampleRate: number;

  /** Custom service name (default: 'expressots-app') */
  serviceName: string;

  /** Express app instance for runtime route scanning */
  expressApp?: any;

  /** Port the application listens on. Replays and the API client send to it. */
  appPort?: number;

  /** Interface the WebSocket server binds to (default: '127.0.0.1') */
  host: string;

  /** Shared secret clients must present (optional on loopback) */
  authToken?: string;

  /** Extra browser origins allowed to connect (default: []) */
  allowedOrigins: string[];

  /** Redact credentials in recorded headers, cookies, queries, JSON bodies and forms (default: true) */
  redactSecrets: boolean;
}
```

## Two applications on one machine

Each application needs an agent port of its own. When the port is taken,
`start()` rejects at once with the code `EADDRINUSE`, and the agent stops and
records nothing. An application started by `bootstrap()` or `serve()` logs which
port it is and runs on without Studio; when you call `start()` yourself, catch
the error. A restart by `tsx watch`, `node --watch` or `bun --watch` finds the
port free: they wait for the previous run to end.

Give the second application another port, and open Studio for it on ports of its
own. Its page connects to the `--agent-port` you give:

```bash
EXPRESSOTS_STUDIO_PORT=3335   # in the second application's .env
npx expressots-studio start --agent-port 3335 --port 3343
```

Two applications started in the same folder also share the database of recorded
requests. While another program has it locked, the application answers as always
and the request is not recorded. The log and Studio say which file it is. Set
`EXPRESSOTS_STUDIO_DB`, or `dbPath`, to a file of its own for each application.
When the file is locked at the start, recording stays off until you turn it on in
Studio.

## Tracing

Every request that passes `createMiddleware()` or `wrapFetch()` gives one trace,
also with `enableRecording: false`. Its root is a `SERVER` span:

- method, path, status code and duration, and the route's pattern when Express
  matched one. A 5xx has the status `ERROR`.
- Calls made while answering are its children. `fetch` always is. A module that
  OpenTelemetry has to patch, such as a database driver, gives spans only when
  it is loaded after the agent has started. A driver imported at the top of a
  file is loaded before, so its queries do not appear.
- A trace is sent one second after its last span, as a `trace` event, and what a
  request leaves running after that is not added to it.
- A `traceparent` header is not followed: each request starts its own trace.
- Query strings, headers, cookies, bodies, credentials in a URL and the messages
  of errors are left out, whatever `redactSecrets` says. The text of an SQL query is kept, without its
  parameter values, so a value written into the SQL itself is visible.
- The agent sends no OpenTelemetry metrics or logs, unless the environment asks:
  `OTEL_EXPORTER_OTLP_ENDPOINT` for both, `OTEL_METRICS_EXPORTER` or
  `OTEL_LOGS_EXPORTER` for one, or its own `OTEL_EXPORTER_OTLP_*_ENDPOINT`.
- When the application has registered an OpenTelemetry SDK of its own before the
  agent starts, the spans go to that SDK and Studio shows none.
- The agent's own requests (advisory lookups, its server, replays and the API
  client) are not traced. The request your application then answers is.

## Network access

The agent serves recorded requests, logs and your application's structure, so
it only accepts local connections by default.

| Setting          | Environment variable                | Default     |
| ---------------- | ----------------------------------- | ----------- |
| `host`           | `EXPRESSOTS_STUDIO_HOST`            | `127.0.0.1` |
| `authToken`      | `EXPRESSOTS_STUDIO_TOKEN`           | none        |
| `allowedOrigins` | `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS` | none        |
| `redactSecrets`  | `EXPRESSOTS_STUDIO_REDACT`          | `true`      |

- **Bind address.** The server listens on loopback. To reach the agent across a
  container or VM boundary, set `EXPRESSOTS_STUDIO_HOST=0.0.0.0`.
- **Token.** Optional on loopback. On any other host a token is required; if
  none is set, one is generated at start-up and printed once. Pass it from
  Studio by adding `?token=<value>` to the agent URL in Settings, or from a
  Socket.IO client with `auth: { token }`.
- **Browser origins.** Pages served from `localhost`, `127.0.0.1` or `[::1]`
  may connect. Any other origin has to be listed in
  `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS` (comma-separated, each with its scheme and
  port, such as `http://studio.test:3333`).
- **Names.** Without a token, the agent answers only when it is called
  `localhost`, `127.0.0.1` or `[::1]`, on any port. To call it by another name,
  such as one from your hosts file or of a forwarded address, add an origin with
  that name to `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS`, or set a token: then every
  name is answered. A refused request gets a `403` that says what to add, and
  the application logs that once for each name.
- **Redaction.** Before an exchange is recorded, credentials are replaced with
  `[REDACTED]`, in requests and responses. Set `EXPRESSOTS_STUDIO_REDACT=false`
  to record everything as sent. Personal data, such as names, addresses and card
  numbers, is recorded as it is. All cookie values are blanked. Elsewhere the name
  decides, by one rule for headers, JSON bodies, queries and forms, whatever its
  case and separators:

  | Names                                                                                                                                        | Value                                                                                |
  | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
  | `authorization`, `cookie`, `jwt`, `passwd`, `pwd`, `otp`, `sig`                                                                              | blanked                                                                              |
  | ending in `password`, `passphrase`, `passcode`, `secret`, `signature` or `hmac`, also with a number or `confirmation` after it (`password2`) | blanked                                                                              |
  | ending in `signature` or `hmac` and then `sha1`, `sha256` or `sha512` (`X-Shopify-Hmac-Sha256`)                                              | blanked                                                                              |
  | ending in `token` (`inviteToken`, `X-CSRF-Token`), `api_key`, `private_key`, `secret_key` or `secret_access_key`                             | blanked                                                                              |
  | `tokens`                                                                                                                                     | blanked as a whole, a number is kept                                                 |
  | a token for pages or sync: `pageToken`, `next_token`, `cursorToken`, `continuationToken`, `syncToken`                                        | kept                                                                                 |
  | amounts: `max_tokens`, `totalTokens`, `tokenCount`, `costPerToken`                                                                           | kept                                                                                 |
  | `code`, `state`, `key`, `ticket`                                                                                                             | blanked when it looks generated: 16 characters or more without a space, with a digit |
  - **Queries.** The name stays, and so does an empty value. The rule applies to
    the recorded address and query, and to any address in a header (`Referer`,
    `Location`), in a string of a body (the `instance` of an error) and in a
    captured log line. What stands in the path itself (`/reset/abc`), and
    anything else your code logs, is kept.
  - **Forms.** The fields of an `application/x-www-form-urlencoded` body are
    treated like the parameters of a query, as text or parsed. Of a
    `multipart/form-data` body the text fields that a parser such as multer put
    into `req.body` are recorded, by the same names. With `wrapFetch()` such a body is
    not recorded.
  - **JSON that no parser read** is recorded as text, with its fields blanked by
    the same names.
  - **Replay.** A replay leaves out blanked headers and query parameters, and
    sends `[REDACTED]` in the place of a blanked body field, in a form as in JSON.
  - **Earlier versions.** Exchanges and traces recorded by an earlier version are
    cleaned the first time the agent starts.

- **Request bodies.** The parsed request body is recorded once the request has
  been handled, because the agent's middleware runs before the application's
  body parser. A body that is not recorded leaves its reason, which Studio shows
  in its place: a raw buffer, a body no parser read, a stream, and in
  `wrapFetch()` a type that is not text, a packed body or one over 1 MiB.
- **Response bodies.** On Express, what `res.json()`, `res.send()` or `res.end()`
  sends whole is recorded. A response written in pieces (`res.write()`, a pipe,
  `res.sendFile()`) and bytes that are not UTF-8 text leave their reason instead.
- **Replays.** A replay sends the recorded request to the application again,
  once, and waits 30 seconds for the answer. A redirect is shown, not followed.
  - It goes to the port the application listens on, with the recorded `Host`, so
    virtual hosts answer as they did. The ExpressoTS adapters and `serve()` tell
    the agent the port. Pass `appPort` to an agent you build yourself. Without it
    the agent takes the port that requests come in on (Express, Bun), else `PORT`.
    While none of them is known, the replay is refused with that reason: on Deno
    without `PORT`, and on Express or Bun after each start, until one request has
    come in. When the application listens on two ports, such as HTTP and HTTPS, set
    `appPort` to the HTTP port: a replay uses `http://`, and without the option it
    goes to the port of the last request.
  - The body is written again in the recorded type: a form as a form, text as that
    text, JSON as JSON, also with `GET`. A request whose body was not recorded is
    refused, with the reason.
  - A `multipart/form-data` request is refused, with the reason: its files are not
    recorded, and a form without them would fail for another reason than the
    original. So is XML that a parser turned into an object.
- **API client.** It sends requests to this machine only. A redirect is shown
  with its `Location`, not followed.
- **Source files.** The coverage view shows only files that the coverage report
  lists, inside the project folder.
- **Local state.** Recordings are kept in `.studio/studio.db` in the project
  folder, not encrypted. The agent writes a `.gitignore` into `.studio/` so the
  database is not committed. To delete the recordings, use "Clear all recorded
  requests" in Studio.
- **Turning recording off.** The pause button in Studio stops it until the
  application starts again. With `enableRecording: false` the agent starts with
  recording off, and the button turns it on. `EXPRESSOTS_STUDIO=false` starts an application
  without the agent. An agent you create yourself takes `enableRecording: false`.

## Components

### StudioAgent

Main orchestrator that coordinates all functionality.

### RouteScanner

Scans TypeScript source files to discover routes and their metadata:

```typescript
import { RouteScanner } from "@expressots/studio-agent";

const scanner = new RouteScanner("./src");
const structure = await scanner.scan();

console.log(structure.controllers);
console.log(structure.services);
console.log(structure.dependencies);
```

### RequestRecorder

Records HTTP requests/responses for later replay:

```typescript
import { RequestRecorder } from "@expressots/studio-agent";

const recorder = new RequestRecorder(".studio/studio.db");
await recorder.initialize();

// Get recent exchanges
const exchanges = recorder.getRecentExchanges(100);

// Search by path
const results = recorder.searchExchanges("/api/users", "GET");
```

### StudioTracer

OpenTelemetry tracer with custom span processing:

```typescript
import { StudioTracer } from "@expressots/studio-agent";

const tracer = new StudioTracer("my-service");
await tracer.start((trace) => {
  console.log("Trace completed:", trace.traceId);
});

// Create custom spans
await tracer.createSpan(
  "my-operation",
  async () => {
    // Your code here
  },
  { attribute: "value" },
);
```

## WebSocket Events

The agent emits real-time events to connected clients:

| Event       | Description           |
| ----------- | --------------------- |
| `routes`    | Discovered routes     |
| `trace`     | Completed trace       |
| `request`   | New request recorded  |
| `metrics`   | Updated metrics       |
| `structure` | Application structure |
| `error`     | A message that failed |

A client asks for a new scan with `rescan`. One scan runs at a time: messages that
arrive while it runs share one more scan after it, which reads the newest files.
When a scan fails, every client that waits for it gets `error`.

## License

MIT © ExpressoTS
