// The process that `client-messages.spec.ts` starts: an application with a
// real agent, whose engines are replaced so that no `npm`, scan or test runs.
//
//   node client-messages.fixture.mjs <directory> [failing]
//
// It works in the directory, which the spec removes afterwards.
// With `failing`, whatever the agent asks for its answers fails, with an
// error that quotes a credential.

import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const [, , directory, mode] = process.argv;
const failing = mode === "failing";
const fail = async () => {
  throw new Error('Unexpected token in "authorization: s3cret-credential"');
};
const failNow = () => {
  throw new Error('Unexpected token in "authorization: s3cret-credential"');
};

// Two thirds of the file system calls of a start load these two packages,
// which is slow on a busy Windows machine. They trace requests, and this
// application serves none.
const standIns = {
  "@opentelemetry/sdk-node":
    "export class NodeSDK { start() {} async shutdown() {} }",
  "@opentelemetry/auto-instrumentations-node":
    "export const getNodeAutoInstrumentations = () => [];",
};

const vite = await createServer({
  root: path.join(path.dirname(fileURLToPath(import.meta.url)), ".."),
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  ssr: { noExternal: Object.keys(standIns) },
  plugins: [
    {
      name: "stand-ins",
      enforce: "pre",
      resolveId: (id) => (Object.hasOwn(standIns, id) ? `\0${id}` : undefined),
      load: (id) => (id.startsWith("\0") ? standIns[id.slice(1)] : undefined),
    },
  ],
});
const { StudioAgent } = await vite.ssrLoadModule("/src/agent.ts");
const { SecurityEngine } = await vite.ssrLoadModule("/src/security/index.ts");
const { CoverageEngine } = await vite.ssrLoadModule("/src/coverage/index.ts");

// Only now: the compiler vite has started ends a moment after this process,
// and Windows does not remove a directory that a process still works in.
process.chdir(directory);

const ran = { exitCode: 0, durationMs: 1, command: "none", summary: "done" };
Object.assign(SecurityEngine.prototype, {
  runFullScan: failing ? fail : async () => undefined,
  applyFix: failing
    ? fail
    : async ({ targetId }) => ({ targetId, success: true, ...ran }),
});
Object.assign(CoverageEngine.prototype, {
  refresh: failing ? fail : async () => undefined,
  runCoverage: failing ? fail : async () => ({ success: true, ...ran }),
});

const agent = new StudioAgent({
  port: 0,
  // Nothing listens on the port of the application.
  appPort: 1,
  dbPath: path.join(directory, "studio.db"),
});
if (failing) {
  // Before the start, for what is sent to a new client and the first scans.
  Object.assign(SecurityEngine.prototype, { getReport: failNow });
  Object.assign(CoverageEngine.prototype, {
    getReport: failNow,
    getTestResults: failNow,
    readSource: failNow,
  });
}
await agent.start();
// So that a client receives only what it asked for.
clearInterval(agent.metricsTimer);

const { recorder } = agent;
for (const name of ["first", "second", "third"]) {
  const { id } = recorder.recordRequest("GET", `/${name}`, `/${name}`, {}, {});
  recorder.recordResponse(id, 200, "OK", {}, { name }, 1);
  // The list is ordered by time, and not every clock moves on in 2 ms.
  for (const recorded = Date.now(); Date.now() <= recorded;) {
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}
if (failing) {
  for (const name of [
    "getExchange",
    "getRecentExchanges",
    "searchExchanges",
    "getStats",
    "clearAll",
  ]) {
    recorder[name] = failNow;
  }
  for (const name of [
    "getMetrics",
    "getRuntimeInfo",
    "getEndpointStats",
    "captureDatabaseSnapshot",
    "refreshContainer",
  ]) {
    agent[name] = failNow;
  }
  agent.scanRoutes = fail;
  agent.databaseIntrospector = { getTableData: fail };
}

// After the agent's own listener, so its handlers are there.
agent.io.on("connection", (socket) => {
  // socket.io itself listens to "error".
  const events = socket.eventNames().filter((event) => event !== "error");
  process.send({
    events,
    registeredOtherwise: events.filter((event) =>
      socket
        .listeners(event)
        .some((listener) => listener.name !== "answerClientMessage"),
    ),
  });
});
process.send({ port: agent.httpServer.address().port });
