---
"@expressots/adapter-express": minor
"@expressots/core": minor
---

A start no longer stops another process to take its port, except in development.

When the port was taken, every start looked up the processes using it and
killed one, in every environment. Two things were wrong with that.

- **It ran in production.** A second service on the same host and port, or the
  instance a deployment was about to replace, was killed without a word.
- **It did not look for the listener.** The lookup returned every process with
  a socket on that port number, including a client with a connection to it: a
  browser with the application open, or a process talking to another host's
  service on the same port number.

Now:

- Only a process that **listens** on the port is ever stopped.
- That happens only in **development** (environment `development` or `local`,
  and never with `NODE_ENV=production`), where the process on the port is
  almost always the previous run a hot reload left behind.
- Anywhere else the start fails, the other process keeps running, and the
  error says who holds the port and what to do:

```text
Port 3000 is in use by process 48213.
  Why: outside development the framework does not stop another process to take its port, and this is production.
  Fix: stop that process, or start on another port, for example PORT=3001.
  Code: EXP4001
```

**If a deployment relied on the new instance killing the old one,** stop the
old instance first. Process managers and container platforms already do.
