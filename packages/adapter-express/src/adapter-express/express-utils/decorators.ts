import "reflect-metadata";

import {
  inject,
  injectable,
  decorate,
  getGlobalUploadConfig,
  registerOnce,
} from "@expressots/core";
import {
  TYPE,
  METADATA_KEY,
  PARAMETER_TYPE,
  HTTP_VERBS_ENUM,
  HTTP_CODE_METADATA,
  RENDER_METADATA_KEY,
} from "./constants.js";
import type {
  Controller,
  ControllerMetadata,
  ControllerMethodMetadata,
  ControllerParameterMetadata,
  DecoratorTarget,
  HandlerDecorator,
  Middleware,
  NewableFunction,
  ParameterMetadata,
} from "./interfaces.js";
import { packageResolver } from "./resolver-multer.js";
import { getControllerMethodMetadata } from "./utils.js";
import type { Writable } from "node:stream";
import { RequestHandler, Request, Response, NextFunction } from "express";
import {
  AppError,
  Logger,
  Report,
  isWithheld,
  sendRefusal,
  StatusCode,
  wantsProblemJson,
} from "@expressots/core";
import { splitPathConstraints, createPathConstraintMiddleware } from "./path-pattern-compat.js";

// Explicit type annotation: without this, the inferred type pulls a
// non-portable path from @expressots/core's internal decorator_utils,
// which TS2742 rejects under NodeNext when emitting .d.ts files.
export const injectHttpContext: ParameterDecorator & PropertyDecorator = inject(TYPE.HttpContext);

/** On a handler: how many `@FileUpload()` it has. */
const UPLOADS = Symbol("expressots:uploads");

type UploadHandler = { [UPLOADS]?: number };

/** Whether this is an upload handler of multer, as `upload.single("file")` makes it. */
export function isMulterMiddleware(middleware: unknown): boolean {
  return typeof middleware === "function" && middleware.name === "multerMiddleware";
}

/**
 * How many upload handlers a route has.
 *
 * @param target - Its controller.
 * @param key - Its method.
 * @param middleware - What `@controller()` and the route's decorator were given.
 */
export function countUploads(
  target: NewableFunction,
  key: string,
  middleware: Array<Middleware>,
): number {
  const handler = target.prototype[key] as UploadHandler | undefined;
  return middleware.filter(isMulterMiddleware).length + (handler?.[UPLOADS] ?? 0);
}

/** Says which routes of a controller have more than one upload handler: only the first gets the form. */
function warnOfSecondUpload(target: NewableFunction, middleware: Array<Middleware>): void {
  const routes = getControllerMethodMetadata(target) ?? [];
  for (const { key, method, path, middleware: own } of routes) {
    const count = countUploads(target, key, [...middleware, ...own]);
    if (count < 2) continue;
    new Logger().warn(
      `${target.name}.${key} (${method.toUpperCase()} "${path}") has ${count} upload handlers. The body of a request is read once: the first one reads the form, and the next one refuses the request. Use one, with every field in it: @FileUpload([{ fieldName: "photo" }, { fieldName: "document" }]). An upload handler given to @controller() counts for each of its routes.`,
      "file-upload",
    );
  }
}

/**
 * Controller decorator to define a new controller
 * @param path route path
 * @param middleware array of middleware to be applied to all routes in the controller
 * @public API
 */
export function controller(path: string, ...middleware: Array<Middleware>) {
  return (target: NewableFunction): void => {
    registerOnce(target, "@controller()");

    // Check for version metadata on the controller class
    const controllerVersion = Reflect.getOwnMetadata(METADATA_KEY.version, target) as
      string | number | undefined;

    // Translate any inline regex constraints in the controller-level
    // prefix (`@controller("/users/:tenant(\\d+)")`) into a
    // request-time validator. Keeps `@controller("/")` and the common
    // case allocation-free.
    const split = splitPathConstraints(path);
    const constraintMiddleware = createPathConstraintMiddleware(split.constraints);
    const effectivePath = split.path;
    const effectiveMiddleware: Array<Middleware> = constraintMiddleware
      ? [constraintMiddleware as Middleware, ...middleware]
      : middleware;

    const currentMetadata: ControllerMetadata = {
      middleware: effectiveMiddleware,
      path: effectivePath,
      target: target as DecoratorTarget,
      version: controllerVersion,
    };

    const pathMetadata = Reflect.getOwnMetadata(HTTP_CODE_METADATA.path, Reflect) || {};
    const statusCodeMetadata = Reflect.getOwnMetadata(HTTP_CODE_METADATA.statusCode, Reflect) || {};
    const statusCodePathMapping =
      Reflect.getOwnMetadata(HTTP_CODE_METADATA.httpCode, Reflect) || {};

    for (const key in pathMetadata) {
      if (statusCodeMetadata && statusCodeMetadata[key]) {
        const methodPath = pathMetadata[key]["path"];
        // Properly join controller and method paths. The controller
        // path is the v8-cleaned `effectivePath` so the mapping key is
        // consistent with what gets registered on Express.
        let realPath: string;
        if (methodPath === "/" || methodPath === "") {
          realPath = effectivePath;
        } else if (effectivePath === "/" || effectivePath === "") {
          realPath = methodPath.startsWith("/") ? methodPath : `/${methodPath}`;
        } else {
          const basePath = effectivePath.endsWith("/") ? effectivePath.slice(0, -1) : effectivePath;
          const subPath = methodPath.startsWith("/") ? methodPath : `/${methodPath}`;
          realPath = `${basePath}${subPath}`;
        }

        statusCodePathMapping[`${realPath}/-${pathMetadata[key]["method"].toLowerCase()}`] =
          statusCodeMetadata[key];
      }
    }

    Reflect.defineMetadata(HTTP_CODE_METADATA.httpCode, statusCodePathMapping, Reflect);
    Reflect.deleteMetadata(HTTP_CODE_METADATA.statusCode, Reflect);
    Reflect.deleteMetadata(HTTP_CODE_METADATA.path, Reflect);

    decorate(injectable(), target);
    Reflect.defineMetadata(METADATA_KEY.controller, currentMetadata, target);
    warnOfSecondUpload(target, middleware);

    const previousMetadata: Array<ControllerMetadata> =
      (Reflect.getMetadata(METADATA_KEY.controller, Reflect) as Array<ControllerMetadata>) || [];

    const newMetadata = [currentMetadata, ...previousMetadata];

    Reflect.defineMetadata(METADATA_KEY.controller, newMetadata, Reflect);
  };
}

