import { config, parse } from "@expressots/shared";
import { AppFactory } from "./application-factory.js";
import { IWebServer, IWebServerPublic } from "@expressots/shared";
import { IConsoleMessage, type ShutdownOptions } from "@expressots/shared";
import { Logger } from "../provider/logger/logger.provider.js";
import {
  describeCheckFailure,
  isCheckRun,
  reportCheckResult,
} from "./check-run.js";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { exitProcess } from "../utils/exit-process.js";
import fs from "fs";
import path from "path";

// Path resolution is performed at build time by the CLI (see
// `@expressots/cli` build pipeline). At runtime, advanced users can
// opt in by importing `initializePathResolution` from `@expressots/core`
// (re-exported from src/index.ts) and calling it before `bootstrap()`.

/**
 * Common environment names used in ExpressoTS applications.
 * @public API
 */
export type EnvironmentName =
  | "development"
  | "production"
  | "staging"
  | "test"
  | "local"
  | (string & NonNullable<unknown>); // Allow custom environment names

/**
 * Mapping of environment names to their corresponding .env file names.
 *
 * @example
 * ```typescript
 * {
 *   development: ".env.dev",
 *   production: ".env.prod",
 *   staging: ".env.staging"
 * }
 * ```
 *
 * @public API
 */
export interface EnvironmentFileMap {
  /** Environment name → .env file name mapping */
  [environmentName: string]: string;
}

/**
 * Configuration for environment file loading, validation, and auto-creation.
 *
 * @layer public
 * @audience application-developers
 *
 * **Opt-in Feature**: If not provided, .env file loading is skipped entirely.
 *
 * @public API
 *
 * @example
 * ```typescript
 * // Basic usage - auto-create template
 * envFileConfig: {
 *   autoCreateTemplate: true,
 *   required: ["DATABASE_URL"]
 * }
 *
 * // Production-ready with validation
 * envFileConfig: {
 *   files: {
 *     development: ".env.dev",
 *     production: ".env.prod"
 *   },
 *   required: ["DATABASE_URL", "JWT_SECRET"],
 *   validateValues: true
 * }
 * ```
 */
export interface EnvironmentFileConfig {
  /**
   * Custom mapping of environment names to .env file names.
   *
   * @default `.env.{currentEnvironment}` (convention-based)
   *
   * **Runtime behavior:** The name mapped to `currentEnvironment` replaces `.env.{env}`, the
   * last of the files loaded: see `currentEnvironment` for the order.
   *
   * **Template creation:** If `autoCreateTemplate: true` and `files` mapping is provided,
   * templates will be created for ALL mapped environments, not just the current one.
   * This helps set up your project with all necessary .env files upfront.
   *
   * @example
   * ```typescript
   * // Runtime: When currentEnvironment="development", loads ".env.dev"
   * // Template creation: If autoCreateTemplate: true, creates BOTH .env.dev AND .env.prod
   * files: {
   *   development: ".env.dev",
   *   production: ".env.prod",
   *   staging: ".env.staging"
   * }
   * ```
   *
   * **Default behavior:** If not provided, uses convention: `.env.{currentEnvironment}`
   * - `currentEnvironment="development"` → loads `.env.development`
   * - `currentEnvironment="production"` → loads `.env.production`
   */
  files?: EnvironmentFileMap;

  /**
   * Validate that the required .env file exists.
   *
   * @default `true` locally, `false` in CI
   *
   * **Behavior:**
   * - `true`: Throws `EnvFileNotFoundError` if file is missing
   * - `false`: Silently skips missing files (logs warning)
   *
   * **With `required`:** `validateFile: false` starts without the file when `process.env` has
   * a value for every `required` variable.
   *
   * @example
   * ```typescript
   * // Strict validation (recommended for production)
   * validateFile: true
   *
   * // Lenient (allow missing files)
   * validateFile: false
   * ```
   */
  validateFile?: boolean;

  /**
   * Validate that all variables in the .env file have non-empty values.
   *
   * @default `true` in production/CI, `false` in development
   *
   * **Behavior:**
   * - `true`: Throws `EnvValidationError` if any variable is empty
   * - `false`: Allows empty values (except `required` array)
   *
   * **Note:** Variables in `required` array are always validated, regardless of this setting.
   *
   * @example
   * ```typescript
   * // Strict validation (production)
   * validateValues: true
   *
   * // Lenient (development)
   * validateValues: false
   * ```
   */
  validateValues?: boolean;

  /**
   * Auto-create template .env file if missing.
   *
   * @default `false` (opt-in behavior)
   *
   * **Important:** File creation only happens if `envFileConfig` is provided.
   * Set to `true` to enable auto-creation of template files.
   *
   * **Template creation behavior:**
   * - If `files` mapping provided: Creates templates for ALL mapped environments
   * - Otherwise: Creates template for current environment only
   *
   * **Template content:**
   * - `PORT=3000`
   * - `NODE_ENV={currentEnvironment}` (e.g., "development", "production")
   * - Required variables (from `required` array) as empty placeholders
   *
   * @example
   * ```typescript
   * // Opt-in to .env file loading and auto-creation
   * envFileConfig: {
   *   autoCreateTemplate: true  // Explicitly enable
   * }
   * ```
   */
  autoCreateTemplate?: boolean;

  /**
   * Required environment variable names that must exist and have non-empty values.
   *
   * @default `[]` (no required variables)
   *
   * **Validation behavior:**
   * - These are **always validated**, even if `validateValues` is `false`
   * - Validated from `process.env` in CI mode
   * - Validated from `process.env` in local mode too, after the .env files are loaded: with
   *   `validateFile: false` it starts without a file when every variable has a value there
   * - When auto-creating templates, these variables are added as empty placeholders
   *
   * @example
   * ```typescript
   * required: ["DATABASE_URL", "API_KEY", "JWT_SECRET"]
   * ```
   *
   * Creates template with:
   * ```
   * PORT=3000
   * NODE_ENV=development
   * DATABASE_URL=
   * API_KEY=
   * JWT_SECRET=
   * ```
   */
  required?: ReadonlyArray<string>;

