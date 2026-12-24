---
"@expressots/studio-agent": patch
---

The OpenAPI drift of Studio is compared with a file inside the project folder, also after links are followed. A file that cannot be compared is answered with the reason: it is outside the project folder, cannot be read, or is not JSON. `expressots-studio emit-openapi --fail-on-drift` takes any path, as before.
