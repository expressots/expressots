// A command that `stop-commands.spec.ts` starts in place of git, npm or npx.
// It runs until it is told to finish or its test is over, and has a process of
// its own, as npm and the test runners do.
//
//   node stand-in.fixture.mjs <name> [arguments]
//
// Both processes keep a connection to the test (STAND_IN_PORT), which tells
// it without waiting for a time when each one runs, and when it has ended.
// With STAND_IN_STUBBORN set, neither ends when it is asked to (SIGTERM).
// With STAND_IN_EXIT_CODE set, both answer that with this exit code. On Windows
// nobody is asked, and `taskkill` gives them the exit code 1.

import { spawn } from "node:child_process";
import * as net from "node:net";
import { fileURLToPath } from "node:url";

const [, , name, ...args] = process.argv;
if (process.env.STAND_IN_STUBBORN) process.on("SIGTERM", () => undefined);
const exitCode = process.env.STAND_IN_EXIT_CODE;
if (exitCode) process.on("SIGTERM", () => process.exit(Number(exitCode)));
// A real command fails when nobody reads its output any more.
process.stdout.on("error", () => process.exit(1));

if (name !== "child") {
  spawn(process.execPath, [fileURLToPath(import.meta.url), "child", name], {
    stdio: ["ignore", "inherit", "inherit"],
  });
}

const test = net.connect(Number(process.env.STAND_IN_PORT), "127.0.0.1");
// The test is over.
test.on("error", () => process.exit());
test.on("close", () => process.exit());
test.write(`${JSON.stringify({ name, args })}\n`);
// The test says what to print before the end.
test.on("data", (text) =>
  process.stdout.write(`${text}\n`, (error) => {
    if (!error) test.end("finished\n");
  }),
);
