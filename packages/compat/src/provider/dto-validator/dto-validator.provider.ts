import "reflect-metadata";

import { Request, Response, NextFunction, RequestHandler } from "express";
import { StatusCode } from "../../error/status-code.js";
import { errorTypeUri } from "@expressots/core-v5/diagnostics";
import {
  ensureJsonType,
  sendRefusal,
  wantsProblemJson,
} from "../../error/problem.js";
import { packageResolver } from "./package-resolver.js";
import { Logger } from "../logger/logger.provider.js";
import { ClassValidatorAdapter } from "../validation/adapters/class-validator.adapter.js";
import { HelpfulErrorFormatter } from "../validation/helpful-error-formatter.js";

type FieldErrors = Parameters<ClassValidatorAdapter["mapErrors"]>[0];

/** The document a validated parameter of a controller is refused with. */
function sendValidationProblem(
  req: Request,
  res: Response,
  errors: FieldErrors,
  oldMembers: Record<string, unknown>,
): void {
  // An error about the whole body, such as a list, names no property.
  const named = errors.map((error) => ({
    ...error,
    property: error.property ?? "",
  }));
  const {
    title,
    detail,
    errors: fields,
  } = new HelpfulErrorFormatter().format(
    new ClassValidatorAdapter().mapErrors(named),
  );
  const members = {
    type: errorTypeUri("validation-failed"),
    title,
    errorCode: "EXP3003",
    errors: fields,
  };
  sendRefusal(
    req,
    res,
    StatusCode.BadRequest,
    detail ?? "",
    members,
    oldMembers,
  );
}

/**
 * Validate the DTO using class-validator and class-transformer.
 *
 * A body that breaks a rule is answered with 400. With
 * `setErrorHandler({ problemJson: true })` the answer is the problem document
 * of `@validatedBody()`, whose `errors` name each field.
 * @param type - The type of the DTO to validate.
 * @returns A RequestHandler function.
 * @throws An exception if the DTO is invalid.
 * @public API
 */
export function ValidateDTO<T extends object>(
  type: new () => T,
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const logger: Logger = new Logger();

    const classValidator = await packageResolver("class-validator");
    const classTransformer = await packageResolver("class-transformer");

    if (!classValidator || !classTransformer) {
      return next();
    }

    try {
      const errors = await classValidator.validate(
        classTransformer.plainToClass(type, req.body),
      );

      if (errors.length > 0) {
        type DTOError = { property: string; messages: Array<string> };
        const DTO = errors.reduce(
          (
            acc: Array<DTOError>,
            error: { property: string; constraints?: Record<string, string> },
          ) => {
            if (error.constraints) {
              const propertyName = error.property;
              if (!acc.some((e: DTOError) => e.property === propertyName)) {
                acc.push({ property: propertyName, messages: [] });
              }

              const target = acc.find(
                (e: DTOError) => e.property === propertyName,
              );
              target?.messages.push(...Object.values(error.constraints));
            }
            return acc;
          },
          [] as Array<DTOError>,
        );

        const errorMessage = "Bad Request";
        if (wantsProblemJson(req)) {
          sendValidationProblem(req, res, errors, { errorMessage, DTO });
          return;
        }

        ensureJsonType(res, "application/json");
        res.status(StatusCode.BadRequest).json({
          errorCode: StatusCode.BadRequest,
          errorMessage,
          DTO,
        });
      } else {
        next();
      }
    } catch (error) {
      logger.error(
        `An exception occurred while validating the DTO: ${error}`,
        "validate-dto-provider",
      );
      next(error);
    }
  };
}
