/* eslint-disable @typescript-eslint/no-explicit-any */
import { pathToFileURL } from "node:url";
import { appRequire } from "../../utils/node-require.js";
import { Logger } from "../logger/logger.provider.js";

/**
 * Import a module from the absolute path it resolved to.
 *
 * `import()` of the path is tried first, and is all that is needed in an
 * application running on Linux or macOS. Two places refuse it:
 *
 * - Windows, where an absolute path is not a valid import specifier
 *   (`C:\...` reads as a URL with the scheme `c:`). The import is tried
 *   again as a file URL.
 * - Jest, which does not let the code it runs call `import()` unless Node
 *   was started with `--experimental-vm-modules`. The module is loaded
 *   with `require` instead.
 *
 * @param file - Absolute path of the module.
 * @param load - How to import a specifier; replaced in tests.
 * @param requireFile - How to `require` a file; replaced in tests.
 * @internal
 */
export async function importResolvedFile(
  file: string,
  load: (specifier: string) => Promise<any> = (specifier) => import(specifier),
  requireFile: (file: string) => any = (target) => appRequire()(target),
): Promise<any> {
  try {
    return await load(file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === "ERR_UNSUPPORTED_ESM_URL_SCHEME") {
      return load(pathToFileURL(file).href);
    }
    if (code === "ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING_FLAG") {
      return requireFile(file);
    }
    throw error;
  }
}

/**
 * Load an optional package from the application's working directory.
 *
 * Returns `undefined`, with a warning that says why, when the package is
 * not installed or fails to load.
 *
 * @param packageName - Name of the package to load.
 * @param options - Arguments for the package's factory, when what it
 *   exports is a function.
 * @returns The package, or what its factory returned.
 */
export async function packageResolver(
  packageName: string,
  ...options: Array<any>
): Promise<any> {
  const logger: Logger = new Logger();

  let file: string;
  try {
    // `appRequire` works in both builds of this package. A bare `require`
    // exists only in the CJS one: with it, the ESM build reported every
    // package as not installed.
    file = appRequire().resolve(packageName);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    logger.warn(
      code === "MODULE_NOT_FOUND"
        ? `Package [${packageName}] not installed. Please install it using your package manager.`
        : `Package [${packageName}] could not be resolved: ${describe(error)}`,
      "package-resolver",
    );
    return undefined;
  }

  try {
    const packageResolved = await importResolvedFile(file);

    if (typeof packageResolved === "function") {
      return packageResolved(...options);
    }

    if (
      packageResolved.default &&
      typeof packageResolved.default === "function"
    ) {
      return packageResolved.default(...options);
    }
    return packageResolved;
  } catch (error) {
    // Installed, so "not installed" would send the reader the wrong way.
    logger.warn(
      `Package [${packageName}] is installed but could not be loaded: ${describe(error)}`,
      "package-resolver",
    );
    return undefined;
  }
}

/** First line of an error's message. */
function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\n")[0];
}
