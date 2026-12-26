// The application that `stop-commands.spec.ts` starts: it runs a fix or a
// coverage run, and ends in one of several ways while that still runs.
//
//   node stop-commands.fixture.mjs <runners> <fix | coverage> <stand-in>
//     [<listener> <before | after>]
//
// <runners> is the file that the spec compiles the agent's runners to.
// [listener] is what the application does on a signal, see `listeners`. It is
// added `before` the command starts, or while it runs, on the message "listen".

import * as fs from "node:fs";
import { pathToFileURL } from "node:url";

const [, , runners, kind, standIn, listener, when] = process.argv;

const SIGNALS = ["SIGINT", "SIGTERM"];
const START_LISTENER = Symbol("start");
// Not before the listeners have returned: until then, a second signal can find
// nobody who listens.
const wentOn = () => setImmediate(() => process.send("went on"));
const listeners = {
  // As signal-exit: somebody else who listens ends the process.
  alone() {
    const onSignal = (name) => {
      if (process.listeners(name).length > 1) return;
      process.off(name, onSignal);
      fs.writeFileSync("cleaned-up", name);
      process.kill(process.pid, name);
    };
    for (const name of SIGNALS) process.on(name, onSignal);
  },
  // As adapter-express while it starts: it steps aside for somebody else.
  start() {
    const onSignal = (name) => {
      if (process.listeners(name).every((one) => one[START_LISTENER])) {
        setImmediate(() => process.exit(3));
      } else process.off(name, onSignal);
    };
    onSignal[START_LISTENER] = true;
    for (const name of SIGNALS) process.prependListener(name, onSignal);
  },
  // It handles one signal, and goes on.
  once() {
    process.prependOnceListener("SIGINT", wentOn);
  },
  // It handles each signal, and goes on.
  always() {
    process.on("SIGINT", wentOn);
  },
};
const count = () =>
  ["exit", "newListener", "SIGHUP", ...SIGNALS].map((name) =>
    process.listenerCount(name),
  );
if (when === "before") listeners[listener]();
const { runFix, runCoverageCommand } = await import(
  pathToFileURL(runners).href
);

const stopping = new AbortController();
const cwd = process.cwd();
const ignore = () => undefined;
// Node 20 listens for "exit" itself until this module is evaluated.
let before;
const evaluated = new Promise((resolve) => setImmediate(resolve));
const run = evaluated.then(() => {
  before = count();
  return kind === "fix"
    ? runFix(
        { cwd, kind: "install", package: "left-pad", version: "1.0.0" },
        ignore,
        stopping.signal,
      )
    : runCoverageCommand(
        {
          cwd,
          cmd: process.execPath,
          args: [standIn, "npx"],
          pretty: "",
          shell: false,
        },
        ignore,
        stopping.signal,
      );
});

process.on("message", (how) => {
  if (how === "listen") {
    listeners[listener]();
    return process.send("listening");
  }
  if (how === "count") {
    return void run.then(() => process.send({ before, after: count() }));
  }
  if (how === "exit") process.exit(0);
  // Nothing but the command could hold the application open now.
  process.disconnect();
  stopping.abort();
});