  /**
   * Force CI/CD mode (auto-detected if not set).
   *
   * @default Auto-detected from `process.env.CI`, `GITHUB_ACTIONS`, etc.
   *
   * **When `true`:**
   * - Skips .env file loading
   * - Validates variables from `process.env` only
   * - Never creates template files
   * - Provides platform-specific error hints
   *
   * **Use case:** Explicitly force CI mode when auto-detection fails
   *
   * @example
   * ```typescript
   * // Explicit CI mode
   * ciMode: true
   * ```
   */
  ciMode?: boolean;

  /**
   * Skip .env file loading entirely (useful for CI/CD and containers).
   *
   * @default `false`
   *
   * **When `true`:**
   * - Only uses `process.env` variables
   * - Ignores all .env files
   * - Still validates required variables from `process.env`
   *
   * **Use cases:**
   * - Docker/Kubernetes deployments (variables from ConfigMaps/Secrets)
   * - CI/CD pipelines (variables from platform secrets)
   * - Testing with mock environment variables
   *
   * @example
   * ```typescript
   * // Containerized deployment
   * skipFileLoading: true
   * ```
   */
  skipFileLoading?: boolean;
}

/**
 * Options for {@link loadEnvSync}.
 *
 * `loadEnvSync()` is the recommended way to populate `process.env` before
 * `bootstrap()` runs. Call it in a file of its own, `src/env.ts`, and make
 * that the first import of `src/main.ts`: every file loaded after it sees the
 * values, also in a constant at its top. A call below the imports of `main.ts`
 * runs after those files, which is too late for such a constant.
 *
 * ### File-loading order (last wins)
 *
 * | Step | File | Purpose |
 * |------|------|---------|
 * | 1 | `.env` | Shared defaults (committed) |
 * | 2 | `.env.local` | Local values, `.env.{env}` beats them (gitignored) |
 * | 3 | `.env.{env}.local` | Local values for one environment, `.env.{env}` beats them |
 * | 4 | `.env.{env}` | Per-environment values (highest priority) |
 *
 * `{env}` is resolved from `process.env.NODE_ENV` (defaults to `"development"`).
 * If a `files` mapping is provided, the mapped filename replaces `.env.{env}`.
 *
 * @example
 * ```typescript
 * // 1. Zero-config (loads .env + .env.development by convention)
 * loadEnvSync();
 *
 * // 2. Custom file names per environment
 * loadEnvSync({
 *   files: {
 *     development: ".env",
 *     production: ".env.prod",
 *     staging: ".env.staging",
 *   },
 * });
 *
 * // 3. Force reload after hot-module replacement
 * loadEnvSync({ force: true });
 * ```
 *
 * @see {@link loadEnvSync} for the function itself
 * @see {@link BootstrapOptions.envFileConfig} for the bootstrap()-level alternative
 * @public
 */
export interface LoadEnvSyncOptions {
  /**
   * Map environment names to custom `.env` file paths.
   *
   * Only the entry matching the **current** `NODE_ENV` is used at runtime.
   * Unmapped environments fall back to the convention `.env.{NODE_ENV}`.
   *
   * @default undefined (convention: `.env.{NODE_ENV}`)
   *
   * @example
   * ```typescript
   * files: {
   *   development: ".env",         // NODE_ENV=development  -> loads .env
   *   production:  ".env.prod",    // NODE_ENV=production   -> loads .env.prod
   *   test:        ".env.test",    // NODE_ENV=test         -> loads .env.test
   * }
   * ```
   */
  files?: EnvironmentFileMap;

  /**
   * Reload environment files even if they were already loaded in this process.
   *
   * By default `loadEnvSync()` is a no-op after the first successful call
   * (tracked via `process.env._EXPRESSOTS_ENV_LOADED`). Set `force: true`
   * to re-read all files, useful after a hot-module replacement cycle.
   *
   * @default false
   */
  force?: boolean;
}

/**
 * Synchronously load `.env` files into `process.env`.
 *
 * Call this **before** `bootstrap()` or `defineConfig()` so that every
 * environment variable is available when the rest of the application
 * resolves configuration, binds services, or reads `Env.*` builders.
 *
 * ### How it works
 *
 * 1. Reads `process.env.NODE_ENV` (defaults to `"development"`).
 * 2. Loads files in priority order (last file wins on conflicts):
 *    `.env` → `.env.local` → `.env.{env}.local` → `.env.{env}`
 * 3. If `options.files` maps the current environment to a custom name
 *    (e.g. `{ production: ".env.prod" }`), that name replaces `.env.{env}`.
 * 4. Missing files are silently skipped.
 * 5. Sets `process.env._EXPRESSOTS_ENV_LOADED = "true"` so subsequent
 *    calls are no-ops (unless `force: true`).
 *
 * ### Important
 *
 * `NODE_ENV` must already be set in the **shell** (or inherited from
 * the process) before `loadEnvSync()` runs. The function reads
 * `process.env.NODE_ENV` to decide which file to load; it does **not**
 * derive the environment from file contents. A `NODE_ENV` in a file
 * applies only when the process was started without one.
 *
 * @param options - See {@link LoadEnvSyncOptions} for all fields.
 *
 * @example Zero-config (recommended for most apps)
 * ```typescript
 * // src/env.ts
 * import { loadEnvSync } from "@expressots/core";
 *
 * loadEnvSync();          // .env + .env.development (or .env.production, etc.)
 * ```
 * ```typescript
 * // src/main.ts
 * import "./env"; // stays first, with the empty line: loads .env before any other file
 *
 * import { bootstrap } from "@expressots/core";
 * import { App } from "./app";
 *
 * void bootstrap(App);
 * ```
 *
 * @example Custom file mapping
 * ```typescript
 * // src/env.ts
 * loadEnvSync({
 *   files: {
 *     development: ".env",
 *     production:  ".env.prod",
 *     staging:     ".env.staging",
 *   },
 * });
 * // With NODE_ENV=production  -> .env + .env.prod
 * // With NODE_ENV=development -> .env  (mapped to itself, so loaded once)
 * ```
 *
 * @example With defineConfig()
 * ```typescript
 * // src/config.ts: main.ts imports "./env" first, so the values are loaded
 * import { defineConfig, Env } from "@expressots/core";
 *
 * export const appConfig = defineConfig({
 *   server: { port: Env.port("PORT", { default: 3000 }) },
 * });
 * ```
 *
 * @example Force reload (hot-module replacement)
 * ```typescript
 * loadEnvSync({ force: true });
 * ```
 *
 * @see {@link LoadEnvSyncOptions} for option details
 * @see {@link BootstrapOptions.envFileConfig} for the bootstrap()-level alternative
 * @public
 */
