/** Keep the paths that a client names inside the project folder. */

import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Whether a path is a folder or inside it, by their text alone. On Windows, a
 * path on another drive is not: `relative()` gives it back whole.
 *
 * @param paths - The rules of the platform. Only a test gives others.
 */
export function isInside(
  folder: string,
  file: string,
  paths: Pick<typeof path, "relative" | "isAbsolute" | "sep"> = path,
): boolean {
  const relative = paths.relative(folder, file);
  return (
    !paths.isAbsolute(relative) &&
    relative !== ".." &&
    !relative.startsWith(`..${paths.sep}`)
  );
}

/**
 * The path behind every link. What does not exist yet is added to its nearest
 * existing parent, and a link to nothing leads to where a write would create
 * the file.
 */
function realPath(file: string): string {
  try {
    return fs.realpathSync.native(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const parent = path.dirname(file);
  if (parent === file) return file;
  const realParent = realPath(parent);

  let target: string;
  try {
    target = fs.readlinkSync(file);
  } catch {
    return path.join(realParent, path.basename(file));
  }
  return realPath(path.resolve(realParent, target));
}

/**
 * The real path of `asked` in the project. Use what it returns, and not
 * `asked`, to read or write.
 *
 * @throws Error - The path is outside the project, or a link leads there.
 */
export function resolveInProject(projectRoot: string, asked: string): string {
  const root = path.resolve(projectRoot);
  const realRoot = realPath(root);
  const file = path.resolve(root, asked);
  // Checked first, so that nothing outside the project is even looked up.
  if (!isInside(root, file) && !isInside(realRoot, file)) {
    throw new Error(
      `'${asked}' is outside the project root (${root}). Name a path inside it.`,
    );
  }
  const realFile = realPath(file);
  if (!isInside(realRoot, realFile)) {
    throw new Error(
      `'${asked}' leads through a link to a place outside the project root (${root}). Name a file that is inside it.`,
    );
  }
  return realFile;
}

/** Whether `resolveInProject()` takes the path. */
export function isInProject(projectRoot: string, asked: string): boolean {
  try {
    resolveInProject(projectRoot, asked);
    return true;
  } catch {
    return false;
  }
}
