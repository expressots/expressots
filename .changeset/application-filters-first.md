---
"@expressots/core": minor
---

An application's own filter for all errors, or for one of the framework's error classes, is now asked before the framework's filters. An application that has such a filter today will see it answer for the first time.

- **Who sees a difference:** an application with `enableExceptionFilters: true` and a global filter with `@Catch()`, `@Catch(AppError)`, `@Catch(NotFoundError)` or `@Catch(ValidationErrorClass)`. The framework's filters came first and always sent an answer, so such a filter was never asked, and an error tracker written that way received nothing.
- **Look at what that filter sends.** With `@Catch()` or `@Catch(AppError)` it now also gets a guard's 401 and 403. One that always sends 500 turns them into 500: send `exception.statusCode` for an `AppError`.
- **To keep the old answers,** let the filter send nothing: the framework then answers as before. For some errors only, `return` before answering, for example `if (exception instanceof AppError) return;`. To be asked for nothing, as until now, remove the filter.
- The order is: the filters of the method, of the controller, the application's global ones, the framework's. Within each the closest type goes first. A filter that throws is logged and the next one is asked.
- A filter named in a `@UseFilters` stays with its route: on other routes it still does not take over errors the framework has a filter for. A filter whose `@Catch(...)` names both a class and its parent is asked once per error.
- An application without filters of its own answers as before.
