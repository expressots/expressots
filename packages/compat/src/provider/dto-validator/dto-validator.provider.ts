import "reflect-metadata";

import { Request, Response, NextFunction, RequestHandler } from "express";
import { StatusCode } from "../../error/status-code.js";
import { errorTypeUri, FrameworkError } from "@expressots/core-v5/diagnostics";
import {
  ensureJsonType,
  sendRefusal,
  wantsProblemJson,
} from "../../error/problem.js";
import { packageResolver } from "./package-resolver.js";
import { isInstalled } from "../../utils/node-require.js";
import { Logger } from "../logger/logger.provider.js";
import { ClassValidatorAdapter } from "../validation/adapters/class-validator.adapter.js";
import { HelpfulErrorFormatter } from "../validation/helpful-error-formatter.js";

type FieldErrors = Parameters<ClassValidatorAdapter["mapErrors"]>[0];

/** The document a validated parameter of a controller is refused with. */
function sendValidationProblem(
  req: Request,
  res: Response,
  errors: FieldErrors,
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
  sendRefusal(req, res, StatusCode.BadRequest, detail ?? "", members);
}

/** What a DTO is refused with whose rules nothing can apply. */
function cannotValidate(
  type: new () => object,
  missing: Array<string>,
): FrameworkError {
  const call = `ValidateDTO(${type.name || "…"})`;
  return new FrameworkError(
    `${call} needs ${missing.join(" and ")}, which could not be loaded.`,
    "EXP3002",
    {
      requestedBy: call,
      why: "without it no rule of the class can be applied, and every body would be accepted unchecked.",
      fix: "install class-validator and class-transformer in the application.",
    },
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
 * @throws `EXP3002`, where it is called, when class-validator or
 * class-transformer is not installed.
 * @public API
 */
export function ValidateDTO<T extends object>(
  type: new () => T,
): RequestHandler {
  const missing = ["class-validator", "class-transformer"].filter(
    (name) => !isInstalled(name),
  );
  if (missing.length > 0) throw cannotValidate(type, missing);

  return async (req: Request, res: Response, next: NextFunction) => {
    const logger: Logger = new Logger();

    const classValidator = await packageResolver("class-validator");
    const classTransformer = await packageResolver("class-transformer");

    if (!classValidator || !classTransformer) {
      // Installed, or the call above had thrown, but it does not load.
      const broken = [
        classValidator ? "" : "class-validator",
        classTransformer ? "" : "class-transformer",
      ].filter(Boolean);
      return next(cannotValidate(type, broken));
    }

    try {
      // Nothing was sent: the rules say which fields are missing, if any.
      const body: unknown = req.body === undefined ? {} : req.body;
      const errors: FieldErrors =
        typeof body === "object" && body !== null
          ? await classValidator.validate(
              classTransformer.plainToClass(type, body),
            )
          : [
              {
                property: "",
                constraints: { isObject: "the body must be an object" },
              },
            ];

      if (errors.length > 0) {
        if (wantsProblemJson(req)) {
          sendValidationProblem(req, res, errors);
          return;
        }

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
