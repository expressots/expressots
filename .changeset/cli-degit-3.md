---
"@expressots/cli": patch
---

`expressots new` and `expressots create` download templates with `degit` 3.10.1 instead of 2.8.6.

- They no longer need `git` on the machine, unless it is behind a proxy.
- A template folder that is missing under the requested tag is an error, `MISSING_SUBDIR`, instead of an empty project.
- An archive in the cache that is damaged is downloaded again.
- The cache is in the usual folder of the system, such as `~/.cache/degit` on Linux. `~/.degit` is no longer used and can be deleted.
- `degit` is loaded only when a template is fetched, so the other commands do not wait for it.