/**
 * Http decorator to define the status code for a route
 * @param code
 * @returns MethodDecorator
 * @example ```typescript
 * @Http(200)
 * @Get("/")
 * hello() {
 *  return "Hello World";
 * }
 * ```
 * @public API
 */
export function Http(code: number) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any
  return (target: object, key: string | symbol, descriptor: TypedPropertyDescriptor<any>): void => {
    let httpCodeMetadata = Reflect.getOwnMetadata(HTTP_CODE_METADATA.statusCode, Reflect);

    if (httpCodeMetadata) {
      httpCodeMetadata[key] = code;
    } else {
      httpCodeMetadata = {};
      httpCodeMetadata[key] = code;
    }

    Reflect.defineMetadata(HTTP_CODE_METADATA.statusCode, httpCodeMetadata, Reflect);
  };
}

/**
 * Version decorator to define the API version for a controller or route method
 * @param version API version (e.g., "1", "1.0", "v1", or 1)
 * @returns ClassDecorator | MethodDecorator
 * @example ```typescript
 * @Version("1")
 * @controller("/users")
 * class UserController {}
 *
 * // Or at method level:
 * @Version("2")
 * @Get("/")
 * getUsers() {
 *   return "v2 users";
 * }
 * ```
 * @public API
 */
export function Version(version: string | number) {
  // Normalize version to string format (e.g., "v1" or "1" -> "v1")
  const normalizedVersion =
    typeof version === "number" ? `v${version}` : version.startsWith("v") ? version : `v${version}`;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (target: any, key?: string | symbol, descriptor?: any): void => {
    if (key !== undefined && descriptor !== undefined) {
      // Method decorator - store version metadata for the method
      // This will be read by enhancedHttpMethod/Method when they create metadata
      Reflect.defineMetadata(METADATA_KEY.version, normalizedVersion, target, key);

      // Also update existing metadata if it exists
      const metadataList = Reflect.getOwnMetadata(
        METADATA_KEY.controllerMethod,
        target.constructor,
      ) as Array<ControllerMethodMetadata> | undefined;

      if (metadataList) {
        const methodMetadata = metadataList.find((m) => m.key === key);
        if (methodMetadata) {
          methodMetadata.version = normalizedVersion;
        }
      }
    } else {
      // Class decorator - store version metadata for the controller
      // This will be read by controller decorator when it creates metadata
      Reflect.defineMetadata(METADATA_KEY.version, normalizedVersion, target);

      // Also update existing metadata if it exists
      const controllerMetadata = Reflect.getOwnMetadata(METADATA_KEY.controller, target) as
        ControllerMetadata | undefined;

      if (controllerMetadata) {
        controllerMetadata.version = normalizedVersion;
      }
    }
  };
}

/**
 * Decorator to allow accept all HTTP methods
 * @param path route path, wildcard
 * @param middleware array of middleware to be applied to all routes defined in path logic
 * @public API
 */
export function All(path: string, ...middleware: Array<Middleware>): HandlerDecorator {
  return Method("all", path, ...middleware);
}

/**
 * Decorator to allow GET HTTP method
 * @param path route path
 * @param middleware array of middleware to be applied to the route
 * @public API
 */
export function Get(path: string, ...middleware: Array<Middleware>): HandlerDecorator {
  return enhancedHttpMethod("get", path, ...middleware);
}

/**
 * Decorator to allow POST HTTP method
 * @param path route path
 * @param middleware array of middleware to be applied to the route
 * @public API
 */
