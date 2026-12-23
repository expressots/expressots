---
"@expressots/cli": patch
---

`expressots cicd init|generate` and `expressots migrate init|generate` keep the files that exist, as `containerize` does. Until now they replaced them: a `.github/workflows/ci.yml`, a `Jenkinsfile` or an edited `migrate.js` was lost.

- `--force` writes them again. The output lists what was created, replaced and kept.
- `migrate` says when a checklist or a `migrate.js` of an earlier migration was kept beside the files of another one. It exits with 1 when it cannot write.
- `containerize`, `cicd` and `migrate` no longer ask GitHub for templates. The address answered 404, so the built-in ones were used every time, after a wait. What a version writes now depends on that version alone.
