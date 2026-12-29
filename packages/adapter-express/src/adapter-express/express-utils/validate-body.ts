/**
 * Body validation for routes written as functions.
 *
 * A controller validates its body with `@validatedBody(schema)`. A route
 * of the micro API, or any plain Express route, has no parameter to
 * decorate, so the same check is offered as middleware: it goes in front
 * of the handler and the handler only runs for a body that passed.
 */

import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { ValidationOptions } from "@expressots/core";
import { thrownError } from "./thrown-error.js";
import { ValidationService } from "./validation-service.js";

let service: ValidationService | undefined;

/**
 * The service that validates for every `validateBody` in the process. It
 * applies what a route names and nothing else (no inference from types,
 * no field detection) and answers a failure as a problem document.
 */
function validationService(): ValidationService {
  if (!service) {
    service = new ValidationService();
    service.enableExplicitOnly();
    service.setProblemJson(true);
  }
  return service;
}

/**
 * Validate the request body against a schema before the handler runs.
 *
 * The schema is a zod schema, a yup schema or a class-validator class.
 * A body that passes replaces `req.body`, with what the schema strips or
 * converts already applied. A body that does not pass is answered with
 * 400 and a problem document (`application/problem+json`) whose `errors`
 * name each field, and the handler does not run.
 *
 * @example
 * ```typescript
 * const CreateUser = z.object({ name: z.string().min(1) });
 *
 * app.post("/users", validateBody(CreateUser), (req) => {
 *   const user = req.body as z.infer<typeof CreateUser>;
 *   return { created: user.name };
 * });
 * ```
 *
 * @param schema - What the body must satisfy.
 * @param options - Validation options, as the validated decorators take.
 * @returns Express middleware.
 * @public API
 */
export function validateBody(schema: object, options?: ValidationOptions): RequestHandler {
  return function expressotsValidateBody(req: Request, res: Response, next: NextFunction): void {
    const where = `${req.method} ${(req.route as { path?: string } | undefined)?.path ?? req.path}`;
    validationService()
      .validateForRoute(res, req.body, { index: 0, source: "body", schema, options }, where)
      .then(
        (outcome) => {
          // A body that did not pass has been answered already.
          if (!outcome.passed) return;
          req.body = outcome.data;
          next();
        },
        (error) => next(thrownError(error)),
      );
  };
}
