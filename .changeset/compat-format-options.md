---
"@expressots/compat": patch
"@expressots/adapter-express": patch
---

Content negotiation: `@XmlOptions`, `@CsvOptions` and `@YamlOptions` now shape the answer of their route, and `formatDefaults` that of each route. The options of a route win. `prettyPrint` indents XML without a change to its values. `micro()` with `setErrorHandler({ problemJson: true })` logs each refused request as one warning.
