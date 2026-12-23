---
"@expressots/core": minor
---

`@UseFilters(F)` on a method or a controller answers only the errors that `@Catch(...)` of `F` names, subclasses included, as filters found globally already did. Before, it answered every error of the route: with `@Catch(PaymentError) class F` on a guarded route, an anonymous caller got `F`'s answer in place of the 401.

- **Who sees a difference:** an application with `enableExceptionFilters: true` and a filter in `@UseFilters` whose `@Catch(...)` names some types and that also answered others. Those errors now go to the next filter that names them, and then to the framework.
- **To keep the old answers,** write `@Catch()` with nothing named on that filter: it answers every error, a guard's refusal included. To answer refusals only, name `AppError`.
- A filter class with no `@Catch()` still answers every error. One that extends a filter and has no `@Catch()` of its own now catches what its parent names.
- The order stays: the method's filters, the controller's, the global ones. Within one place the closest type now goes first, as among the global ones, and `@Catch()` last.
