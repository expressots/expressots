/**
 * Start a program with a list of arguments and no shell, so that a path, a
 * name or a version stays one argument, whatever characters it has. Also: stop
 * what was started, and write a path for a person who does use a shell.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * The file to start for a program, and the arguments that come first.
 *
 * On Windows npm and pnpm are .cmd files, which only a shell can start. All
 * they do is start node with a script, so that is done here directly: npm's
 * script is installed next to node, and pnpm passes its own file (a script, or
 * pnpm.exe) in npm_execpath to a script of package.json. yarn and bun are
 * searched on PATH. git and gh are .exe files.
 */
export function programFile(
  program,
  {
    platform = process.platform,
    node = process.execPath,
    execpath = process.env.npm_execpath ?? "",
    searchPath = process.env.PATH ?? "",
  } = {},
) {
  if (platform !== "win32") return [program];
  if (program === "npm")
    return [
      node,
      path.join(path.dirname(node), "node_modules/npm/bin/npm-cli.js"),
    ];
  if (program === "pnpm") {
    if (!/pnpm[^\\/]*$/i.test(execpath))
      throw new Error(
        "On Windows this script finds pnpm only when pnpm starts it: pnpm try-v5, pnpm pack:local or pnpm release",
      );
    return /\.[cm]?js$/i.test(execpath) ? [node, execpath] : [execpath];
  }
  if (program === "yarn" || program === "bun")
    return findOnPath(program, searchPath, node);
  return [program];
}

/**
 * A program that is an .exe file, or a .cmd file that starts one file next to
 * it with all arguments: `"%~dp0\node_modules\yarn\bin\yarn.js" %*`. npm, pnpm,
 * corepack and yarn's installer all write that line.
 */
function findOnPath(program, searchPath, node) {
  for (const dir of searchPath.split(path.delimiter).filter(Boolean)) {
    const exe = path.join(dir, `${program}.exe`);
    if (fs.existsSync(exe)) return [exe];
    const cmd = path.join(dir, `${program}.cmd`);
    if (!fs.existsSync(cmd)) continue;
    const [, target] =
      fs.readFileSync(cmd, "utf8").match(/"%(?:~dp0|dp0%)\\([^"]+)"\s+%\*/) ??
      [];
    if (!target) continue;
    const file = path.join(dir, ...target.split("\\"));
    return /\.[cm]?js$/i.test(file) ? [node, file] : [file];
  }
  throw new Error(
    `On Windows no ${program} on PATH starts without a shell. Install it: npm install --global ${program}`,
  );
}

/**
 * Node stops a program that writes more than this. Its default is 1 MiB, and
 * the logs of `pnpm test` have more. Only what is written takes memory.
 */
const MAX_OUTPUT = 64 * 2 ** 20;

/** `execFileSync` for a program by name. Throws when the program fails. */
export function exec(program, args, options) {
  const [file, ...first] = programFile(program);
  return execFileSync(file, [...first, ...args], {
    maxBuffer: MAX_OUTPUT,
    ...options,
  });
}

/**
 * Why a program has no exit status: Node did not start it, or stopped it
 * (ENOENT, ENOBUFS, ETIMEDOUT), or a signal ended it. Its output does not say
 * so. Undefined when the program itself failed.
 */
export function stoppedBy(error) {
  if (error.status != null) return undefined;
  if (error.code) return `${error.code}: ${error.message}`;
  return error.signal ? `ended by ${error.signal}` : undefined;
}

/** For the report: one line that says what failed, and the last lines. */
export function failure(error) {
  const output = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim();
  const lines = (output || error.message).split("\n").slice(-15);
  return { detail: stoppedBy(error) ?? lines[0], tail: lines.join("\n") };
}

/**
 * Stop a process that was spawned with `detached`, and all it started. Returns
 * why it could not be stopped, or undefined.
 */
export function stopTree(
  child,
  { platform = process.platform, run = exec } = {},
) {
  if (platform !== "win32") {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // Already gone.
    }
    return undefined;
  }
  // Windows gives the id of a process that ended to another one.
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return undefined;
  try {
    run("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      encoding: "utf8",
      stdio: "pipe",
    });
    return undefined;
  } catch (error) {
    // 128: there is no such process, it ended just now.
    if (error.status === 128) return undefined;
    return `${error.stderr ?? ""}`.trim().replace(/\s+/g, " ") || error.message;
  }
}

/**
 * A path as one word of a command that a person copies: for sh, bash and zsh,
 * and on Windows for PowerShell. A `*` has to stay outside of the quotes.
 */
export function quotePath(file, platform = process.platform) {
  const quoted =
    platform === "win32"
      ? file.replace(/[$`]/g, "`$&")
      : file.replace(/[$`"\\]/g, "\\$&");
  return `"${quoted}"`;
}
