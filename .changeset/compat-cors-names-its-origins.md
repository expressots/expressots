---
"@expressots/compat": major
"@expressots/adapter-express": major
"@expressots/core": major
---

A page of another website can no longer read the answers of a v4 application until the application names that website. `security()` without `cors`, `cors` without `origin`, and the presets `standard`, `api`, `minimal`, `web`, `spa` and `graphql` accepted every origin; now they accept none. If a browser application on another origin stops working after the update, name it:

```ts
this.Middleware.security({ cors: { origin: ["https://app.example.com"] } });
this.Middleware.applyPreset("api", {
  security: { cors: { origin: ["https://app.example.com"] } },
});
```

- One warning at the start, EXP4021, says so in every environment, with the setting to write. `cors: false` ends it.
- EXP4021 is also logged for a `cors.origin` that is `undefined`, `null` or an empty string, as `process.env.ALLOWED_ORIGIN` gives when it is not set. That refused every other website before too, without a word.
- What an application writes itself is as before: `cors: true`, `origin: "*"` or `true`, a list, a pattern, a function, `false`. The presets `relaxed` and `development` still accept every origin.
- Pages of the application's own origin, and callers that send no `Origin` header, get the same answers as before.
- `middlewareResolver("cors")` without an `origin` allows none either.
- The fix of EXP4005 no longer says that the overrides of a preset drop its rate limit: since 5.0 they do not.
