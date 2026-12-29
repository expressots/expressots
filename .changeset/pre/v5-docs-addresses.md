---
"@expressots/cli": patch
"@expressots/core": patch
---

The links to the docs lead to the pages of ExpressoTS 5: `/docs/framework/…`, and `/docs/prologue/migrate-to-v5`, which `expressots upgrade` prints. The old addresses redirect.

- **cli:** `expressots new` writes the folder `templates/starter`, which was `templates/v5-preview`. A project from `npx degit expressots/templates/v5-preview` needs the new name; a released CLI takes the templates of its own version and works as before. The starter's `docs/agents.md` says which bodies a schema checks, and how a route takes raw bytes.
- **core:** `llms.txt` says the same.