export function loadEnvSync(options?: LoadEnvSyncOptions): void {
  // Skip if already loaded (unless force reload)
  if (process.env._EXPRESSOTS_ENV_LOADED === "true" && !options?.force) {
    return;
  }

  // Determine current environment
  const shellEnvironment = process.env.NODE_ENV;
  const currentEnvironment = shellEnvironment ?? "development";

  // Determine the file name for current environment
  const envFileName =
    options?.files?.[currentEnvironment] ?? `.env.${currentEnvironment}`;

  // Load optional base files first (they get overridden by environment-specific file)
  // Use override: true to ensure new values overwrite existing ones (important for hot reload)
  const optionalFiles = [".env", ".env.local", `${envFileName}.local`];
  for (const file of optionalFiles) {
    try {
      if (fs.existsSync(file)) {
        config({ path: file, override: true });
      }
    } catch {
      // Silently skip optional files
    }
  }

  // Load the environment-specific file
  if (fs.existsSync(envFileName)) {
    config({ path: envFileName, override: true });
  }

  restoreNodeEnv(shellEnvironment);

  // Mark as loaded
  process.env._EXPRESSOTS_ENV_LOADED = "true";
}

/**
 * A `NODE_ENV` the process was started with wins over one in a file.
 * Otherwise the `NODE_ENV=development` of a `.env` turns a production start
 * into a development one, Studio agent included.
 */
function restoreNodeEnv(shellEnvironment: string | undefined): void {
  if (shellEnvironment) process.env.NODE_ENV = shellEnvironment;
}

/**
 * Config object shape that can be passed directly to bootstrap().
 * This allows config objects from defineConfig() to be used directly.
 *
 * The config object must have at least the required properties (app.name, app.version,
 * app.environment, server.port), but can have additional properties (like logging,
 * server.host, etc.) which will be ignored.
 *
 * @layer public
 * @audience application-developers
 *
 * @example
 * ```typescript
 * const config = defineConfig({
 *   app: {
 *     name: Env.string("APP_NAME", { default: "My App" }),
 *     version: Env.string("APP_VERSION", { default: "1.0.0" }),
 *     environment: Env.enum("NODE_ENV", ["development", "production"])
 *   },
 *   server: {
 *     port: Env.port("PORT", { default: 3000 })
 *   },
 *   bootstrap: {
 *     envFileConfig: {
 *       autoCreateTemplate: true,
 *       files: {
 *         development: ".env.dev",
 *         production: ".env.prod"
 *       }
 *     }
 *   }
 * });
 *
 * // Pass config directly to bootstrap - extra properties are ignored!
 * bootstrap(App, config.values);
 * ```
 *
 * @public API
 */
export type BootstrapConfig = {
  /**
   * Application metadata (required).
   */
  app: {
    /** Application name */
    name: string;
    /** Application version */
    version: string;
    /** Current environment */
    environment: EnvironmentName;
  };
  /**
   * Server configuration (required).
   */
  server: {
    /** Server port */
    port: number;
    // Additional server properties are allowed but ignored
    [key: string]: unknown;
  };
  /**
   * Bootstrap-specific configuration (optional).
   */
  bootstrap?: {
    /** Environment file configuration */
    envFileConfig?: EnvironmentFileConfig;
    /** How the application stops on a signal */
    shutdown?: false | ShutdownOptions;
  };
  // Additional top-level properties are allowed but ignored
  [key: string]: unknown;
};

/**
 * Bootstrap options for application startup.
 *
 * @layer public
 * @audience application-developers
 *
 * @public API
 *
 * @example
 * ```typescript
 * // Minimal usage - uses defaults
 * bootstrap(App);
 *
 * // Custom environment and file mapping
 * bootstrap(App, {
 *   currentEnvironment: "development",
 *   envFileConfig: {
 *     files: {
 *       development: ".env.dev",
 *       production: ".env.prod"
 *     },
 *     required: ["DATABASE_URL", "API_KEY"]
 *   }
 * });
 *
 * // Custom port and app info
 * bootstrap(App, {
 *   port: 8080,
 *   appName: "My API",
 *   appVersion: "1.0.0",
 *   currentEnvironment: "production"
 * });
 * ```
 */
export interface BootstrapOptions {
  /**
   * Port to listen on.
   *
   * @default process.env.PORT ?? 3000
   * @smart-behavior
   * - Use `0` for OS-assigned port (testing)
   * - Reads PORT from .env if envFileConfig provided
   *
   * **Priority Chain**:
   * 1. options.port (highest)
   * 2. process.env.PORT
   * 3. 3000 (fallback)
   *
   * @example
   * ```typescript
   * // Explicit port
   * { port: 8080 }
   *
   * // From .env (if envFileConfig provided)
   * envFileConfig: { ... } // Reads PORT from .env
   *
   * // Testing (OS-assigned)
   * { port: 0 } // Auto-assign available port
   * ```
   */
  port?: number;

  /**
   * Override application name (defaults to `package.json` name).
   *
   * @default package.json name ?? "ExpressoTS App"
   *
   * Used in startup banner and logs.
   *
   * @example
   * ```typescript
   * { appName: "My Production API" }
   * ```
   */
  appName?: string;

