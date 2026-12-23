---
"@expressots/adapter-express": patch
"@expressots/core": patch
---

Security: CORS credentials are allowed only for origins the application names. The `api` middleware preset no longer allows credentials by itself, `credentials: true` without an `origin` has no effect, and `credentials: true` with an `origin` that accepts every origin refuses to start with `EXP4005`. If a front end on another origin sends cookies to your API, list it: `applyPreset("api", { security: { cors: { origin: ["https://app.example.com"], credentials: true } } })`. An override replaces the preset's whole `security` setting, so include the `headers`, `cors` and `rateLimit` values you want to keep.
