---
"@expressots/cli": patch
---

Every option in the help of `expressots profile` has an effect.

- `--include-security` and `--include-size`, which nothing read, leave those findings out, and out of the score. For an image they switch off the `trivy` scan and the size.
- `--severity` is for `profile image` too, which showed only high and critical. Its default is `low`, so more is shown now: `--severity high` has the list of before.
- `--format`, `--output` and the path of a Dockerfile as the target work for `profile container`. JSON goes to stdout with nothing around it. `--output` with `--format text` says that it writes no file.
- `profile image` no longer says "No vulnerabilities found" when `trivy` is not installed or fails: it says that the image was not scanned.
