---
"@expressots/cli": minor
---

**A smaller change in the v5 starter takes fewer steps, and its demo is stricter.**

- `AGENTS.md` starts with one command that shows every file a small change needs, and has one line that builds the application, starts it on a free port, sends a request and stops it.
- The starter, its example and `expressots g s` for `post`, `put`, `patch` and `delete` write a route's options once, in a `const`, and take the handler's type from them: `Input<typeof Route>`. The DTO file of `g s` has the schemas and the answer, without types that repeat a schema.
- The starter does not start when `ADMIN_TOKEN` and `MEMBER_TOKEN` are the same, and its text fields have a maximum length.
- `expressots containerize` keeps env files out of a build in every folder, not the root alone, and `.dev.vars`, `*.pem` and `*.key` too. The env files that development reads still come into its image. A certificate that the application reads needs a line such as `!certs/ca.pem` in `.dockerignore`.
- `expressots containerize --force` removes `Dockerfile.development.dockerignore` when development reads no env file any more.
