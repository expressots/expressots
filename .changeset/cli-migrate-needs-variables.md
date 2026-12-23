---
"@expressots/cli": patch
---

The scripts that `expressots migrate` writes from Heroku to Fly.io and Railway stop when they cannot read the application's variables. Until now they went on and deployed it without any.

- `migrate.js` creates and deploys nothing, exits with 1, and names the reason and the command that fixes it. It still reads `.env.heroku` where Heroku cannot be asked; an empty one counts as not read.
- When Heroku answers that the application has no variables, the script says so and deploys it.

Generate the scripts again to get this.
