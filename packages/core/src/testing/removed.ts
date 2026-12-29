import { removedFromCore, type RemovedFromCore } from "../removed.js";

/**
 * v4's Jest matchers, which every v4 test setup starts with.
 * @deprecated Not in v5, whose `test.request` checks the answers itself. To stay on v4, set `"@expressots/core": "npm:@expressots/compat@^5.0.0"` in `package.json`, and the adapter and shared to `^5.0.0`, and install (with npm: `npm install @expressots/core@npm:@expressots/compat@5`).
 */
export function setupExpressoTSMatchers(
  this: RemovedFromCore<"setupExpressoTSMatchers()">,
): never {
  throw removedFromCore("setupExpressoTSMatchers()");
}
