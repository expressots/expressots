/**
 * ExpressoTS v4 Upload Configuration Registry
 *
 * Keeps what `Middleware.upload()` was given. `@FileUpload()` takes the `limits`
 * from here, at the request, and nothing else in v4: 5.0 will use the
 * `destination` too.
 *
 * There is one configuration for the process. With several applications in one
 * process, as in tests, the last call to `Middleware.upload()` sets the limits of
 * all of them; `clearGlobalUploadConfig()` removes them.
 *
 * @module upload-registry
 * @public API
 */

import type { UploadConfig } from "./middleware-config.js";

/**
 * Global upload configuration storage.
 * @internal
 */
let globalUploadConfig: UploadConfig | null = null;

/**
 * Set the global upload configuration.
 * Called by Middleware.upload() when configuring uploads globally.
 *
 * @param config - Upload configuration
 * @public API
 */
export function setGlobalUploadConfig(config: UploadConfig): void {
  globalUploadConfig = config;
}

/**
 * Get the global upload configuration.
 * `@FileUpload()` takes its `limits`.
 *
 * @returns The global upload config or null if not set
 * @public API
 */
export function getGlobalUploadConfig(): UploadConfig | null {
  return globalUploadConfig;
}

/**
 * Check if global upload configuration is set.
 *
 * @returns True if global config exists
 * @public API
 */
export function hasGlobalUploadConfig(): boolean {
  return globalUploadConfig !== null;
}

/**
 * Clear the global upload configuration.
 * Mainly for testing purposes.
 *
 * @internal
 */
export function clearGlobalUploadConfig(): void {
  globalUploadConfig = null;
}

/**
 * Merge upload configurations.
 * Local config takes precedence over global config.
 *
 * @param global - Global configuration (defaults)
 * @param local - Local configuration (overrides)
 * @returns Merged configuration
 * @public API
 */
export function mergeUploadConfigs(
  global: UploadConfig | null,
  local?: Partial<UploadConfig>,
): UploadConfig {
  if (!global && !local) {
    return {};
  }

  if (!global) {
    return local as UploadConfig;
  }

  if (!local) {
    return global;
  }

  // Deep merge limits
  const mergedLimits =
    global.limits || local.limits
      ? {
          ...global.limits,
          ...local.limits,
        }
      : undefined;

  return {
    ...global,
    ...local,
    limits: mergedLimits,
  };
}
