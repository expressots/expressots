---
"@expressots/cli": major
---

An application moved by `expressots upgrade` allows no other website until it names one, as `@expressots/compat` 5 does. `security()` and the presets `standard`, `api`, `minimal`, `web`, `spa` and `graphql` no longer become `cors({ origin: "*" })`: the report says so and shows how to name a website, `cors({ origin: "https://app.example.com" })` in the `middleware` of `createApp()`. What the application writes itself is kept: `cors: true`, `origin: "*"` or `true`, a list, a function. The presets `relaxed` and `development` stay open.

`security` in the overrides of `applyPreset()` is merged with the preset's, as compat 5 does, so the report no longer leaves out the preset's helmet and rate limit.
