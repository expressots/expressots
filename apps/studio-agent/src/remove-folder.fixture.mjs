// For the specs. Not TypeScript: the build would put it into the package.

import { rm } from "node:fs/promises";

/**
 * Delete a folder in which a process runs, or has just ended. Windows refuses
 * that (EBUSY) while a process has the folder as its working directory, and can
 * hold on to the files for a moment after it. The delete is tried again for a
 * few seconds, and fails when the folder is still in use then.
 *
 * @param {string} folder
 * @returns {Promise<void>}
 */
export function removeFolder(folder) {
  return rm(folder, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 100,
  });
}
