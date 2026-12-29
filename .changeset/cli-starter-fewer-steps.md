---
"@expressots/cli": minor
---

**A smaller change in the v5 starter takes fewer steps, and its demo is stricter.**

- `AGENTS.md` starts with one command that shows every file a small change needs.
- The starter, its example and `expressots g s` for `post`, `put`, `patch` and `delete` write a route's options once, in a `const`, and take the handler's type from them: `Input<typeof Route>`. The DTO file of `g s` has the schemas and the answer, without types that repeat a schema.
- The starter does not start when `ADMIN_TOKEN` and `MEMBER_TOKEN` are the same, and its text fields have a maximum length.
