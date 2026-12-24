/** Read the committed OpenAPI document that a Studio client names. */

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
 * Read a JSON file of the project. The path comes from a Studio client, so
 * only a file inside the project folder is read, also after links are
 * followed.
 *
 * @throws UnreadableMessage - Which of the rules it breaks, or that it cannot
 *   be read, or is not JSON. It names the path as it was asked for, and
 *   nothing of the content.
 */
export function readCommittedSpec(
  asked: string,
  folder: string = process.cwd(),
): Record<string, unknown> {
  const named = JSON.stringify(asked);
  const refuseOutside = (from: string, file: string): void => {
    if (isInside(from, file)) return;
    throw new UnreadableMessage(
      `${named} is outside the project folder. Only a file inside it is read.`,
    );
  };
  refuseOutside(folder, asked);

  let text: string;
  try {
    const file = fs.realpathSync(path.resolve(folder, asked));
    refuseOutside(fs.realpathSync(folder), file);
    // Reading a named pipe would wait for somebody to write to it.
    if (!fs.statSync(file).isFile()) throw new Error("Not a file");
    text = fs.readFileSync(file, "utf-8");
  } catch (error) {
    if (error instanceof UnreadableMessage) throw error;
    throw new UnreadableMessage(`${named} cannot be read.`);
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new UnreadableMessage(`${named} is not JSON.`);
  }
}
