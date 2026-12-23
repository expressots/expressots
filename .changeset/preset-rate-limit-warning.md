---
"@expressots/core": patch
---

A development warning, `EXP4010`, says when the overrides of a middleware preset drop its rate limit. `applyPreset("api", { security: { cors: {...} } })` replaces the preset's `security` as a whole, so the limit of 100 requests a minute was gone without a word.

- What is applied does not change. The warning names the preset, what is lost and the lines to write: `rateLimit: { windowMs: 60_000, max: 100 }` in that `security` keeps the limit, and `rateLimit: false` says it is meant and ends the warning.
- It covers the preset's CORS settings, helmet options and custom middleware too, when the overrides leave them out.
- It is printed once per start for each preset, and `expressots check --json` lists it under `warnings`. It is off in production and with `EXPRESSOTS_DEV_WARNINGS=off`.
- The fix text of `EXP4005` names the rate limit for a preset's overrides.
