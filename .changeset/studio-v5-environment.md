---
"@expressots/studio-agent": patch
---

Studio shows "production" for a v5 or micro application without `NODE_ENV`, as the application itself takes it since 5.0. It showed "development". An application on v4 keeps "development", which v4 takes.
