---
"@expressots/studio-agent": patch
---

A refresh that the Studio agent starts by itself (coverage, security, metrics, traces, routes) and that fails is one line in the log, and the application runs on. The next refresh runs as usual. A coverage or security report that did not arrive is sent with it; a trace that could not be reported is left out, and the traces after it are reported.