export function Post(path: string, ...middleware: Array<Middleware>): HandlerDecorator {
  return Method("post", path, ...middleware);
}

/**
 * Decorator to allow PUT HTTP method
 * @param path route path
 * @param middleware array of middleware to be applied to the route
 * @public API
 */
export function Put(path: string, ...middleware: Array<Middleware>): HandlerDecorator {
  return enhancedHttpMethod("put", path, ...middleware);
}

/**
 * Decorator to allow PATCH HTTP method
 * @param path route path
 * @param middleware array of middleware to be applied to the route
 * @public API
 */
export function Patch(path: string, ...middleware: Array<Middleware>): HandlerDecorator {
  return enhancedHttpMethod("patch", path, ...middleware);
}

/**
 * Decorator to allow HEAD HTTP method
 * @param path route path
 * @param middleware array of middleware to be applied to the route
 * @public API
 */
export function Head(path: string, ...middleware: Array<Middleware>): HandlerDecorator {
  return Method("head", path, ...middleware);
}

/**
 * Decorator to allow DELETE HTTP method
 * @param path route path
 * @param middleware array of middleware to be applied to the route
 * @public API
 */
export function Delete(path: string, ...middleware: Array<Middleware>): HandlerDecorator {
  return enhancedHttpMethod("delete", path, ...middleware);
}

/**
 * Decorator to allow OPTIONS HTTP method
 * @param path route path
 * @param middleware array of middleware to be applied to the route
 */
function enhancedHttpMethod(
  method: keyof typeof HTTP_VERBS_ENUM,
  path: string,
  ...middleware: Array<Middleware>
): HandlerDecorator {
  return (target: object, key: string | symbol): void => {
    // Check for version metadata on the method
    const methodVersion = Reflect.getOwnMetadata(METADATA_KEY.version, target, key) as
      string | number | undefined;

    // Express 5 / path-to-regexp v8 dropped inline regex constraints
    // (`:id(\\d+)`). Split them out into a v8-compatible path + a
    // request-time validator middleware so existing routes — and our
    // {@link Patterns} / {@link pattern} public API — keep working.
    const split = splitPathConstraints(path);
    const constraintMiddleware = createPathConstraintMiddleware(split.constraints);
    const effectivePath = split.path;
    const effectiveMiddleware: Array<Middleware> = constraintMiddleware
      ? [constraintMiddleware as Middleware, ...middleware]
      : middleware;

    const metadata: ControllerMethodMetadata = {
      key: String(key),
      method,
      middleware: effectiveMiddleware,
      path: effectivePath,
      target: target as DecoratorTarget,
      version: methodVersion,
    };
    let metadataList: Array<ControllerMethodMetadata> = [];

    let pathMetadata = Reflect.getOwnMetadata(HTTP_CODE_METADATA.path, Reflect);

    if (pathMetadata) {
      pathMetadata[key] = {
        path: effectivePath,
        method,
      };
    } else {
      pathMetadata = {};
      pathMetadata[key] = {
        path: effectivePath,
        method,
      };
    }

    Reflect.defineMetadata(HTTP_CODE_METADATA.path, pathMetadata, Reflect);

    if (!Reflect.hasOwnMetadata(METADATA_KEY.controllerMethod, target.constructor)) {
      Reflect.defineMetadata(METADATA_KEY.controllerMethod, metadataList, target.constructor);
    } else {
      metadataList = Reflect.getOwnMetadata(
        METADATA_KEY.controllerMethod,
        target.constructor,
      ) as Array<ControllerMethodMetadata>;
    }
    metadataList.push(metadata);

    // This route's own conversion, and only on this route. It used to be
    // added to every route the controller had declared so far as well, so
    // the path parameters of a route were converted once more for each
    // route declared after it, with that route's parameter types.
    const convertParams = createParamConversion(target, key);
    if (convertParams) {
      metadata.middleware.unshift(convertParams);
    }
  };
}

/**
 * Build the middleware that converts a route's path parameters to the
 * types its own method declares for them, or nothing when no parameter
 * needs converting.
 *
 * `@param("id") id: number` asks for `req.params.id` as a number, and
 * `@param("on") on: boolean` as a boolean. Each is matched by its name.
 * The declared type is read from the metadata the compiler emits, so a
 * build that emits none (tsx, esbuild) converts nothing.
 *
 * @param target - The controller's prototype.
 * @param key - The method the route calls.
 */
