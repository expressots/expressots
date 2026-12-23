---
"@expressots/cli": patch
---

The `migrate.js` that `expressots migrate` writes for Heroku stops when it cannot read a line of `.env.heroku`. It skipped the line, and the application ran with a variable missing.

It creates and deploys nothing, exits with 1, and names the number of each such line and what is wrong, never what is in it. A value whose quote does not close on its line counts, as one over several lines. Empty lines and comments are fine. Generate the scripts again to get this.
