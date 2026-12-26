import { createRequire } from "node:module";
import { join } from "node:path";

/**
 * A `require` that looks from the application's working directory. It works in
 * the ESM build too, where no `require` is defined. Core has the same one, not
 * exported: this package must run with a core that is older than itself.
 */
export function appRequire(): NodeRequire {
  return createRequire(join(process.cwd(), "index.js"));
}

/** Whether the application has a package, also one that cannot be loaded. */
export function isInstalled(packageName: string): boolean {
  try {
    appRequire().resolve(packageName);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND";
  }
}
