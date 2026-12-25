/**
 * The options of createTestApp() in generated tests
 */

import * as fs from "node:fs";
import * as path from "node:path";

/** The first `@expressots/core` whose createTestApp() has `shutdown`. */
const HAS_SHUTDOWN = "4.6.1";

/**
 * With `shutdown`, cleanup() closes what the providers opened, which would
 * keep Jest open. Under an older core it does not compile, so it is left out
 * there. A project without an installed core gets it: it will install a new one.
 */
export function testAppOptions(projectRoot: string): string {
  const installed = installedCore(path.resolve(projectRoot));
  const isOlder =
    installed !== undefined &&
    installed.localeCompare(HAS_SHUTDOWN, "en", { numeric: true }) < 0;
  return isOlder
    ? "{ autoCleanup: false }"
    : `{
            autoCleanup: false,
            shutdown: true,
        }`;
}

/** The version in the nearest node_modules, which may be a workspace's. */
function installedCore(dir: string): string | undefined {
  try {
    const file = path.join(dir, "node_modules/@expressots/core/package.json");
    return String(JSON.parse(fs.readFileSync(file, "utf8")).version);
  } catch {
    const parent = path.dirname(dir);
    return parent === dir ? undefined : installedCore(parent);
  }
}
