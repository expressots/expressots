/**
 * The commands that the agent starts: git, npm and the project's test runner.
 *
 * Each one runs up to a time limit and ends together with the agent, with all
 * the processes it started itself. A command that must not be cut short
 * ({@link Command.finishes}) goes on alone instead.
 */

import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/** How long a command that was asked to end gets for it. */
const GRACE_MS = 1000;
/** The same for one that `finishes`: npm then puts back what it changed. */
const FINISHES_GRACE_MS = 10_000;
/** How long the caller waits for the last output after the time limit. */
const LAST_OUTPUT_MS = 250;
/** How often the output of a command that `finishes` is read. */
const READ_EVERY_MS = 100;

/** What to run, and until when. */
export interface Command {
  cmd: string;
  args: string[];
  cwd: string;
  shell: boolean;
  limitMs: number;
  /** Aborted when the agent stops. Nothing starts after that. */
  signal?: AbortSignal;
  /**
   * For a command that changes the project: when the agent stops, it runs to
   * its end, also after the application's, and does not hold that open.
   */
  finishes?: boolean;
  onStdout: (chunk: Buffer) => void;
  onStderr: (chunk: Buffer) => void;
}

/** How a command ended. */
export interface CommandEnd {
  /** `null` when it did not end by itself. */
  code: number | null;
  /** Why it could not be started. */
  error?: Error;
}

/**
 * Run a command. Never rejects, and passes on no output after it resolved, or
 * after the agent stopped.
 */
export function runCommand(command: Command): Promise<CommandEnd> {
  const { signal, finishes = false } = command;
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve({ code: null });

    let files: OutputFiles | undefined;
    let child: ChildProcess;
    try {
      files = finishes ? new OutputFiles(command) : undefined;
      child = spawn(command.cmd, command.args, {
        cwd: command.cwd,
        shell: command.shell,
        env: process.env,
        // Not on Windows: a detached process gets a window of its own there,
        // and `taskkill` finds the processes without it. One that finishes
        // needs it there too: Windows ends the others with the application.
        detached: finishes || process.platform !== "win32",
        stdio: files ? ["ignore", ...files.forChild] : "pipe",
      });
    } catch (error) {
      files?.close();
      return resolve({ code: null, error: error as Error });
    }
    files?.started();
    if (!finishes) endWithApplication(child);

    let settled = false;
    const settle = (end: CommandEnd): void => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      signal?.removeEventListener("abort", onStop);
      files?.close();
      resolve(end);
    };
    const onStop = (): void => {
      if (!finishes) {
        endTree(child, GRACE_MS);
        return settle({ code: null });
      }
      files?.close();
      limit.unref();
      letGo(child);
    };
    const limit = setTimeout(() => {
      const grace = endTree(child, finishes ? FINISHES_GRACE_MS : GRACE_MS);
      if (finishes) grace?.unref();
      setTimeout(() => settle({ code: null }), LAST_OUTPUT_MS);
    }, command.limitMs);
    signal?.addEventListener("abort", onStop);

    child.stdout?.on("data", (chunk: Buffer) => {
      if (!settled) command.onStdout(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (!settled) command.onStderr(chunk);
    });
    child.on("error", (error) => settle({ code: null, error }));
    child.on("close", (code) => settle({ code }));
  });
}

/**
 * Ask a command and all it started to end, and end what is left after
 * `graceMs`. Windows cannot ask a console program: there they end at once.
 *
 * @returns The timer of the grace, which holds the application open.
 */
function endTree(
  child: ChildProcess,
  graceMs: number,
): NodeJS.Timeout | undefined {
  const { pid } = child;
  if (pid === undefined) return undefined;

  const windows = process.platform === "win32";
  if (windows) {
    // The id of a process that has ended may belong to another by now.
    if (child.exitCode !== null || child.signalCode !== null) return undefined;
    // By its full path: Windows looks into the current folder first.
    const taskkill = path.join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "taskkill.exe",
    );
    const args = ["/pid", String(pid), "/T", "/F"];
    spawn(taskkill, args, { stdio: "ignore", windowsHide: true })
      .on("error", () => child.kill())
      .unref();
  } else {
    signalGroup(pid, "SIGTERM");
    if (groups.has(pid)) groups.set(pid, "SIGKILL");
  }

  const grace = setTimeout(() => {
    if (!windows) signalGroup(pid, "SIGKILL");
    forget(pid);
    letGo(child);
  }, graceMs);
  child.once("close", () => {
    // What it started may still run, with its output closed.
    if (!windows && signalGroup(pid, 0)) return;
    clearTimeout(grace);
    forget(pid);
  });
  return grace;
}