function createParamConversion(target: object, key: string | symbol): Middleware | undefined {
  const types =
    (Reflect.getMetadata("design:paramtypes", target, key) as Array<unknown> | undefined) ?? [];
  const declared =
    (
      Reflect.getOwnMetadata(METADATA_KEY.controllerParameter, target.constructor) as
        ControllerParameterMetadata | undefined
    )?.[String(key)] ?? [];

  const conversions = declared
    .filter(
      (parameter) =>
        parameter.type === PARAMETER_TYPE.PARAMS &&
        !parameter.injectRoot &&
        parameter.parameterName !== undefined,
    )
    .map((parameter) => ({
      name: parameter.parameterName as string,
      type: types[parameter.index],
    }))
    .filter((conversion) => conversion.type === Number || conversion.type === Boolean);

  if (conversions.length === 0) {
    return undefined;
  }

  return (req: Request, _res: Response, next: NextFunction): void => {
    const params = req.params as Record<string, unknown> | undefined;
    if (params) {
      for (const { name, type } of conversions) {
        const value = params[name];
        // Only what Express parsed from the path, and only once.
        if (typeof value === "string") {
          params[name] = convertToType(value, type);
        }
      }
    }
    next();
  };
}

/**
 * Decorator to allow custom HTTP method
 * @param method custom HTTP method
 * @param path route path
 * @param middleware array of middleware to be applied to the route
 * @public API
 */
export function Method(
  method: keyof typeof HTTP_VERBS_ENUM,
  path: string,
  ...middleware: Array<Middleware>
): HandlerDecorator {
  return (target: object, key: string | symbol): void => {
    // Check for version metadata on the method
    const methodVersion = Reflect.getOwnMetadata(METADATA_KEY.version, target, key) as
      string | number | undefined;

    // Same path-to-regexp v8 compatibility shim as `enhancedHttpMethod`.
    const split = splitPathConstraints(path);
    const constraintMiddleware = createPathConstraintMiddleware(split.constraints);
    const effectivePath = split.path;
    const effectiveMiddleware: Array<Middleware> = constraintMiddleware
      ? [constraintMiddleware as Middleware, ...middleware]
      : middleware;

    const metadata: ControllerMethodMetadata = {
      key: String(key),
      method,
      middleware: effectiveMiddleware,
      path: effectivePath,
      target: target as DecoratorTarget,
      version: methodVersion,
    };

    let metadataList: Array<ControllerMethodMetadata> = [];

    let pathMetadata = Reflect.getOwnMetadata(HTTP_CODE_METADATA.path, Reflect);

    if (pathMetadata) {
      pathMetadata[key] = {
        path: effectivePath,
        method,
      };
    } else {
      pathMetadata = {};
      pathMetadata[key] = {
        path: effectivePath,
        method,
      };
    }

    Reflect.defineMetadata(HTTP_CODE_METADATA.path, pathMetadata, Reflect);

    if (!Reflect.hasOwnMetadata(METADATA_KEY.controllerMethod, target.constructor)) {
      Reflect.defineMetadata(METADATA_KEY.controllerMethod, metadataList, target.constructor);
    } else {
      metadataList = Reflect.getOwnMetadata(
        METADATA_KEY.controllerMethod,
        target.constructor,
      ) as Array<ControllerMethodMetadata>;
    }

    metadataList.push(metadata);
  };
}

/**
 * Parameter decorator to inject the request object
 * @returns ParameterDecorator
 */
export const request: () => ParameterDecorator = paramDecoratorFactory(PARAMETER_TYPE.REQUEST);

/**
 * Parameter decorator to inject the response object
 * @returns ParameterDecorator
 */
export const response: () => ParameterDecorator = paramDecoratorFactory(PARAMETER_TYPE.RESPONSE);

/**
 * Parameter decorator to inject parameters from the route
 * @returns ParameterDecorator
 */
export const param: (paramName?: string) => ParameterDecorator = paramDecoratorFactory(
  PARAMETER_TYPE.PARAMS,
);

/**
 * Parameter decorator to inject query parameters
 * @returns ParameterDecorator
 */
export const query: (queryParamName?: string) => ParameterDecorator = paramDecoratorFactory(
  PARAMETER_TYPE.QUERY,
);

/**
 * Parameter decorator to inject the request body
 * @returns ParameterDecorator
 */
export const body: () => ParameterDecorator = paramDecoratorFactory(PARAMETER_TYPE.BODY);

/**
 * Parameter decorator to inject the request headers
 * @returns ParameterDecorator
 */
export const headers: (headerName?: string) => ParameterDecorator = paramDecoratorFactory(
  PARAMETER_TYPE.HEADERS,
);

/**
 * Parameter decorator to inject the request cookies
 * @returns ParameterDecorator
 */
export const cookies: (cookieName?: string) => ParameterDecorator = paramDecoratorFactory(
  PARAMETER_TYPE.COOKIES,
);

/**
 * Parameter decorator next function
 * @returns ParameterDecorator
 */
export const next: () => ParameterDecorator = paramDecoratorFactory(PARAMETER_TYPE.NEXT);

/**
 * Parameter decorator to inject the principal object obtained from AuthProvider
 * @returns ParameterDecorator
 */
export const principal: () => ParameterDecorator = paramDecoratorFactory(PARAMETER_TYPE.PRINCIPAL);

/**
 * Parameter decorator to inject the request user object
 * @returns ParameterDecorator
 */
