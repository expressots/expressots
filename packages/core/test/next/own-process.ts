// A server in a process of its own, on the built package, and requests to it
// written piece by piece.

import { spawn, type ChildProcess } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";
import {
  execFileSync,
  within,
} from "../../../../scripts/test-support/child-process";

export const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** The package's folder, where scripts run. */
const cwd = join(__dirname, "../..");

/** Run a CommonJS script to its end, and give what it printed. */
export const runApart = (script: string): string =>
  execFileSync(process.execPath, ["-e", script], {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
  });

export interface OwnServer {
  child: ChildProcess;
  port: number;
}

/**
 * Starts the server once.
 *
 * @param script - CommonJS, run in the package's folder. It makes a promise
 *   of the server and names it `serving`.
 */
export function ownServer(script: string): {
  running(): Promise<OwnServer>;
  stop(): void;
} {
  let server: OwnServer | undefined;
  return {
    async running() {
      if (server && server.child.exitCode === null) return server;
      const child = spawn(
        process.execPath,
        [
          "-e",
          `${script}\nserving.then((server) => process.send(server.address().port));`,
        ],
        {
          cwd,
          stdio: ["ignore", "ignore", "pipe", "ipc"],
        },
      );
      let printed = "";
      child.stderr?.on("data", (chunk) => (printed += String(chunk)));
      const port = await within(
        child,
        15_000,
        new Promise<number>((resolve, reject) => {
          child.once("message", (given) => resolve(given as number));
          child.once("exit", () =>
            reject(new Error(`The server did not start.\n${printed}`)),
          );
        }),
      );
      return (server = { child, port });
    },
    stop: () => void server?.child.kill("SIGKILL"),
  };
}

/** Send pieces 20 ms apart, hang up after them if asked to, and give the answer. */
export const send = (
  port: number,
  pieces: ReadonlyArray<string>,
  hangUp = false,
): Promise<string> =>
  new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1");
    let answer = "";
    socket.setTimeout(2000, () => socket.destroy());
    socket.on("data", (chunk) => (answer += String(chunk)));
    // Its answer is what counts where the server closes before all is sent.
    socket.on("error", () => undefined);
    socket.on("close", () => resolve(answer));
    socket.on("connect", async () => {
      for (const [index, piece] of pieces.entries()) {
        if (index > 0) await wait(20);
        if (!socket.destroyed) socket.write(piece);
      }
      if (hangUp) setTimeout(() => socket.destroy(), 20);
    });
  });

/** A request's head, such as `POST /users`, and more header lines. */
export const head = (target: string, ...more: Array<string>): string =>
  [
    `${target} HTTP/1.1`,
    "Host: a.test",
    "Connection: close",
    "Content-Type: application/json",
    ...more,
    "\r\n",
  ].join("\r\n");
