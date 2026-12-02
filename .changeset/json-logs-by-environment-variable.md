---
"@expressots/core": minor
---

`EXPRESSOTS_LOG=json` makes the framework write one JSON object per line in any environment.

Until now JSON output was tied to production, and getting it in development
meant editing the logger's configuration. The variable is set by whoever runs
the process, a CI job or a coding agent included, and nothing in the project
changes. It wins over the logger's configuration, `ConsoleTransport.forDevelopment()`
included.

With it:

- log lines are the same JSON the logger writes in production, with no colour
  codes;
- the startup banner is one line, `ExpressoTS v4.4.0 started on port 3000`,
  with the banner's facts (environment, port, counts of controllers, providers
  and routes, startup time, memory) as fields;
- a line about a framework error or a development warning carries its code as
  a field of its own, e.g. `"code":"EXP2001"`. Production JSON lines gain the
  same field.

Also fixed: the startup banner wrote colour codes even when its output was not
a terminal, in production too, where they ended up in collected logs. It now
follows the rule the logger follows: no colour under `NO_COLOR`, in production,
or when output is piped; colour at a terminal or under `FORCE_COLOR`.

Not covered: an error that no handler catches is still printed by Express as a
plain stack trace.