function paramDecoratorFactory(
  parameterType: PARAMETER_TYPE,
): (name?: string) => ParameterDecorator {
  return (name?: string): ParameterDecorator => params(parameterType, name);
}

/**
 * Parameter decorator to inject the request object
 * @returns ParameterDecorator
 * @param type - The type of parameter to inject
 * @param parameterName - The name of the parameter to inject
 * @public API
 */
export function params(type: PARAMETER_TYPE, parameterName?: string): ParameterDecorator {
  return (
    target: unknown | Controller,
    methodName: string | symbol | undefined,
    index: number,
  ): void => {
    let metadataList: ControllerParameterMetadata = {};
    let parameterMetadataList: Array<ParameterMetadata> = [];
    const parameterMetadata: ParameterMetadata = {
      index,
      injectRoot: parameterName === undefined,
      parameterName,
      type,
    };
    if (
      !Reflect.hasOwnMetadata(METADATA_KEY.controllerParameter, (target as Controller).constructor)
    ) {
      parameterMetadataList.unshift(parameterMetadata);
    } else {
      metadataList = Reflect.getOwnMetadata(
        METADATA_KEY.controllerParameter,
        (target as Controller).constructor,
      ) as ControllerParameterMetadata;
      if (metadataList[methodName as string]) {
        parameterMetadataList = metadataList[methodName as string] || [];
      }
      parameterMetadataList.unshift(parameterMetadata);
    }
    metadataList[methodName as string] = parameterMetadataList;
    Reflect.defineMetadata(
      METADATA_KEY.controllerParameter,
      metadataList,
      (target as Controller).constructor,
    );
  };
}

/**
 * Render decorator to define the template and default data for a route
 * @param template The template to render
 * @param defaultData The default data to pass to the template
 * @returns MethodDecorator
 * @public API
 */
export function Render(template: string, defaultData?: Record<string, unknown>): MethodDecorator {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return (target: object, propertyKey: string | symbol, descriptor: PropertyDescriptor): void => {
    Reflect.defineMetadata(RENDER_METADATA_KEY, { template, defaultData }, target, propertyKey);
  };
}

export function getRenderMetadata(
  target: object,
  propertyKey: string | symbol,
): {
  template?: string;
  defaultData?: Record<string, unknown>;
} {
  return Reflect.getMetadata(RENDER_METADATA_KEY, target, propertyKey) || {};
}

/**
 * Converts a string value to the specified type.
 * @param value The value to convert.
 * @param type The type to convert the value to.
 * @returns The converted value.
 */
function convertToType(value: string, type: unknown): string | number | boolean {
  if (type === Number) {
    return Number(value);
  } else if (type === String) {
    return value;
  } else if (type === Boolean) {
    return value === "true" || value === "1";
  }
  return value;
}

/**
 * Express middleware arguments type definition
 */
type ExpressMiddlewareArgs = [Request, Response, NextFunction?];

/**
 * Multer storage engine interface
 */
export interface StorageEngine {
  _handleFile(
    req: Request,
    file: MulterFile,
    callback: (error?: Error | null, info?: Partial<MulterFile>) => void,
  ): void;
  _removeFile(req: Request, file: MulterFile, callback: (error: Error | null) => void): void;
}

/**
 * Multer file interface
 */
export interface MulterFile {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  size: number;
  destination?: string;
  filename?: string;
  path?: string;
  buffer?: Buffer;
}

/**
 * Multer limits interface
 */
export interface MulterLimits {
  fieldNameSize?: number;
  fieldSize?: number;
  fields?: number;
  fileSize?: number;
  files?: number;
  parts?: number;
  headerPairs?: number;
}

/**
 * Multer options interface
 */
export interface MulterOptions {
  dest?: string;
  storage?: StorageEngine;
  limits?: MulterLimits;
  fileFilter?: FileFilter;
}

export type FileFilterCallback = (error: Error | null, acceptFile: boolean) => void;
export type FileFilter = (req: Request, file: MulterFile, callback: FileFilterCallback) => void;
type FieldOptions = { fieldName: string; maxCount?: number };

/**
 * Type guard to check if an object is a Request
 */
function isRequest(obj: unknown): obj is Request {
  return (
    typeof obj === "object" && obj !== null && "method" in obj && "headers" in obj && "url" in obj
  );
}

/**
 * Type guard to check if an object is a Response
 */
function isResponse(obj: unknown): obj is Response {
  return (
    typeof obj === "object" && obj !== null && "status" in obj && "json" in obj && "send" in obj
  );
}

/** What the caller reads when the cause of a failed upload is only for the log. */
const UPLOAD_FAILED = "The upload could not be processed.";

const UPLOAD = Symbol("expressots:upload");

type UploadPart = "fileFilter" | "storage";

/**
 * What tells where an upload's error comes from. Kept on the request. Of several
 * errors in one form multer reports the first, so the first of each is kept.
 */
