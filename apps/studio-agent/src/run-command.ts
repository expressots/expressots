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
  /** `null` when it did not end by itself, also if it then gave a code. */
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
    let limitPassed = false;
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
      limitPassed = true;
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
    // `taskkill` gives a process the code 1, and one that is asked to end may
    // choose its own. Neither says how the command went.
    child.on("close", (code) => settle({ code: limitPassed ? null : code }));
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
    const group = groups.get(pid);
    if (group) group.next = "SIGKILL";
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

interface Group {
  child: ChildProcess;
  /** The signal that it gets next. */
  next: "SIGTERM" | "SIGKILL";
}
/** The groups that run, by the process id of their leader. */
const groups = new Map<number, Group>();
const SIGNALS: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
/** Marks the listener, also that of a second copy of this module. */
const OURS = Symbol.for("expressots.studio-agent.signal-listener");

function endWithApplication(child: ChildProcess): void {
  const { pid } = child;
  if (pid === undefined || process.platform === "win32") return;
  const first = groups.size === 0;
  groups.set(pid, { child, next: "SIGTERM" });
  if (first) {
    process.on("exit", endGroups);
    for (const name of SIGNALS) listenFirst(name);
    process.on("newListener", onNewListener);
  }
  child.once("close", () => {
    // One that was asked to end is followed by `endTree`.
    if (groups.get(pid)?.next === "SIGTERM") forget(pid);
  });
}

function forget(pid: number): void {
  if (!groups.delete(pid) || groups.size > 0) return;
  process.off("exit", endGroups);
  process.off("newListener", onNewListener);
  for (const name of SIGNALS) process.off(name, onSignal);
}

function endGroups(): void {
  for (const [pid, { next }] of groups) signalGroup(pid, next);
}

/**
 * Put `onSignal` first in the row, so that it is gone before anybody counts
 * the listeners, and sees one of `once()` before that is called and gone.
 */
function listenFirst(name: NodeJS.Signals): void {
  if (groups.size === 0 || process.listeners(name)[0] === onSignal) return;
  process.off(name, onSignal);
  process.prependListener(name, onSignal);
}

/** Somebody may put a listener before ours: go before it again. */
function onNewListener(name: string | symbol, listener: object): void {
  // Two copies of this module would otherwise overtake each other for ever.
  if (OURS in listener || !SIGNALS.includes(name as NodeJS.Signals)) return;
  process.nextTick(listenFirst, name as NodeJS.Signals);
}

/**
 * End the commands on a signal, as Ctrl+C in the terminal would, and leave
 * the application to its own listeners. Some of them, as signal-exit's, end
 * the process only when they are alone, so this one is gone while they run.
 * Without any, the signal ends the application, as without us.
 */
const onSignal = Object.assign(
  (name: NodeJS.Signals): void => {
    process.off(name, onSignal);
    for (const [pid, { child, next }] of groups) {
      if (next === "SIGTERM") endTree(child, GRACE_MS);
      else signalGroup(pid, next);
    }
    if (process.listenerCount(name) === 0) process.kill(process.pid, name);
    // The application goes on. The next signal is for the commands too.
    process.nextTick(listenFirst, name);
  },
  { [OURS]: true },
);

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
