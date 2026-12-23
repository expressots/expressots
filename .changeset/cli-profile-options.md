---
"@expressots/cli": patch
---

`--include-security=false` and `--include-size=false` of `expressots profile` have an effect. Nothing read them. They leave those findings out, and out of the score; for an image, the `trivy` scan and the size.

No option is removed. The help names the actions that read `--severity`, `--format`, `--output` and the target, which is an image name: the path of a Dockerfile goes to `--dockerfile`.
