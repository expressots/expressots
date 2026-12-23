---
"@expressots/cli": patch
---

The scripts that `expressots migrate` writes from Heroku deploy to the application they set the variables of. Generate them again to get this.

- Fly.io: `flyctl deploy` names the application in `FLY_APP_NAME`. Until now it went to the one in `fly.toml`.
- Railway: `variables set` and `up` name the service in `HEROKU_APP_NAME`. Until now they went to the service the folder was linked to.
- The commands in the checklists name it too.