  /**
   * Override application version (defaults to `package.json` version).
   *
   * @default package.json version ?? "1.0.0"
   *
   * Used in startup banner and logs.
   *
   * @example
   * ```typescript
   * { appVersion: "2.0.0" }
   * ```
   */
  appVersion?: string;

  /**
   * Current environment name (defaults to `process.env.NODE_ENV` or `"development"`).
   *
   * @default process.env.NODE_ENV ?? "development"
   *
   * **This determines the `{env}` file to load:**
   * - If `envFileConfig.files` is provided, uses the mapping
   * - Otherwise, uses convention: `.env.{currentEnvironment}`
   *
   * Up to four files are loaded, and the last one that sets a variable wins: `.env`,
   * `.env.local`, `.env.{env}.local`, `.env.{env}`. A value in a file also replaces a
   * variable already set in the environment, except `NODE_ENV`.
   *
   * @example
   * ```typescript
   * // Loads .env.development (or .env.dev if mapped)
   * currentEnvironment: "development"
   *
   * // Loads .env.production (or .env.prod if mapped)
   * currentEnvironment: "production"
   * ```
   */
  currentEnvironment?: EnvironmentName;

  /**
   * Environment file loading and validation configuration.
   *
   * **Important:** This is an opt-in feature. If not provided, .env file loading is skipped.
   * Templates can configure this to enable .env file support for their projects.
   *
   * Controls how .env files are loaded, validated, and auto-created.
   *
   * @default undefined (skips .env file loading)
   *
   * @example
   * ```typescript
   * // Opt-in to .env file loading
   * envFileConfig: {
   *   // Custom file names per environment
   *   files: {
   *     development: ".env.dev",
   *     production: ".env.prod"
   *   },
   *   // Required variables (always validated)
   *   required: ["DATABASE_URL", "API_KEY"],
   *   // Auto-create missing files (explicit opt-in)
   *   autoCreateTemplate: true
   * }
   * ```
   *
   * @see {@link EnvironmentFileConfig} for detailed configuration options
   */
  envFileConfig?: EnvironmentFileConfig;

  /**
   * How the application stops on a signal (SIGTERM, Ctrl+C). It takes no new
   * connection, finishes the requests in progress, then runs the providers'
   * `shutdown()` and `serverShutdown()`. It is the `shutdown` of v5's `serve()`.
   *
   * `timeout` is how long the requests may take, and then the hooks, in
   * milliseconds. `false` handles no signal: call `app.stop()` yourself.
   *
   * @default { timeout: 10_000 }
   *
   * @example
   * ```typescript
   * await bootstrap(App, { shutdown: { timeout: 4_000 } });
   * ```
   */
  shutdown?: false | ShutdownOptions;
}

/**
 * Result of environment loading and validation.
 * @private
 */
interface EnvironmentResult {
  loaded: Array<string>;
  validated: boolean;
  createdTemplate?: string;
  createdTemplates?: Array<string>; // Multiple templates created
  warnings: Array<string>;
  /** CI environment was detected */
  ciDetected?: boolean;
  /** Name of the detected CI platform */
  ciPlatform?: string;
}

/**
 * Cached CI environment detection result (immutable at runtime).
 * @private
 */
let _isCI: boolean | undefined;

/**
 * Cached package.json data (immutable at runtime).
 * @private
 */
let _packageCache: { name?: string; version?: string } | undefined;

/**
 * CI platform detection map for O(1) lookup.
 * @private
 */
const CI_PLATFORM_MAP: ReadonlyMap<string, string> = new Map([
  ["GITHUB_ACTIONS", "GitHub Actions"],
  ["GITLAB_CI", "GitLab CI"],
  ["JENKINS_URL", "Jenkins"],
  ["CIRCLECI", "CircleCI"],
  ["TRAVIS", "Travis CI"],
  ["BUILDKITE", "Buildkite"],
  ["AZURE_HTTP_USER_AGENT", "Azure DevOps"],
  ["BAMBOO_BUILDKEY", "Bamboo"],
  ["TEAMCITY_VERSION", "TeamCity"],
]);

/**
 * Where a CI platform keeps its variables, and how one reaches the run.
 * @private
 */
const PLATFORM_HINTS: ReadonlyMap<string, (name: string) => string> = new Map([
  [
    "GitHub Actions",
    (name: string): string =>
      `under Settings → Secrets and variables → Actions, and pass each to the step in the workflow file: env: ${name}: \${{ secrets.${name} }}`,
  ],
  [
    "GitLab CI",
    (name: string): string =>
      `under Settings → CI/CD → Variables ($${name} in .gitlab-ci.yml)`,
  ],
  [
    "Jenkins",
    (name: string): string =>
      `under Manage Jenkins → Credentials (env.${name} in the pipeline)`,
  ],
]);

/**
 * Detect if running in CI/CD environment.
 * Result is cached since CI environment doesn't change at runtime.
 *
 * @returns True if running in CI/CD
 * @private
 * @performance Cached result for O(1) subsequent calls
 */
function isCIEnvironment(): boolean {
  if (_isCI === undefined) {
    _isCI = !!(
      process.env.CI || // Generic CI flag
      process.env.GITHUB_ACTIONS || // GitHub Actions
      process.env.GITLAB_CI || // GitLab CI
      process.env.JENKINS_URL || // Jenkins
      process.env.CIRCLECI || // CircleCI
      process.env.TRAVIS || // Travis CI
      process.env.BUILDKITE || // Buildkite
      process.env.AZURE_HTTP_USER_AGENT || // Azure DevOps
      process.env.BAMBOO_BUILDKEY || // Bamboo
      process.env.TEAMCITY_VERSION // TeamCity
    );
  }
  return _isCI;
}

/**
 * Detect CI/CD platform name using optimized Map lookup.
 *
 * @returns Platform name or "CI Platform"
 * @private
 * @performance O(n) where n is number of platforms (typically 9), but uses Map for efficient iteration
 */
