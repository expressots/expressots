/** Find a file that a Studio client names, inside the project folder only. */

import * as fs from "node:fs";
import * as path from "node:path";
import { UnreadableMessage } from "../client-messages.js";

/**
 * Whether a path is inside a folder. On Windows, a path on another drive is
 * not: `relative()` gives it back whole.
 *
 * @param paths - The rules of the platform. Only a test gives others.
 */
export function isInside(
  folder: string,
  file: string,
  paths: Pick<
    typeof path,
    "relative" | "isAbsolute" | "resolve" | "sep"
  > = path,
): boolean {
  const relative = paths.relative(folder, paths.resolve(folder, file));
  return (
    !paths.isAbsolute(relative) &&
    relative !== ".." &&
    !relative.startsWith(`..${paths.sep}`)
  );
}

/**
 * The real path of a file of the project. After links are followed it has to
 * be inside the project folder, which may be a link itself.
 *
 * @param asked - The path as a Studio client gave it, from `folder` on.
 * @throws UnreadableMessage - That it is outside, or that it cannot be read.
 *   It names the path as it was asked for, and never the real one.
 */
export function projectFile(asked: string, folder: string): string {
  const named = JSON.stringify(asked);
  const outside = `${named} is outside the project folder. Only a file inside it is read.`;
  let file: string;
  let inside: boolean;
  try {
    file = fs.realpathSync(path.resolve(folder, asked));
    inside = isInside(fs.realpathSync(folder), file);
    // Reading a named pipe would wait for somebody to write to it.
    if (inside && !fs.statSync(file).isFile()) throw new Error("Not a file");
  } catch {
    // The same answer for a path outside, whether there is a file or not.
    throw new UnreadableMessage(
      isInside(folder, asked) ? `${named} cannot be read.` : outside,
    );
  }
  if (!inside) throw new UnreadableMessage(outside);
  return file;
}