interface UploadState {
  /** Reads the form: multer pipes the request into it. */
  parser?: Writable;
  /** What the parser complained about without closing itself. */
  complaint?: unknown;
  /** What the application's `fileFilter` called back with. */
  refusal?: { error: unknown; part: UploadPart; field: string };
  /** What the storage failed with, or a `fileFilter` that gave no answer. */
  failure?: { error: unknown; part: UploadPart; field: string };
  /** The field whose file the storage took last. */
  storing?: string;
}

type UploadRequest = Request & { [UPLOAD]?: UploadState };

type Settle<Result> = (error: Error | null, result?: Result) => void;

/** `what` begins with the part that failed: "the storage failed for …". */
function logUploadFailure(req: Request, what: string, error: unknown): void {
  new Logger().error(`${req.method} ${req.baseUrl}${req.path}: ${what}`, "file-upload", error);
}

// The caller may choose the field's name, line breaks included.
const failedFor = (part: UploadPart, field: string | undefined): string =>
  `the ${part} failed for the file in field ${JSON.stringify(field)}`;

/** Limits by name: a later source wins, and one that is not set leaves the name as it was. */
function mergeLimits(req: Request, ...sources: Array<unknown>): MulterLimits {
  const limits: Record<string, unknown> = {};
  for (const source of sources) {
    // multer takes a function of the request too, though the types here do not.
    const given: unknown = typeof source === "function" ? source(req) : source;
    for (const [name, limit] of Object.entries(given ?? {})) {
      if (limit !== undefined && limit !== null) limits[name] = limit;
    }
  }
  return limits as MulterLimits;
}

/**
 * Run a function of the application that answers through a callback, and settle
 * once. multer waits for the callback, so an error that is thrown, or that an
 * async function rejects with, goes there too. After an answer it is only logged.
 */
function settleOnce<Result>(
  part: UploadPart,
  req: Request,
  file: MulterFile,
  work: (settle: Settle<Result>) => unknown,
  callback: Settle<Result>,
): void {
  let settled = false;
  const settle: Settle<Result> = (error, result) => {
    if (settled) return;
    settled = true;
    callback(error, result);
  };
  const fail = (thrown: unknown): void => {
    const error = thrown || new Error(`The ${part} failed and gave no error.`);
    if (settled) {
      logUploadFailure(req, `${failedFor(part, file.fieldname)} after it had called back`, error);
      return;
    }
    (req as UploadRequest)[UPLOAD]!.failure ??= { error, part, field: file.fieldname };
    settle(error as Error);
  };
  try {
    (work(settle) as Promise<unknown> | undefined)?.then?.(undefined, fail);
  } catch (error) {
    fail(error);
  }
}

/** Remember what the application's `fileFilter` refuses a file with. */
function watchFileFilter(fileFilter: FileFilter): FileFilter {
  return (req, file, callback) =>
    settleOnce<boolean>(
      "fileFilter",
      req,
      file,
      (settle) =>
        fileFilter(req, file, (error, acceptFile) => {
          if (error) {
            const { fieldname: field } = file;
            (req as UploadRequest)[UPLOAD]!.refusal ??= { error, part: "fileFilter", field };
          }
          settle(error, acceptFile);
        }),
      (error, acceptFile) => callback(error, acceptFile as boolean),
    );
}

/** `destination` and `filename` of multer's disk storage, as it keeps them. */
type DiskOption = (req: Request, file: MulterFile, callback: Settle<string>) => void;
type DiskStorage = StorageEngine & { getDestination: DiskOption; getFilename: DiskOption };

/**
 * multer's disk storage calls the application's `destination` and `filename`
 * itself, one from the callback of the other, so each is watched on its own.
 */
function watchDiskOptions(storage: DiskStorage): DiskStorage {
  const watch =
    (option: "getDestination" | "getFilename"): DiskOption =>
    (req, file, callback) =>
      settleOnce<string>(
        "storage",
        req,
        file,
        (settle) => storage[option](req, file, settle),
        (error, value) => {
          try {
            callback(error, value);
          } catch (thrown) {
            // multer goes on in this call, and cannot use every path.
            callback(thrown as Error);
          }
        },
      );
  return Object.assign(Object.create(storage) as DiskStorage, {
    getDestination: watch("getDestination"),
    getFilename: watch("getFilename"),
  });
}

/** Remember which file a storage takes, and what it fails with. */
function watchStorage(storage: StorageEngine): StorageEngine {
  return {
    _handleFile(req, file, callback): void {
      const state = (req as UploadRequest)[UPLOAD]!;
      state.storing = file.fieldname;
      settleOnce<Partial<MulterFile>>(
        "storage",
        req,
        file,
        (settle) => storage._handleFile(req, file, (error, info) => settle(error ?? null, info)),
        (error, info) => {
          if (error) state.failure ??= { error, part: "storage", field: file.fieldname };
          callback(error, info);
        },
      );
    },
    _removeFile(req, file, callback): void {
      settleOnce(
        "storage",
        req,
        file,
        (settle) => storage._removeFile(req, file, settle),
        (error) => callback(error),
      );
    },
  };
}

