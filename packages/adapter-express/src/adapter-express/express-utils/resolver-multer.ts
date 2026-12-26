/* eslint-disable @typescript-eslint/no-explicit-any */
import { Logger } from "@expressots/core";
import { appRequire, isInstalled } from "./app-require.js";

/**
 * Resolve package from the current working directory.
 * @param packageName
 * @param options
 * @returns
 */
export function packageResolver(packageName: string): any {
  const logger: Logger = new Logger();

  try {
    const packageResolved = appRequire()(packageName);

    if (typeof packageResolved === "function") {
      return packageResolved;
    }

    if (packageResolved.default && typeof packageResolved.default === "function") {
      return packageResolved.default;
    }
    return packageResolved;
  } catch (error) {
    logger.warn(
      isInstalled(packageName)
        ? `Package [${packageName}] is installed, but could not be loaded: ${error}`
        : `Package [${packageName}] not installed. Please install it using your package manager.`,
      "package-resolver",
    );
  }
}
