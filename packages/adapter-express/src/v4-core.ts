/**
 * Imported first by this package. Where `@expressots/core` is v5, or an older
 * v4, an import below it would stop with a name nobody looks for: here it is
 * EXP1012 instead. As an ES module no code runs then, and Node prints the
 * import line itself, so its comment stays on that line and says the fix.
 */
// prettier-ignore
import { EXP1012_core_is_not_v4 } from "@expressots/core"; // Fix: set "@expressots/core": "npm:@expressots/compat@^5.0.0" in package.json, "@expressots/adapter-express" and "@expressots/shared" to "^5.0.0", and install (with npm: npm install @expressots/core@npm:@expressots/compat@5).
import { FrameworkError } from "@expressots/core";

if (EXP1012_core_is_not_v4 !== false)
  throw new FrameworkError(
    "@expressots/adapter-express is ExpressoTS v4's, and @expressots/core here is not @expressots/compat 5.",
    "EXP1012",
    {
      fix: 'To stay on v4, set "@expressots/core": "npm:@expressots/compat@^5.0.0" in package.json, "@expressots/adapter-express" and "@expressots/shared" to "^5.0.0", and install (with npm: npm install @expressots/core@npm:@expressots/compat@5). To move to v5, run npx expressots upgrade.',
    },
  );