/**
 * Whether the text of an upload's error is written for the caller. Decided by
 * where the error comes from, and an error of unknown origin is not. What a
 * storage calls back with does not settle it: a storage also passes on the
 * parser's error when the form breaks off, and multer may see a storage's error
 * on the file's stream before the storage calls back.
 */
function isForCaller(error: unknown, req: Request, multer: { MulterError?: unknown }): boolean {
  const { parser, complaint, refusal, failure, storing } = (req as UploadRequest)[UPLOAD]!;
  if (
    error instanceof AppError ||
    (typeof multer.MulterError === "function" && error instanceof multer.MulterError)
  ) {
    return true;
  }
  // A `fileFilter` also passes on what a library or a database told it.
  if (error === refusal?.error) return !isWithheld(error);
  return (
    error === complaint ||
    error === parser?.errored ||
    // The connection broke: nobody reads the answer, and nothing is wrong here.
    error === req.errored ||
    // No part of the application was at work, so only the form can be at fault.
    (storing === undefined && error !== failure?.error)
  );
}

/**
 * File upload decorator to handle file uploads. It needs `multer` 2 or newer,
 * which the application installs.
 *
 * An upload that fails is answered with 400 and `{ error }`, or with a problem
 * document whose `detail` is the same text when the application called
 * `setErrorHandler({ problemJson: true })`; it has `error` too in 4.x. The caller reads
 * what multer or the form's parser says, and the `AppError` your `fileFilter`
 * calls back with: `callback(new AppError("Only images", 400))`. Another error it
 * calls back with keeps its text in production only with `expose: true` and a
 * status. When the storage fails, or the `fileFilter` throws, the caller reads a
 * fixed sentence. An error whose text the caller does not read is logged.
 *
 * A route has one upload handler, for the body is read once: give all fields to
 * one `@FileUpload([...])`. A second one is named in a warning at the start,
 * also one that `Middleware.add()` has for the whole application or a path.
 *
 * The `limits` given to `Middleware.upload()` in app.ts count here too. A limit
 * given here wins over the global one of the same name. Nothing else is taken
 * from there: `destination` will be from 5.0 on, and until then a decorator
 * without `dest` or `storage` keeps its files in memory (`req.file.buffer`).
 *
 * @param options - Field configuration (fieldName, maxCount, none, any)
 * @param multerOptions - Optional multer options
 * @default { none: true }
 * @returns MethodDecorator
 *
 * @example
 * ```typescript
 * // In app.ts - limits for every upload (optional)
 * this.Middleware.upload({ limits: { fileSize: 10 * 1024 * 1024 } });
 *
 * // In controller - a file over 10 MB is answered with 400 "File too large"
 * @Post('avatar')
 * @FileUpload({ fieldName: 'avatar' })
 * uploadAvatar(req: Request) {
 *   return req.file;
 * }
 *
 * // Another limit for one endpoint
 * @Post('document')
 * @FileUpload({ fieldName: 'doc' }, { limits: { fileSize: 50 * 1024 * 1024 } })
 * uploadDocument(req: Request) {
 *   return req.file;
 * }
 * ```
 *
 * @public API
 */