/** Let the application end while this process runs. */
function letGo(child: ChildProcess): void {
  child.unref();
  for (const stream of [child.stdin, child.stdout, child.stderr]) {
    (stream as { unref?: () => void } | null)?.unref?.();
  }
}

/** @returns Whether a process of the group was there. `0` only asks. */
function signalGroup(pid: number, name: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, name);
    return true;
  } catch {
    return false;
  }
}

// Outside Windows a command leads a process group of its own, so that one
// signal reaches all of it. Ctrl+C in the terminal then no longer does, and
// neither does an application that ends without stopping the agent. While
// commands run, these listeners make up for that.

/** The groups that run, by their leader, and the signal each gets next. */
const groups = new Map<number, "SIGTERM" | "SIGKILL">();
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

function endWithApplication(child: ChildProcess): void {
  const { pid } = child;
  if (pid === undefined || process.platform === "win32") return;
  if (groups.size === 0) {
    process.on("exit", endGroups);
    // First in the row, so that it sees a listener that is there `once`.
    for (const name of SIGNALS) process.prependListener(name, onSignal);
  }
  groups.set(pid, "SIGTERM");
  child.once("close", () => {
    // One that was asked to end is followed by `endTree`.
    if (groups.get(pid) === "SIGTERM") forget(pid);
  });
}

function forget(pid: number): void {
  if (!groups.delete(pid) || groups.size > 0) return;
  process.off("exit", endGroups);
  for (const name of SIGNALS) process.off(name, onSignal);
}

function endGroups(): void {
  for (const [pid, name] of groups) signalGroup(pid, name);
}

/** A signal that nobody else listens to ends the application, as without us. */
function onSignal(name: NodeJS.Signals): void {
  if (process.listenerCount(name) > 1) return;
  endGroups();
  for (const pid of [...groups.keys()]) forget(pid);
  process.kill(process.pid, name);
}

/**
 * The output of a command that `finishes`, through files. A pipe would break
 * with the end of the application, and the command with its next line.
 */
class OutputFiles {
  private readonly dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-fix-"));
  private readonly stdout = this.open("stdout");
  private readonly stderr = this.open("stderr");
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  readonly forChild = [this.stdout.write, this.stderr.write];

  constructor(private readonly command: Command) {}

  private open(name: string): { write: number; read: number; at: number } {
    const file = path.join(this.dir, name);
    return {
      write: fs.openSync(file, "a", 0o600),
      read: fs.openSync(file, "r"),
      at: 0,
    };
  }

  /** The command has the files now: read what it writes. */
  started(): void {
    this.closeForChild();
    this.timer = setInterval(() => this.read(), READ_EVERY_MS);
  }

  /** Read the rest, unless the agent stopped, and nothing after it. */
  close(): void {
    if (this.closed) return;
    if (this.timer) {
      clearInterval(this.timer);
      if (!this.command.signal?.aborted) this.read();
    } else {
      this.closeForChild();
    }
    this.closed = true;
    fs.closeSync(this.stdout.read);
    fs.closeSync(this.stderr.read);
    this.remove();
  }

  private closeForChild(): void {
    fs.closeSync(this.stdout.write);
    fs.closeSync(this.stderr.write);
    // Open files stay readable without their names. Where Windows refuses
    // this, `close()` does it.
    this.remove();
  }

  private remove(): void {
    try {
      fs.rmSync(this.dir, { recursive: true, force: true });
    } catch {
      // Still in use: it stays in the folder for temporary files.
    }
  }

  private read(): void {
    const chunk = Buffer.allocUnsafe(64 * 1024);
    for (const [file, pass] of [
      [this.stdout, this.command.onStdout],
      [this.stderr, this.command.onStderr],
    ] as const) {
      for (;;) {
        const size = fs.readSync(file.read, chunk, 0, chunk.length, file.at);
        if (size === 0) break;
        file.at += size;
        pass(chunk.subarray(0, size));
      }
    }
  }
}
