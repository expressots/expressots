---
"@expressots/studio-agent": patch
"@expressots/studio": patch
---

Move Studio to current dependency lines.

- `@expressots/studio-agent`: OpenTelemetry moves to the current SDK line
  (`@opentelemetry/api` 1.10, `sdk-node` 0.301, `resources` 3,
  `auto-instrumentations-node` 0.83). The deprecated
  `@opentelemetry/sdk-trace-node` is replaced by `@opentelemetry/sdk-trace`.
- `@expressots/studio`: `open` 11.
