---
"@expressots/studio-agent": patch
---

`stop()` ends the commands that the Studio agent runs: `git`, `npm audit` and a coverage run, each with all the processes it started. No further command, report or advisory lookup follows. Before, they went on, and kept the application from ending for as long as they took. A command that ignores the request to end is killed after a second. The time limits of these commands end them in the same way, where only the first process was ended before.

An "Apply fix" that runs is not cut short, as that can leave `node_modules` or the lockfile half written. It finishes alone, also after the application has ended, and does not keep it open. An agent that starts again in the same process refuses a second fix until then.

To read the diff coverage, the agent no longer refreshes git's index.

A signal such as Ctrl+C ends the running commands too, and leaves the application to its own listeners.

The agent no longer sends OpenTelemetry metrics and logs to `localhost:4318`, which nobody asked for, and which could hold a stopped application open for seconds. They are sent only when the environment asks for them: `OTEL_EXPORTER_OTLP_ENDPOINT`, or for one of the two `OTEL_METRICS_EXPORTER` or `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`, and `OTEL_LOGS_EXPORTER` or `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`.
