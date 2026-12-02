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
- **OpenTelemetry Tracing**: Full distributed tracing with automatic instrumentation
- **Request Recording**: Record and replay HTTP requests for debugging
- **WebSocket Communication**: Real-time updates to Studio UI
- **Metrics Collection**: P50/P95/P99 latency, error rates, and more

## Installation

```bash
npm install @expressots/studio-agent
```

## Quick Start

```typescript
import { StudioAgent } from "@expressots/studio-agent";

const agent = new StudioAgent({
  port: 3334,
  serviceName: "my-app",
  enableRecording: true,
});

// Start the agent
await agent.start();

// Use the middleware (optional, for request recording)
app.use(agent.createMiddleware());

// Get discovered routes
const routes = agent.getRoutes();

// Stop when done
await agent.stop();
```

## Configuration

```typescript
interface AgentConfig {
  /** Port for the agent WebSocket server (default: 3334) */
  port: number;

  /** Path to store SQLite database (default: '.studio/studio.db') */
  dbPath: string;

  /** Enable request/response recording (default: true) */
  enableRecording: boolean;

  /** Maximum number of recorded exchanges to keep (default: 1000) */
  maxRecordedExchanges: number;

  /** Enable performance profiling (default: true) */
  enableProfiling: boolean;

  /** Sample rate for tracing 0-1 (default: 1.0) */
  traceSampleRate: number;

  /** Custom service name (default: 'expressots-app') */
  serviceName: string;

  /** Express app instance for runtime route scanning */
  expressApp?: any;

  /** Interface the WebSocket server binds to (default: '127.0.0.1') */
  host: string;

  /** Shared secret clients must present (optional on loopback) */
  authToken?: string;

  /** Extra browser origins allowed to connect (default: []) */
  allowedOrigins: string[];

  /** Redact credentials in recorded headers, cookies and JSON bodies (default: true) */
  redactSecrets: boolean;
}
```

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
  `EXPRESSOTS_STUDIO_ALLOWED_ORIGINS` (comma-separated).
- **Redaction.** Before an exchange is recorded, credentials are replaced with
  `[REDACTED]`: the values of `Authorization`, `Cookie`, `Set-Cookie` and
  API-key headers, all cookie values, and well-known credential fields in JSON
  bodies (`password`, `token`, `access_token`, `client_secret`, `apiKey` and
  similar), in requests and responses. Exchanges recorded by an earlier
  version are cleaned the first time the agent starts. Replaying a recorded
  request therefore sends it without those values. Set
  `EXPRESSOTS_STUDIO_REDACT=false` to record everything as sent.
- **Request bodies.** The parsed request body is recorded once the request has
  been handled, because the agent's middleware runs before the application's
  body parser. Raw buffers are not recorded.
- **Local state.** The agent writes a `.gitignore` into `.studio/` so the
  recording database is not committed.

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

## License

MIT © ExpressoTS