function detectCIPlatform(): string {
  for (const [envKey, platformName] of CI_PLATFORM_MAP) {
    if (process.env[envKey]) {
      return platformName;
    }
  }
  return "CI Platform";
}

/**
 * The file the application needs is not there. Names it, the variables that
 * have no value without it, and the way out for an application that has no
 * file on purpose.
 * @private
 */
class EnvFileNotFoundError extends FrameworkError {
  constructor(
    fileName: string,
    environment: string,
    /** Files of other environments that are missing too. */
    others: ReadonlyArray<string>,
    missing: ReadonlyArray<string>,
  ) {
    const template = [
      "PORT=3000",
      `NODE_ENV=${environment}`,
      ...missing
        .filter((key) => key !== "PORT" && key !== "NODE_ENV")
        .map((key) => `${key}=<value>`),
    ].join(", ");
    super(
      others.length > 0
        ? `Missing required environment files: ${[`${fileName} (for ${environment})`, ...others].join(", ")}`
        : `Missing required environment file: ${fileName}`,
      "EXP4008",
      {
        requestedBy: "bootstrap() (envFileConfig)",
        why:
          `The environment is "${environment}", so the start needs ${fileName}.` +
          (missing.length > 0
            ? ` Required and without a value: ${missing.join(", ")}.`
            : ""),
        fix:
          `create ${fileName} with one line for each of ${template}` +
          (others.length > 0
            ? ", or set autoCreateTemplate: true to write a template of every file"
            : "") +
          ". No file on purpose (container, platform variables)? Set validateFile: false in envFileConfig: `required` is then checked in process.env.",
      },
    );
    this.name = "EnvFileNotFoundError";
  }
}

/**
 * Required variables have no value where no .env file is read: in CI, or
 * with `skipFileLoading`.
 * @private
 */
class CIEnvValidationError extends FrameworkError {
  constructor(missing: ReadonlyArray<string>, environment: string) {
    const names = missing.join(", ");
    const hint = PLATFORM_HINTS.get(detectCIPlatform());
    super(
      `CI/CD Environment Validation Failed. Missing values in process.env: ${names}`,
      "EXP4008",
      {
        requestedBy: `bootstrap() (envFileConfig.required, environment "${environment}")`,
        why: "No .env.{environment} file is read in CI, or with ciMode or skipFileLoading. An empty value counts as missing, and names are case-sensitive.",
        fix: hint
          ? `add ${names} ${hint(missing[0])}.`
          : `set ${names} where the application is started, or in the secrets of the CI/CD platform.`,
      },
    );
    this.name = "CIEnvValidationError";
  }
}

/**
 * Variables have no value after the .env files were read.
 * @private
 */
class EnvValidationError extends FrameworkError {
  constructor(
    missing: ReadonlyArray<string>,
    fileName: string,
    fileExists: boolean,
    /** The option that asked for the values. */
    option: "required" | "validateValues",
  ) {
    const lines = missing.map((key) => `${key}=<value>`).join(", ");
    super(
      `Environment validation failed. Missing values in ${fileExists ? fileName : `process.env (there is no ${fileName})`}: ${missing.join(", ")}`,
      "EXP4008",
      {
        requestedBy: `bootstrap() (envFileConfig.${option})`,
        why:
          "An empty value counts as missing" +
          (fileExists
            ? `, and a line in ${fileName} replaces a value set outside it.`
            : "."),
        fix: fileExists
          ? `add values to ${fileName}: ${lines}.`
          : `set them where the application is started, or create ${fileName} with ${lines}.`,
      },
    );
    this.name = "EnvValidationError";
  }
}

/**
 * Create environment file template.
 * @param fileName - File name to create
 * @param environment - Environment name (e.g., "development", "production")
 * @param required - Required variable names
 * @private
 */
async function createEnvTemplate(
  fileName: string,
  environment: string,
  required?: ReadonlyArray<string>,
): Promise<void> {
  const commonVars = [
    "PORT=3000",
    `NODE_ENV=${environment}`,
    "# Add your environment variables below",
  ];

  const requiredVars = required?.map((key) => `${key}=`) || [];
  const template = [...commonVars, ...requiredVars].join("\n");

  await fs.promises.writeFile(fileName, template, "utf-8");
}

/**
 * Validate environment variables from process.env.
 * @param required - Required variable names
 * @returns Validation result
 * @private
 */
function validateEnvVariablesFromProcessEnv(required: ReadonlyArray<string>): {
  valid: boolean;
  missing: Array<string>;
} {
  const missing: Array<string> = [];

  for (const key of required) {
    const value = process.env[key];
    if (!value || value.trim() === "") {
      missing.push(key);
    }
  }

  return {
    valid: missing.length === 0,
    missing,
  };
}

/**
 * Validate environment variables from file.
 * @param fileName - Environment file name (the file exists)
 * @param required - Required variable names (if empty, validates all in file)
 * @returns Validation result
 * @private
 */
function validateEnvVariablesFromFile(
  fileName: string,
  required?: ReadonlyArray<string>,
): { valid: boolean; missing: Array<string> } {
  const missing: Array<string> = [];

  try {
    const fileContent = fs.readFileSync(fileName, "utf-8");
    const parsed = parse(fileContent);

    if (required && required.length > 0) {
      // Validate only required variables
      for (const key of required) {
        const value = process.env[key];
        if (!value || value.trim() === "") {
          missing.push(key);
        }
      }
    } else {
      // Validate all variables in file
      for (const key of Object.keys(parsed)) {
        const value = process.env[key];
        if (!value || value.trim() === "") {
          missing.push(key);
        }
      }
    }
  } catch (error) {
    // File exists but couldn't be parsed
    throw new Error(`Failed to parse ${fileName}: ${error}`);
  }

  return {
    valid: missing.length === 0,
    missing,
  };
}

