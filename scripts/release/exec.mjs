/**
 * Start a program with a list of arguments and no shell, so that a path, a
 * name or a version stays one argument, whatever characters it has.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

/**
 * The file to start for a program, and the arguments that come first.
 *
 * On Windows npm and pnpm are .cmd files, which only a shell can start. All
 * they do is start node with a script, so that is done here directly: npm's
 * script is installed next to node, and `pnpm release` passes pnpm's own file
 * in npm_execpath (a script, or pnpm.exe). git and gh are .exe files.
 */
export function programFile(
  program,
  {
    platform = process.platform,
    node = process.execPath,
    execpath = process.env.npm_execpath ?? "",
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
        "On Windows the release finds pnpm only when pnpm starts it: pnpm release",
      );
    return /\.[cm]?js$/i.test(execpath) ? [node, execpath] : [execpath];
  }
  return [program];
}

/** `execFileSync` for a program by name. Throws when the program fails. */
export function exec(program, args, options) {
  const [file, ...first] = programFile(program);
  return execFileSync(file, [...first, ...args], options);
}
