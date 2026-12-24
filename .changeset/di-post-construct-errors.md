---
"@expressots/core": patch
---

A `@postConstruct()` hook that fails is always an error. One that threw something other than an `Error`, such as a string, was ignored, and the provider counted as ready. An async hook that rejects now gets the same error as one that throws: `@postConstruct error in class Database: <message>`. What the hook threw is in the error's `cause`, with its type and stack. Code that compared the error of an async hook with the one it threw has to look at `cause`.
