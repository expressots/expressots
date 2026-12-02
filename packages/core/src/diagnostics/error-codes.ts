/**
 * Catalogue of framework error codes.
 *
 * A code identifies one failure the framework itself raises. The wording
 * of a message can change between releases; its code does not, so tools,
 * tests and documentation refer to the code.
 *
 * Ranges:
 * - `EXP1xxx` dependency injection
 * - `EXP2xxx` HTTP and routing
 * - `EXP3xxx` validation
 * - `EXP4xxx` configuration and boot
 *
 * A code is never reused for a different failure, and an entry is never
 * removed while a supported release can still raise it.
 *
 * @public API
 */
export const frameworkErrorCodes = {
  EXP1001: {
    title: "Dependency is not bound",
    summary:
      "A class asked the container for a dependency that nothing provides.",
  },
  EXP1002: {
    title: "Constructor parameter type is unknown",
    summary:
      "The container cannot tell what to inject into a constructor parameter.",
  },
  EXP2001: {
    title: "Request body was not parsed",
    summary:
      "A handler asked for the request body, but no body parser handled the request.",
  },
  EXP2002: {
    title: "Unhandled error in a request handler",
    summary:
      "A handler or middleware threw an error that nothing in the application caught.",
  },
  EXP2003: {
    title: "Route not found",
    summary: "No route matches the request's method and path.",
  },
  EXP2004: {
    title: "Unsupported media type",
    summary:
      "The request's Content-Type is not one the route accepts with @Consumes().",
  },
  EXP3001: {
    title: "Body type is unknown at runtime",
    summary:
      "Validation is on, but the build did not record the type of a handler's body, so the type's rules are not applied.",
  },
  EXP3002: {
    title: "Validation package is not available",
    summary:
      "Validation is on, but a package it needs could not be loaded: a request for a class that declares rules is refused, because the rules cannot be applied.",
  },
  EXP3003: {
    title: "Request failed validation",
    summary:
      "A value in the request broke a rule of the schema or class it is validated against.",
  },
  EXP3004: {
    title: "No validator can apply the schema",
    summary:
      "A decorator names a schema for a value, and no registered adapter can apply it, so the request is refused.",
  },
  EXP4001: {
    title: "Port is in use",
    summary:
      "Another process is listening on the port the application was asked to listen on.",
  },
  EXP4002: {
    title: "Controller is in no module",
    summary:
      "A class decorated with @controller was loaded, and none of the modules given to configContainer() lists it.",
  },
} as const satisfies Record<string, FrameworkErrorCodeInfo>;

/**
 * What the catalogue records about one code.
 * @public API
 */
export interface FrameworkErrorCodeInfo {
  /** Short name of the failure. */
  readonly title: string;
  /** One sentence saying what went wrong. */
  readonly summary: string;
}

/**
 * A code from {@link frameworkErrorCodes}.
 * @public API
 */
export type FrameworkErrorCode = keyof typeof frameworkErrorCodes;
