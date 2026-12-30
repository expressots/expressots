---
"@expressots/core": patch
"@expressots/adapter-express": patch
---

Content negotiation, `addContentNegotiation()`:

- An answer as YAML has every value: lists under a key, lists of objects, lists of lists, and strings of several lines. Strings and keys that YAML would read as something else are in quotes. A Date and other values with `toJSON()` are written as in JSON, and `undefined` is left out.
- When a formatter of the application or a `transform` throws, the answer is the usual 500, and the cause is in the log. It was the data as JSON.
- Data that a formatter of the framework cannot write, such as an entity that contains itself and has a `toJSON()`, is still sent as JSON. For CSV that is so without `fields` and `transform`.
- Options that had no effect in 4.6.4 have one now. Look for them in your code, and remove those you do not want:
  - `@XmlOptions`: `rootElement`, `itemElement`, `attributes`, `prettyPrint` and `xmlDeclaration` shape the XML of their route.
  - `@CsvOptions`: `fields`, `includeHeaders`, `delimiter`, `escape` and `transform` shape the CSV of their route. `fields` is no protection: the same route sends all fields as JSON.
  - `@YamlOptions`: `indent` and `quoteStrings` shape the YAML of their route.
  - `formatDefaults` of `addContentNegotiation()`: the same options, under `xml`, `csv` and `yaml`, for every route. The options of a route win.
- `prettyPrint` indents XML without a change to its values.
- `attributeMap` (XML) and `lineWidth` (YAML) stay in the types and still have no effect.