/**
 * Load and validate environment files with smart defaults.
 *
 * **Important:** This function only runs if `envFileConfig` is explicitly provided.
 * If `envFileConfig` is `undefined`, .env file loading is skipped entirely.
 *
 * @param currentEnvironment - Current environment name (e.g., "development", "production")
 * @param envFileConfig - Environment file configuration from BootstrapOptions.envFileConfig
 * @returns Environment loading result
 * @private
 */
async function loadAndValidateEnvironment(
  currentEnvironment: string,
  envFileConfig?: EnvironmentFileConfig,
): Promise<EnvironmentResult> {
  const result: EnvironmentResult = {
    loaded: [],
    validated: false,
    warnings: [],
  };

  // 🎯 OPT-OUT: If envFileConfig is not provided, skip .env file loading entirely
  // Templates can opt-in by providing envFileConfig in their bootstrap calls
  if (!envFileConfig) {
    result.validated = true;
    process.env._EXPRESSOTS_ENV_LOADED = "true";
    return result;
  }

  const isCI = envFileConfig.ciMode ?? isCIEnvironment();
  const skipFileLoading = envFileConfig.skipFileLoading ?? false;

  // 🎯 CI/CD: Skip file loading, use process.env directly
  if (isCI || skipFileLoading) {
    if (isCI) {
      // Store CI info for logging after banner is displayed
      result.ciDetected = true;
      result.ciPlatform = detectCIPlatform();
    }

    // Support .env.vault in CI/CD
    if (process.env.DOTENV_KEY) {
      try {
        config({ path: ".env.vault" });
        result.loaded.push(".env.vault (encrypted)");
      } catch (error) {
        result.warnings.push(`Warning: Could not load .env.vault: ${error}`);
      }
    }

    // Validate required variables from process.env
    const validateValues = envFileConfig.validateValues ?? true; // Always validate in CI
    const required = (envFileConfig.required || []) as Array<string>;

    if (validateValues || required.length > 0) {
      const validationResult = validateEnvVariablesFromProcessEnv(required);
      if (!validationResult.valid) {
        throw new CIEnvValidationError(
          validationResult.missing,
          currentEnvironment,
        );
      }
    }

    result.validated = true;
    process.env._EXPRESSOTS_ENV_LOADED = "true";
    return result;
  }

  // 🎯 Local Development: Load from files
  const shellEnvironment = process.env.NODE_ENV;
  const validateFile = envFileConfig.validateFile ?? true;
  const validateValues =
    envFileConfig.validateValues ?? currentEnvironment === "production";
  // Only auto-create if explicitly enabled (default: false - opt-in behavior)
  const autoCreate = envFileConfig.autoCreateTemplate ?? false;

  // 🎯 STEP 1: Create templates for all mapped environments (if autoCreate is enabled)
  // If files mapping is provided, create templates for ALL mapped environments
  // This helps users set up their project with all necessary .env files
  if (autoCreate && envFileConfig.files) {
    const createdTemplates: Array<string> = [];
    for (const [envName, fileName] of Object.entries(envFileConfig.files)) {
      if (!fs.existsSync(fileName)) {
        await createEnvTemplate(fileName, envName, envFileConfig.required);
        createdTemplates.push(fileName);
        // Load the newly created file
        config({ path: fileName });
        result.loaded.push(fileName);
      }
    }
    if (createdTemplates.length > 0) {
      result.createdTemplates = createdTemplates;
      result.createdTemplate = createdTemplates[0]; // For backward compatibility
    }
  }

  // 🎯 STEP 2: Determine and load the file for the current environment
  // It is loaded last, after the optional files below, so its values win
  const envFileName =
    envFileConfig.files?.[currentEnvironment] ?? `.env.${currentEnvironment}`;

  // Load optional files silently (override: true so later files win)
  const optionalFiles = [".env", ".env.local", `${envFileName}.local`];
  for (const file of optionalFiles) {
    try {
      config({ path: file, override: true });
      result.loaded.push(file);
    } catch {
      // Silently skip optional files
    }
  }

  // 🎯 STEP 3: Handle the required file for current environment
  const requiredFileExists = fs.existsSync(envFileName);

  if (!requiredFileExists) {
    if (autoCreate) {
      // Auto-create template file with correct environment value
      // This handles the case where files mapping wasn't provided but autoCreate is true
      await createEnvTemplate(
        envFileName,
        currentEnvironment,
        envFileConfig.required,
      );
      if (!result.createdTemplates) {
        result.createdTemplates = [];
      }
      result.createdTemplates.push(envFileName);
      result.createdTemplate = envFileName;
      // Reload the newly created file
      config({ path: envFileName });
      result.loaded.push(envFileName);
    } else if (validateFile) {
      const others = Object.entries(envFileConfig.files ?? {})
        .filter(([, file]) => file !== envFileName && !fs.existsSync(file))
        .map(([envName, file]) => `${file} (for ${envName})`);
      throw new EnvFileNotFoundError(
        envFileName,
        currentEnvironment,
        others,
        validateEnvVariablesFromProcessEnv(envFileConfig.required ?? [])
          .missing,
      );
    } else {
      result.warnings.push(`⚠️  ${envFileName} not found (optional)`);
    }
  } else {
    // Load the environment-specific file (highest priority, overrides all previous)
    config({ path: envFileName, override: true });
    result.loaded.push(envFileName);
  }

  restoreNodeEnv(shellEnvironment);

  // Validate variables have values
  if (
    validateValues ||
    (envFileConfig.required && envFileConfig.required.length > 0)
  ) {
    // Without the file (`validateFile: false`), the values come from process.env
    const fileExists = fs.existsSync(envFileName);
    const validationResult = fileExists
      ? validateEnvVariablesFromFile(envFileName, envFileConfig.required)
      : validateEnvVariablesFromProcessEnv(envFileConfig.required ?? []);
    if (!validationResult.valid) {
      throw new EnvValidationError(
        validationResult.missing,
        envFileName,
        fileExists,
        envFileConfig.required?.length ? "required" : "validateValues",
      );
    }
  }

  result.validated = true;
  process.env._EXPRESSOTS_ENV_LOADED = "true";

  return result;
}

