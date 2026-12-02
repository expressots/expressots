---
"@expressots/cli": patch
---

`expressots check` stops the application when it times out, and always returns.

The command starts a launcher (`tsx`, or a `.cmd` file on Windows), and the
launcher starts the application. On a timeout only the launcher was stopped.
An application that ignored the request to end kept running, and because it
still held the launcher's output open, the command waited on it and never
returned. A timed-out check now ends the launcher together with every process
it started, asks first and insists after two seconds, and reports the timeout
once they are gone.
