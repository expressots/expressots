---
"@expressots/cli": patch
---

The scripts that `expressots migrate` writes from Heroku to Fly.io and Railway carry every variable over as it is. Until now `migrate.js` put the value in a shell line: a `$`, a backtick or a quote changed it, and could run a command. `migrate.sh` kept the quotes that Heroku puts around a value.

- `migrate.js` gives the platform's CLI its arguments as a list, on Windows too. Where that CLI is a batch file that cmd.exe would have to read, a value it would change is not set, and is named.
- No value is printed. What the platform's CLI prints while a variable is set is left out.
- It reads the variables with `heroku config --json` and no longer writes them to `.env.heroku`. Without the Heroku CLI it still reads that file, as `heroku config --shell` writes it.
- Names in lower case are no longer skipped.
- When a variable could not be set, nothing is deployed. The script names it, says how to set it and how to deploy by hand, and exits with 1.
- To Railway, it creates a service named after the Heroku application with `railway add`: a variable needs one, and `railway init` creates none. A second run in the same folder goes on with that project and service. When `init` or `add` fails, it stops and says what to do.
- `migrate.sh` runs `migrate.js`.

Generate the scripts again to get this. If an earlier run left a `.env.heroku`, delete it: it holds your secrets.
