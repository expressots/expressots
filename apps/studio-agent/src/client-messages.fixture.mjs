// The process that `client-messages.spec.ts` starts: an application with a
// real agent, whose engines are replaced so that no `npm`, scan or test runs.
//
//   node client-messages.fixture.mjs <agent> [failing | paused]
//
// The agent is the file that the spec compiles it to. The process works in
// a directory of its own, which the spec removes afterwards.
// With `failing`, whatever the agent asks for its answers fails, with an
// error that quotes a credential. With `paused`, it does not record at first.

import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const [, , agentFile, mode] = process.argv;
const failing = mode === "failing";
const fail = async () => {
  throw new Error('Unexpected token in "authorization: s3cret-credential"');
};
const failNow = () => {
  throw new Error('Unexpected token in "authorization: s3cret-credential"');
};

const { StudioAgent, SecurityEngine, CoverageEngine } = await import(
  pathToFileURL(agentFile).href
);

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
  dbPath: path.resolve("studio.db"),
  enableRecording: mode !== "paused",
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
  agent.rescan = fail;
  agent.databaseIntrospector = { getTableData: fail };
}

// A scan fails while the test keeps this file.
const scan = agent.scanner.scan.bind(agent.scanner);
agent.scanner.scan = () =>
  fs.existsSync("scan-fails")
    ? Promise.reject(new Error(`cannot read ${path.resolve("s3cret.ts")}`))
    : scan();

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
