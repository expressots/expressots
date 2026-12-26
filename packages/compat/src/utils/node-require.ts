/**
 * Cross-runtime synchronous `require()`.
 *
 * This package ships a CJS build and an ESM build compiled from the same
 * source, and only one of them has a `require` in scope. Optional peer
 * dependencies (class-validator, zod and the like) still have to be loaded
 * synchronously and only when present, so both builds need a working
 * `require`.
 *
 * Two anchors are used, in this order:
 *
 * 1. This package. In the CJS build that is the module's own `require`.
 *    In the ESM build there is none, so one is created at the place this
 *    package resolves to from the application, which lists it as
 *    `@expressots/core` or under its own name. `import.meta.url` would be
 *    the direct way to do that, but it cannot appear in source that also
 *    compiles to CJS, and it cannot be reached through `eval` either:
 *    `import.meta` is only valid in module code, and `eval` code is not.
 * 2. The application's working directory, for a package the application
 *    installed that is not reachable from this package's own location (a
 *    strict package-manager layout does not hoist it).
 *
 * Used for: optional peer-dependency lookups and a handful of sync loads
 * inside the framework. For everything else, prefer a static `import`.
 */
import { createRequire } from "node:module";
import * as path from "node:path";

let moduleRequire: NodeRequire | undefined;

/**
 * A `require` that resolves from the application's working directory.
 *
 * Works in both builds, because it does not depend on a `require` being
 * in scope. Not cached: the working directory can change.
 *
 * @internal
 */
export function appRequire(): NodeRequire {
  // Anchored at a file in the directory, which need not exist. Not at the
  // directory with a trailing slash: Node accepts that, but Jest's own
  // `createRequire` takes the parent of whatever it is given, and would
  // resolve from one level too high.
  return createRequire(path.join(process.cwd(), "index.js"));
}

/**
 * This package's own `require` in the CJS build, `null` in the ESM build.
 *
 * `typeof require` is the only way to test for `require` without a
 * ReferenceError when it is absent. The bare identifier is hidden inside
 * `eval` so this file also compiles in ESM scope.
 */
function cjsRequire(): NodeRequire | null {
  try {
    return eval(
      "typeof require !== 'undefined' ? require : null",
    ) as NodeRequire | null;
  } catch {
    return null;
  }
}

/**
 * The `require` anchored at this package, or `undefined` when there is
 * none (ESM build, with this package not resolvable from the working
 * directory). Only a found one is remembered, so a later call can still
 * succeed.
 */
function resolveModuleRequire(): NodeRequire | undefined {
  if (moduleRequire) return moduleRequire;

  const cjs = cjsRequire();
  if (cjs) {
    moduleRequire = cjs;
    return moduleRequire;
  }

  // ESM build: anchor a require at this package's own location. `/di` tells
  // it from v5, which is @expressots/core where no alias says otherwise.
  for (const name of ["@expressots/core", "@expressots/compat"]) {
    try {
      moduleRequire = createRequire(appRequire().resolve(`${name}/di`));
      break;
    } catch {
      // Left unset: the caller falls back to the working directory.
    }
  }
  return moduleRequire;
}

function isModuleNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === "MODULE_NOT_FOUND";
}

/**
 * Whether the application has a package, seen from its working directory.
 * Also true for a package that is there and cannot be loaded, such as one
 * that exports nothing to `require`: loading it says what is wrong.
 *
 * @internal
 */
export function isInstalled(packageName: string): boolean {
  try {
    appRequire().resolve(packageName);
    return true;
  } catch (error) {
    return !isModuleNotFound(error);
  }
}

/**
 * Load a package that {@link isInstalled} found. The CJS build looks from
 * this package, as it always did; the ESM build from the working directory.
 *
 * @throws Whatever the package throws while it loads.
 * @internal
 */
export function requireInstalled(packageName: string): unknown {
  return (cjsRequire() ?? appRequire())(packageName);
}

/**
 * Synchronously load a module by specifier, working in both CJS and ESM
 * compiled outputs.
 *
 * @example
 *   const cv = nodeRequire("class-validator");
 *
 * @throws Whatever the underlying require throws (typically
 *   `MODULE_NOT_FOUND` for a missing optional peer; callers should catch).
 */
export function nodeRequire<T = unknown>(specifier: string): T {
  const own = resolveModuleRequire();
  if (own) {
    try {
      return own(specifier) as T;
    } catch (error) {
      if (!isModuleNotFound(error)) throw error;
    }
  }
  return appRequire()(specifier) as T;
}
