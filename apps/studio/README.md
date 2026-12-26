<div align="center">

  <h1>@expressots/studio</h1>

  <p>ExpressoTS Studio - Developer Experience Platform (CLI + UI).</p>

  <p>
    <a href="https://www.npmjs.com/package/@expressots/studio"><img src="https://img.shields.io/npm/v/@expressots%2Fstudio?style=flat-square&color=181717&logo=npm&logoColor=white" alt="npm"></a>
    <a href="https://github.com/expressots/expressots-studio/blob/main/LICENSE"><img src="https://img.shields.io/github/license/expressots/expressots-studio?style=flat-square&color=181717" alt="License"></a>
    <a href="https://discord.com/invite/PyPJfGK"><img src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord"></a>
    <a href="https://github.com/expressots/expressots/actions"><img src="https://img.shields.io/github/actions/workflow/status/expressots/expressots/ci.yml?branch=main&style=flat-square&logo=github&label=build" alt="Build"></a>
  </p>

</div>

## Installation

```bash
npm install -D @expressots/studio
```

## Quick Start

### CLI Usage

```bash
# Start Studio
npx expressots-studio start

# With options
npx expressots-studio start --port 3333 --agent-port 3334

# Show project info
npx expressots-studio info

# Remove the files Studio wrote
npx expressots-studio clean
```

### Programmatic Usage

```typescript
import { Studio } from "@expressots/studio";

const studio = new Studio({
  uiPort: 3333,
  agentPort: 3334,
  dbPath: ".studio/studio.db",
  srcPath: "./src",
});

await studio.start();

// Studio is now running
// UI: http://localhost:3333
// Agent: ws://localhost:3334

// To stop
await studio.stop();
```

### Integration with ExpressoTS CLI

```bash
# Via ExpressoTS CLI
expressots studio --agent-port 3335 --no-browser
```

## CLI Commands

### `start`

Start ExpressoTS Studio.

Options:

- `-p, --port <port>` - UI port (default: 3333)
- `-a, --agent-port <port>` - Agent WebSocket port, which the page connects to as well (default: 3334)
- `-d, --db-path <path>` - Database path (default: .studio/studio.db)
- `--src <path>` - Source directory to scan (default: ./src)
- `--no-browser` - Don't open browser automatically
- `--standalone` - Run the agent inside Studio, without an application. Only the
  routes found in the source files are shown

The UI is served on `127.0.0.1`, so only this machine can open it. Set
`EXPRESSOTS_STUDIO_UI_HOST` to serve it on another interface. If the agent
requires a token (see the agent's README), add `?token=<value>` to the Agent
URL in Settings.

Settings keep the Agent URL you type in. When you start Studio with another
`--agent-port`, a stored `ws://` URL of this machine takes the new port and keeps
its token. The URL of another machine stays as it is.

### `info`

Show information about the current project including discovered routes.

Options:

- `--src <path>` - Source directory to scan (default: ./src)

### `clean`

Remove the files Studio wrote, and nothing else. Stop the application and Studio
first.

Options:

- `-d, --db-path <path>` - Database path (default: .studio/studio.db). Give the
  path Studio was started with, also when it came from `EXPRESSOTS_STUDIO_DB`.

It removes:

- the database, with the `-wal`, `-shm` and `-journal` files SQLite keeps beside it;
- `coverage-history.json` and `security-cache.json` in the same folder;
- `config.json` (the install id) and the `.gitignore` Studio wrote, in `.studio`;
- the folder `.studio`, when it is empty afterwards. No other folder is removed.

It leaves everything else and says why, for example:

- `coverage.json`, the coverage settings you wrote yourself;
- outside `.studio`, a file whose content is not what Studio writes, and a
  database with tables of your own in it;
- symbolic links, which it does not follow.

To see whether a database that is not `.studio/studio.db` is Studio's, it needs
Node 22.13 or later. On an older version it leaves the database and says so.

## Configuration

You can also configure Studio via `expressots.config.ts`:

```typescript
// expressots.config.ts
export default {
  studio: {
    uiPort: 3333,
    agentPort: 3334,
    dbPath: ".studio/studio.db",
  },
};
```

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│  ExpressoTS Studio                                       │
│  ┌─────────────┐  ┌──────────────┐  ┌────────────┐     │
│  │   Web UI    │  │ Studio Agent │  │ MCP Server │     │
│  │ :3333       │←→│ :3334        │←→│ (AI tools) │     │
│  └─────────────┘  └──────────────┘  └────────────┘     │
│         ↓              ↓                                 │
│  Your ExpressoTS App (instrumented)                     │
└─────────────────────────────────────────────────────────┘
```

## What's Included

- **Studio Agent**: Instrumentation, route discovery, request recording
- **Web UI**: Dashboard with trace visualization, architecture map, metrics. A
  request's trace is added to it when it arrives, about a second after the response
- **MCP Server**: AI-powered code generation tools (optional)

## License

MIT © ExpressoTS