export function FileUpload(
  options?: FieldOptions | Array<FieldOptions> | { none?: boolean; any?: boolean },
  multerOptions?: MulterOptions,
): MethodDecorator {
  const multer = packageResolver("multer");
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let receive: RequestHandler;
  let build: (limits?: MulterLimits) => RequestHandler;
  let method: "single" | "array" | "fields" | "none" | "any" = "none";
  const localLimits = multerOptions?.limits;
  /** The global limits in `receive`. */
  let builtWith: MulterLimits | undefined;

  if (multer) {
    if (options === undefined) {
      options = { none: true };
    }

    const finalMulterOptions: MulterOptions = {};
    if (multerOptions?.dest) finalMulterOptions.dest = multerOptions.dest;
    if (multerOptions?.storage) finalMulterOptions.storage = multerOptions.storage;
    if (multerOptions?.fileFilter) finalMulterOptions.fileFilter = multerOptions.fileFilter;

    if (finalMulterOptions.fileFilter) {
      finalMulterOptions.fileFilter = watchFileFilter(finalMulterOptions.fileFilter);
    }
    // With neither, multer keeps the files in memory, and nothing can fail.
    if (finalMulterOptions.storage || finalMulterOptions.dest) {
      let storage =
        finalMulterOptions.storage ?? multer.diskStorage({ destination: finalMulterOptions.dest });
      if (storage._handleFile === multer.diskStorage?.({})._handleFile) {
        storage = watchDiskOptions(storage as DiskStorage);
      }
      finalMulterOptions.storage = watchStorage(storage);
    }

    method = inferMulterMethod(options);
    build = (limits): RequestHandler =>
      getMulterMiddleware(
        multer(limits ? { ...finalMulterOptions, limits } : finalMulterOptions),
        options,
        method,
      );
    // Built here, so a wrong option of this decorator fails at the start.
    receive = build(typeof localLimits === "function" ? undefined : localLimits);
  }

  /**
   * The application configures its uploads after this controller is imported, so
   * the global limits are read at the request. multer is built again only when
   * they are others than before.
   */
  const receiverFor = (req: Request): RequestHandler => {
    const globalLimits = getGlobalUploadConfig()?.limits;
    if (typeof globalLimits === "function" || typeof localLimits === "function") {
      return build(mergeLimits(req, globalLimits, localLimits));
    }
    if (globalLimits !== builtWith) {
      receive = build(mergeLimits(req, globalLimits, localLimits));
      builtWith = globalLimits;
    }
    return receive;
  };

  return function (
    target: object,
    propertyKey: string | symbol,
    descriptor: PropertyDescriptor,
  ): void {
    const originalMethod = descriptor.value as (...args: ExpressMiddlewareArgs) => unknown;
    // The promise settles when the upload and the handler are done. The router
    // waits for it and sends the value, or passes the error on. Nothing is
    // answered before, and nothing is thrown where nobody catches it.
    descriptor.value = function (...args: ExpressMiddlewareArgs): Promise<unknown> {
      const req = args.find(isRequest) as Request;
      // A handler need not take the response. Express keeps it on the request.
      const res = (args.find(isResponse) as Response | undefined) ?? (req?.res as Response);

      return new Promise((resolve, reject) => {
        const answer = (error: string): void => {
          if (!res.headersSent) {
            if (wantsProblemJson(req)) sendRefusal(req, res, 400, error);
            else {
              // Optional: a unit test may hand in a response of `{ status, json }`.
              res.type?.("json");
              res.status(400).json({ error });
            }
          }
          resolve(undefined);
        };
        let multerMiddleware = receive;
        try {
          if (multer) multerMiddleware = receiverFor(req);
        } catch (error) {
          logUploadFailure(
            req,
            "the limits given to Middleware.upload() or @FileUpload() cannot be used",
            error,
          );
          answer(UPLOAD_FAILED);
          return;
        }
        const state: UploadState = ((req as UploadRequest)[UPLOAD] = {});
        const pipe = req.pipe;
        req.pipe = ((parser: Writable, pipeOptions?: { end?: boolean }) => {
          state.parser = parser;
          // First, for multer may pass the error on as soon as it hears of it.
          parser.prependListener("error", (error) => (state.complaint ??= error));
          return pipe.call(req, parser, pipeOptions);
        }) as typeof pipe;
        multerMiddleware(req, res, (err: any) => {
          if (err) {
            const forCaller = isForCaller(err, req, multer);
            if (!forCaller) {
              const { failure, refusal, storing } = state;
              const known = [failure, refusal].find((one) => one?.error === err);
              logUploadFailure(
                req,
                failedFor(known?.part ?? "storage", known?.field ?? storing),
                err,
              );
            }
            answer(forCaller ? err.message : UPLOAD_FAILED);
            return;
          }

          try {
            resolve(originalMethod.apply(this, args));
          } catch (error) {
            reject(error);
          }
        });
      });
    };
    (descriptor.value as UploadHandler)[UPLOADS] =
      ((originalMethod as UploadHandler)[UPLOADS] ?? 0) + 1;
  };
}

/**
 * Infer the multer method to use based on the provided options
 * @param options
 * @returns
 */
function inferMulterMethod(
  options?: FieldOptions | Array<FieldOptions> | { none?: boolean; any?: boolean },
): "single" | "array" | "fields" | "none" | "any" {
  const report: Report = new Report();

  if ((options as { none?: boolean }).none) return "none";
  if ((options as { any?: boolean }).any) return "any";
  if (Array.isArray(options)) return "fields";
  if ((options as FieldOptions).fieldName && (options as FieldOptions).maxCount !== undefined)
    return "array";
  if ((options as FieldOptions).fieldName) return "single";

  throw report.error(
    "Invalid options provided for FileUpload.",
    StatusCode.InternalServerError,
    "multer-decorator",
  );
}

/**
 * Get the multer middleware based on the method
 * @param upload
 * @param options
 * @param method
 * @returns RequestHandler
 */
function getMulterMiddleware(
  upload: any,
  options: FieldOptions | Array<FieldOptions> | { none?: boolean; any?: boolean },
  method: "single" | "array" | "fields" | "none" | "any",
): RequestHandler {
  const report: Report = new Report();

  switch (method) {
    case "single":
      return upload.single((options as FieldOptions).fieldName);
    case "array":
      return upload.array((options as FieldOptions).fieldName, (options as FieldOptions).maxCount);
    case "fields": {
      const fieldsOptions = (options as Array<FieldOptions>).map((opt) => ({
        name: opt.fieldName,
        maxCount: opt.maxCount,
      }));
      return upload.fields(fieldsOptions);
    }
    case "none":
      return upload.none();
    case "any":
      return upload.any();
    default:
      throw report.error(
        `Unsupported Multer method: ${method}`,
        StatusCode.InternalServerError,
        "multer-decorator",
      );
  }
}
