---
"@expressots/compat": major
"@expressots/adapter-express": patch
---

Content negotiation. An application can break where a formatter throws, and in its types where it passes one of the two removed options:

- `@XmlOptions`, `@CsvOptions` and `@YamlOptions` now shape the answer of their route, and `formatDefaults` that of each route. The options of a route win.
- `@CsvOptions({ fields })` now limits the columns of the CSV. It is no protection: the same route sends all fields as JSON.
- An answer as YAML has every value: lists under a key, lists of objects, lists of lists, and strings of several lines. Strings and keys that YAML would read as something else are in quotes. A Date and other values with `toJSON()` are written as in JSON, and `undefined` is left out.
- When a formatter or a `transform` throws, the answer is the usual 500, and the cause is in the log. It was the data as JSON.
- `prettyPrint` indents XML without a change to its values.
- The options `attributeMap` (XML) and `lineWidth` (YAML) are no longer in the types. They never had an effect. An application that still passes them starts as before; in TypeScript, remove them.

`micro()` with `setErrorHandler({ problemJson: true })` logs each refused request as one warning.
