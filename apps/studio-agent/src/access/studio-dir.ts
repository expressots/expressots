/**
 * Keeps the agent's working directory out of version control.
 *
 * `.studio/` holds the request recording database and other local state.
 * Projects created before this safeguard do not list it in their own
 * `.gitignore`, so the agent drops one inside the directory itself.
 */

import * as fs from "node:fs";
import * as path from "node:path";

/** Directory name the safeguard applies to. */
export const STUDIO_DIR_NAME = ".studio";

/**
 * Write `<dir>/.gitignore` ignoring everything, when `dir` is a `.studio`
 * directory and has no `.gitignore` yet.
 *
 * Restricted to that name on purpose: `dbPath` is configurable, and
 * dropping an ignore-all file into an arbitrary directory (a project
 * root, say) would hide real work from git. Best-effort; never throws.
 */
export function ensureStudioDirIgnored(dir: string): void {
  try {
    if (path.basename(path.resolve(dir)) !== STUDIO_DIR_NAME) return;
    const file = path.join(dir, ".gitignore");
    if (fs.existsSync(file)) return;
    fs.writeFileSync(
      file,
      "# Local Studio state; may contain recorded requests.\n*\n",
      "utf-8",
    );
  } catch {
    // Read-only filesystem or a race with another process: not worth failing over.
  }
}
