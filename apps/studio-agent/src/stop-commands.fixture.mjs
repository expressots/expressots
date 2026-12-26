// The application that `stop-commands.spec.ts` starts: it runs a fix or a
// coverage run, and ends in one of several ways while that still runs.
//
//   node stop-commands.fixture.mjs <runners> <fix | coverage> <stand-in>
//
// <runners> is the file that the spec compiles the agent's runners to.

import { pathToFileURL } from "node:url";

const [, , runners, kind, standIn] = process.argv;
const { runFix, runCoverageCommand } = await import(
  pathToFileURL(runners).href
);

const stopping = new AbortController();
const cwd = process.cwd();
const ignore = () => undefined;
void (kind === "fix"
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
    ));

process.on("message", (how) => {
  if (how === "exit") process.exit(0);
  // Nothing but the command could hold the application open now.
  process.disconnect();
  stopping.abort();
});