/**
 * Determine port with priority: options.port > process.env.PORT > 3000
 * @param options - Bootstrap options
 * @returns Port number
 * @private
 */
function determinePort(options?: BootstrapOptions): number {
  // Priority: options.port > process.env.PORT > 3000
  if (options?.port !== undefined) {
    return options.port;
  }

  const envPort = process.env.PORT;
  if (envPort) {
    const port = parseInt(envPort, 10);
    if (isNaN(port)) {
      throw new Error(`Invalid PORT in .env: "${envPort}". Must be a number.`);
    }
    return port;
  }

  return 3000; // Default
}

/**
 * Read package.json to get app name and version.
 * Result is cached since package.json doesn't change at runtime.
 *
 * @returns Package.json data
 * @private
 * @performance Cached result for O(1) subsequent calls after first read
 */
async function readPackageJson(): Promise<{ name?: string; version?: string }> {
  if (_packageCache !== undefined) {
    return _packageCache;
  }

  try {
    const packagePath = path.resolve(process.cwd(), "package.json");
    const packageContent = await fs.promises.readFile(packagePath, "utf-8");
    const pkg = JSON.parse(packageContent);
    _packageCache = {
      name: pkg.name,
      version: pkg.version,
    };
    return _packageCache;
  } catch (error) {
    // Package.json not found or invalid - cache empty result
    _packageCache = {};
    return _packageCache;
  }
}

/**
 * Type guard to check if argument is BootstrapConfig.
 * Detects config objects by checking for the required structure.
 * @internal
 */
function isBootstrapConfig(
  arg: BootstrapOptions | BootstrapConfig | undefined,
): arg is BootstrapConfig {
  if (!arg || typeof arg !== "object") return false;

  // Check if it has BootstrapOptions properties (direct options)
  if ("appName" in arg || "port" in arg || "currentEnvironment" in arg) {
    // If it has BootstrapOptions properties but NOT config structure, it's BootstrapOptions
    if (!("app" in arg && "server" in arg)) {
      return false;
    }
  }

  // Check for config structure
  return (
    "app" in arg &&
    "server" in arg &&
    typeof arg.app === "object" &&
    arg.app !== null &&
    typeof arg.server === "object" &&
    arg.server !== null &&
    "name" in arg.app &&
    "version" in arg.app &&
    "environment" in arg.app &&
    "port" in arg.server
  );
}

/**
 * Transform BootstrapConfig to BootstrapOptions.
 * @internal
 */
function transformConfigToOptions(config: BootstrapConfig): BootstrapOptions {
  return {
    appName: config.app.name,
    appVersion: config.app.version,
    port: config.server.port,
    currentEnvironment: config.app.environment,
    envFileConfig: config.bootstrap?.envFileConfig,
    shutdown: config.bootstrap?.shutdown,
  };
}

/**
 * Print what the adapter held back since `startLogBuffering()`. A start that
 * works does so itself, once the application is built. One that fails earlier,
 * in a field initializer for example, would leave everything printed from then
 * on unseen, the error included.
 *
 * Both methods are private in the adapter, and every 4.x version has them.
 * Another adapter may have neither.
 * @private
 */
function releaseOutput(AppClass: unknown): void {
  const adapter = AppClass as {
    stopBuffering?: () => void;
    flushBufferedLogs?: () => void;
  } | null;
  adapter?.stopBuffering?.();
  adapter?.flushBufferedLogs?.();
}

/**
 * Log why the start failed, and in a check run end it: the failure is the
 * answer the run was started for. It is recorded, and the process stops with
 * the status a tool reads, instead of leaving the caller to print the same
 * error again as an unhandled rejection.
 * @private
 */
function reportBootstrapFailure(error: unknown): void {
  new Logger().error(
    `Bootstrap failed: ${error instanceof Error ? error.message : String(error)}`,
    "bootstrap",
  );
  if (isCheckRun()) {
    reportCheckResult({ ok: false, error: describeCheckFailure(error) });
    exitProcess(1);
  }
}

/**
 * Start the application with explicit options.
 *
 * Use this overload when you need to control the port, app metadata,
 * environment selection, or `.env` file loading/validation.
 *
 * @param AppClass - Your class that extends `AppExpress`.
 * @param options  - See {@link BootstrapOptions} for every field.
 * @returns The running server instance.
 *
 * @example Port + environment + validation
 * ```typescript
 * await bootstrap(App, {
 *   port: 4000,
 *   appName: "My API",
 *   currentEnvironment: "production",
 *   envFileConfig: {
 *     files: { production: ".env.prod" },
 *     required: ["DATABASE_URL", "JWT_SECRET"],
 *     validateValues: true,
 *   },
 * });
 * ```
 *
 * @example Dynamic port for testing
 * ```typescript
 * const server = await bootstrap(App, { port: 0 });
 * const port = await server.getPort();
 * ```
 *
 * @example Container / CI (no file I/O)
 * ```typescript
 * await bootstrap(App, {
 *   envFileConfig: {
 *     skipFileLoading: true,
 *     required: ["DATABASE_URL"],
 *   },
 * });
 * ```
 *
 * @public
 */
export async function bootstrap(
  AppClass: new () => IWebServer,
  options: BootstrapOptions,
): Promise<IWebServerPublic>;

/**
 * Start the application with a type-safe config object from `defineConfig()`.
 *
 * Pass the resolved config directly; `bootstrap()` extracts `app`, `server`,
 * and `bootstrap.envFileConfig` automatically.
 *
 * @param AppClass - Your class that extends `AppExpress`.
 * @param config   - Object returned by `defineConfig().values` (or matching
 *                   the {@link BootstrapConfig} shape).
 * @returns The running server instance.
 *
 * @example
 * ```typescript
 * import { appConfig } from "./config";
 *
 * await bootstrap(App, appConfig.values);
 * // appConfig.values has { app, server, bootstrap } from defineConfig()
 * ```
 *
 * @public
 */
