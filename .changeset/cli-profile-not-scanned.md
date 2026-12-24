---
"@expressots/cli": patch
---

`expressots profile image` says that an image was not scanned when `trivy` is not installed or fails, and how to install it. It said "No vulnerabilities found".

- `--format json`, and `--output`, work for `profile image`. Its `scan` has either the `vulnerabilities`, or `scanned: false` and the reason.
- `profile container` and `report` say that their score is of the Dockerfile, and that no image was scanned. `report --format json` prints nothing but the JSON.
