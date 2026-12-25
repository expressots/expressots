/** Read the committed OpenAPI document that a Studio client names. */

import * as fs from "node:fs";
import { projectFile } from "../access/project-file.js";
import { UnreadableMessage } from "../client-messages.js";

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
  const file = projectFile(asked, folder);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf-8");
  } catch {
    throw new UnreadableMessage(`${named} cannot be read.`);
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new UnreadableMessage(`${named} is not JSON.`);
  }
}
