/**
 * Compile-time tombstones for the names every v4 application imports from
 * `@expressots/core`. With 5.0 that package is v5, and v4's API is
 * `@expressots/compat`, which a v4 project installs under core's name. A
 * project that forgets to would read only "has no exported member": these
 * name the lines to change instead, in the compiler's error and, for a call
 * that compiled anyway, in the error it throws.
 *
 * Only names nearly every v4 application starts with belong here: one of
 * them is enough to show the line. They are pure, so a Worker that does not
 * import them does not carry them.
 */

import { FrameworkError } from "./diagnostics/framework-error.js";

const FIX =
  'To stay on v4, set "@expressots/core": "npm:@expressots/compat@^5.0.0" in package.json, "@expressots/adapter-express" and "@expressots/shared" to "^5.0.0", and install (with npm: npm install @expressots/core@npm:@expressots/compat@5). To move to v5, run npx expressots upgrade.';

/** What the compiler shows where a v4 name is used. It escapes double quotes. */
export type RemovedFromCore<Name extends string> =
  `${Name} is v4's. To stay on v4, set '@expressots/core': 'npm:@expressots/compat@^5.0.0' in package.json, '@expressots/adapter-express' and '@expressots/shared' to '^5.0.0', and install (with npm: npm install @expressots/core@npm:@expressots/compat@5). To move to v5, run npx expressots upgrade.`;

/** The error a v4 name throws at run time. @internal */
export function removedFromCore(name: string): FrameworkError {
  return new FrameworkError(
    `${name} is ExpressoTS v4's, and this is @expressots/core 5.`,
    "EXP1012",
    { fix: FIX },
  );
}

/**
 * v4's `bootstrap()`.
 * @deprecated Not in v5. To stay on v4, set `"@expressots/core": "npm:@expressots/compat@^5.0.0"` in `package.json`, and the adapter and shared to `^5.0.0`, and install (with npm: `npm install @expressots/core@npm:@expressots/compat@5`).
 */
export function bootstrap(
  this: RemovedFromCore<"bootstrap()">,
  ...args: Array<unknown>
): never;
export function bootstrap(): never {
  throw removedFromCore("bootstrap()");
}

/**
 * v4's `CreateModule()`.
 * @deprecated Not in v5, which has `createModule()`. To stay on v4, set `"@expressots/core": "npm:@expressots/compat@^5.0.0"` in `package.json`, and the adapter and shared to `^5.0.0`, and install (with npm: `npm install @expressots/core@npm:@expressots/compat@5`).
 */
export function CreateModule(
  this: RemovedFromCore<"CreateModule()">,
  ...args: Array<unknown>
): never;
export function CreateModule(): never {
  throw removedFromCore("CreateModule()");
}

/**
 * v4's `loadEnvSync()`.
 * @deprecated Not in v5, which has `defineEnv()`. To stay on v4, set `"@expressots/core": "npm:@expressots/compat@^5.0.0"` in `package.json`, and the adapter and shared to `^5.0.0`, and install (with npm: `npm install @expressots/core@npm:@expressots/compat@5`).
 */
export function loadEnvSync(
  this: RemovedFromCore<"loadEnvSync()">,
  ...args: Array<unknown>
): never;
export function loadEnvSync(): never {
  throw removedFromCore("loadEnvSync()");
}

/**
 * v4's `AppContainer`, which most applications use as a type only.
 * @deprecated Not in v5. To stay on v4, set `"@expressots/core": "npm:@expressots/compat@^5.0.0"` in `package.json`, and the adapter and shared to `^5.0.0`, and install (with npm: `npm install @expressots/core@npm:@expressots/compat@5`).
 */
export type AppContainer = RemovedFromCore<"AppContainer">;
/** @deprecated Not in v5: see the type of the same name. */
export const AppContainer: new (
  removed: RemovedFromCore<"AppContainer">,
) => never = function AppContainer(): never {
  throw removedFromCore("AppContainer");
} as unknown as new (removed: RemovedFromCore<"AppContainer">) => never;