export async function bootstrap(
  AppClass: new () => IWebServer,
  config: BootstrapConfig,
): Promise<IWebServerPublic>;

/**
 * Start the application with zero configuration.
 *
 * - Listens on `process.env.PORT` or **3000**.
 * - Reads `appName` and `appVersion` from `package.json`.
 * - Does **not** load any `.env` files (opt-in via {@link BootstrapOptions.envFileConfig}
 *   or by calling {@link loadEnvSync} before this).
 * - Sets up graceful shutdown on `SIGINT` / `SIGTERM`.
 *
 * @param AppClass - Your class that extends `AppExpress`.
 * @returns The running server instance.
 *
 * @example
 * ```typescript
 * import "./env"; // optional, first: a file that calls loadEnvSync()
 *
 * import { bootstrap } from "@expressots/core";
 * import { App } from "./app";
 *
 * await bootstrap(App);    // starts on PORT from .env or 3000
 * ```
 *
 * @public
 */
export async function bootstrap(
  AppClass: new () => IWebServer,
): Promise<IWebServerPublic>;

/** @internal Implementation overload. */
export async function bootstrap(
  AppClass: new () => IWebServer,
  optionsOrConfig?: BootstrapOptions | BootstrapConfig,
): Promise<IWebServerPublic> {
  // Note: bootstrap() does NOT resolve path aliases. In dev, tsx resolves
  // tsconfig `paths` natively; in production, `expressots build` rewrites
  // aliases to relative paths in the emitted output. Advanced setups can
  // opt in to runtime resolution by calling `initializePathResolution()`
  // before bootstrap() (exported from @expressots/core).

  // STEP 0: Load .env files FIRST (before config resolution)
  // This ensures config reads from .env files when it resolves
  let currentEnvironment: string;
  let envResult: EnvironmentResult;
  let options: BootstrapOptions | undefined;

  try {
    if (isBootstrapConfig(optionsOrConfig)) {
      // Determine environment: Use NODE_ENV first, then fallback to config
      // We load .env files first to minimize impact of config resolution
      currentEnvironment = process.env.NODE_ENV ?? "development";

      // Load .env files BEFORE config resolution (envFileConfig is static)
      envResult = await loadAndValidateEnvironment(
        currentEnvironment,
        optionsOrConfig.bootstrap?.envFileConfig,
      );

      // Now transform config (it will read from loaded .env files)
      // This may trigger config resolution, but .env files are already loaded
      options = transformConfigToOptions(optionsOrConfig);
    } else {
      // BootstrapOptions - no config to resolve
      currentEnvironment =
        optionsOrConfig?.currentEnvironment ??
        process.env.NODE_ENV ??
        "development";

      // Load .env files
      envResult = await loadAndValidateEnvironment(
        currentEnvironment,
        optionsOrConfig?.envFileConfig,
      );
      options = optionsOrConfig;
    }
  } catch (error) {
    // A caller that catches the rejection may print nothing.
    reportBootstrapFailure(error);
    throw error;
  }

  try {
    // Show helpful feedback
    if (envResult.createdTemplates && envResult.createdTemplates.length > 0) {
      if (envResult.createdTemplates.length === 1) {
        console.log(
          `✨ Created ${envResult.createdTemplates[0]} template file`,
        );
      } else {
        console.log(
          `✨ Created ${envResult.createdTemplates.length} template files:`,
        );
        envResult.createdTemplates.forEach((file) =>
          console.log(`   • ${file}`),
        );
      }
    } else if (envResult.createdTemplate) {
      console.log(`✨ Created ${envResult.createdTemplate} template file`);
    }
    if (envResult.warnings.length > 0) {
      envResult.warnings.forEach((w) => console.warn(w));
    }

    // STEP 3: Determine port with priority (PORT now available from .env)
    const port = determinePort(options);

    // STEP 4: Read package.json for app info
    const pkg = await readPackageJson();

    // STEP 5: Create app instance
    // App's globalConfiguration() will run in constructor
    // initEnvironment() can skip if .env already loaded
    //
    // Activate log buffering BEFORE constructing the app so any logs the
    // application emits during construction (e.g. inside `globalConfiguration()`
    // or `configureServices()`) are captured and replayed in the right order
    // after the startup banner. AppClass extends AppExpress for the standard
    // adapter, so the static method is inherited; we duck-type to avoid a
    // hard dependency on adapter-express from core.
    const appClassWithBuffering = AppClass as unknown as {
      startLogBuffering?: () => void;
    };
    if (typeof appClassWithBuffering.startLogBuffering === "function") {
      appClassWithBuffering.startLogBuffering();
    }

    const app = await AppFactory.create(AppClass);

    // Set environment on app instance (for this.environment access)
    (app as unknown as { environment: string }).environment =
      currentEnvironment;

    // STEP 6: Prepare app info
    // Note: API versions will be auto-detected in displayStartupBanner()
    // where controllers are already registered and accessible
    const appInfo: IConsoleMessage = {
      appName: options?.appName ?? pkg.name ?? "ExpressoTS App",
      appVersion: options?.appVersion ?? pkg.version ?? "1.0.0",
    };

    // STEP 8: Add CI detection info to appInfo (logged after banner, before middleware)
    if (envResult.ciDetected) {
      appInfo.ciDetection = {
        detected: true,
        platform: envResult.ciPlatform,
      };
    }

    // STEP 9: Listen (supports port 0 for auto-assign)
    // Banner will be displayed inside listen() callback with correct port
    // CI detection will be logged after banner, before middleware logs
    // Graceful shutdown handlers are already set up in AppExpress.listen()
    const webServer = await (options?.shutdown === undefined
      ? app.listen(port, appInfo)
      : app.listen(port, appInfo, { shutdown: options.shutdown }));

    return webServer;
  } catch (error) {
    releaseOutput(AppClass);
    reportBootstrapFailure(error);
    throw error;
  }
}
