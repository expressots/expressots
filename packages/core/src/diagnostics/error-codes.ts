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
    title: "Dependencies of a class cannot be read",
    summary:
      "The container cannot tell what a class needs: a constructor parameter or property does not say what to inject, the class or one it extends has no decorator, or it takes fewer arguments than the class it extends. A parameter without @inject() can get the argument of another one.",
  },
  EXP1003: {
    title: "Singleton injects a request-scoped provider",
    summary:
      "A provider created once per application injects one created per request, which would leak one request's state into the next.",
    preview: true,
  },
  EXP1004: {
    title: "Dependency cycle",
    summary:
      "Two or more providers need each other, so none of them can be created first.",
    preview: true,
  },
  EXP1005: {
    title: "inject() called outside the application",
    summary:
      "inject() was called somewhere the container is not creating a provider or controller, so there is nothing to inject from.",
    preview: true,
  },
  EXP1006: {
    title: "Provider listed twice",
    summary:
      "Two modules provide the same token, so it is not clear which one the application should use.",
    preview: true,
  },
  EXP1007: {
    title: "Guarded route with no authenticator",
    summary:
      "A route has guards, which need to know who is calling, and createApp() was given no authenticate. Or what it was given is no class with authenticate(request), such as a plain function or an instance of a class.",
    preview: true,
  },
  EXP1008: {
    title: "Event handler made per request",
    summary:
      "An event handler (@onEvent) is created per request or per injection, and a handler needs an instance that lives as long as the application.",
    preview: true,
  },
  EXP1009: {
    title: "Route that can never answer",
    summary:
      "An earlier route takes every request this one could answer: the same path, or one with a parameter or a wildcard, such as /users/:id before /users/me. createApp() stops. List the other one first, or delete one.",
    preview: true,
  },
  EXP1010: {
    title: "Controller field shared between requests",
    summary:
      "A controller made once per application holds an array, object, Map or Set that a request could change, so one caller's data could reach the next: createApp() stops instead.",
    preview: true,
  },
  EXP1011: {
    title: "Sign-in is not configured",
    summary:
      "The sign-in is missing a secret or was given a setting it cannot use, so the application does not start.",
    preview: true,
  },
  EXP1012: {
    title: "A v4 name without v4's package",
    summary:
      "The code uses a name of ExpressoTS v4, and @expressots/core is v5 since 5.0: install @expressots/compat under core's name to stay on v4, or move the code to v5.",
    preview: true,
  },
  EXP1013: {
    title: "More than one binding matches",
    summary:
      "A class asked the container for one dependency, and two or more bindings can provide it.",
  },
  EXP1014: {
    title: "The application has no container",
    summary:
      "createTestApp() found no container in the application, so it could not register the mocks and overrides it was given.",
  },
  EXP1015: {
    title: "Test request that was never sent",
    summary:
      "A test gave a request of createTestApp() expectations and did not call execute(), so nothing was sent or checked: cleanup() throws after it has cleaned up.",
    preview: true,
  },
  EXP1016: {
    title: "Entry of a module does nothing",
    summary:
      "A module lists something that cannot do what it is there for: a provider without useClass, useValue or useFactory, a misspelt key, a factory that gives a promise, a class with routes and no @controller(), or a controller without a route. `expressots check` reports it.",
    preview: true,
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
  EXP2005: {
    title: "No authenticated caller",
    summary:
      "A route's guards need an authenticated caller, and the request has none.",
    preview: true,
  },
  EXP2006: {
    title: "Caller not allowed",
    summary: "A route's guards refused the authenticated caller.",
    preview: true,
  },
  EXP2007: {
    title: "Sign-in refused",
    summary:
      "A sign-in did not finish: it expired, was started in another browser, was cancelled, or the account may not sign in.",
    preview: true,
  },
  EXP2008: {
    title: "Sign-in provider failed",
    summary:
      "The sign-in provider did not answer, refused the application, or sent an ID token that did not pass the checks.",
    preview: true,
  },
  EXP3001: {
    title: "Parameter is not validated",
    summary:
      "A validated decorator such as @validatedBody() names no schema and nothing else says what to check, or validation is on and the build did not record the type of a handler's body. The value is accepted unchecked.",
  },
  EXP3002: {
    title: "Validation package is not available",
    summary:
      "A route is validated by a class, but class-validator or class-transformer could not be loaded, so its rules cannot be applied. The start is refused.",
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
      "A class decorated with @controller is listed by none of the modules given to configContainer(), or to createApp() in v5.",
  },
  EXP4003: {
    title: "Application did not start",
    summary:
      "A provider's bootstrap() failed, so the application answers no request until it is restarted.",
    preview: true,
  },
  EXP4006: {
    title: "Option is not valid",
    summary:
      "A function or a route was given an option it does not have, or a value it cannot use. The message names both. It stops the start, or answers 500 when it happens during a request.",
  },
  EXP4007: {
    title: "Not possible on a v5 test application",
    summary:
      "A test asked createTestApp() or its result for something a v5 application does not have, such as an HTTP server or a provider replaced after the start.",
    preview: true,
  },
  EXP4008: {
    title: "Environment is not valid",
    summary:
      "A variable or .env file that envFileConfig of bootstrap() asks for is missing, or in v5 defineEnv() found variables that are missing or that its schema refuses, or cannot use the schema, so the application does not start.",
  },
  EXP4004: {
    title: "Guarded route without authorization set up",
    summary:
      "A route or controller declares a guard, and the application never set up the system that runs guards, so it refuses to start.",
  },
  EXP4005: {
    title: "CORS allows credentials for any origin",
    summary:
      "The CORS settings combine credentials with an origin setting that accepts every origin, so the application refuses to start.",
  },
  EXP4009: {
    title: "Class registered twice",
    summary:
      "Two decorators register one class with the container, such as @provide() and @controller(), so its file stops the start when it is loaded.",
  },
  EXP4010: {
    title: "Preset overrides drop security settings",
    summary:
      "Only in version 4: the security in the overrides of applyPreset() replaces the preset's and leaves out settings the preset has, such as its rate limit. Since 5.0 the two are merged.",
  },
  EXP4011: {
    title: "Package of a security middleware is not installed",
    summary:
      "security() or a preset asks for helmet, cors or express-rate-limit, and the package is not installed, so that middleware is not applied.",
  },
  EXP4012: {
    title: "The csrf option does nothing",
    summary:
      "security() was given csrf, which the framework does not implement, so requests are not checked for CSRF.",
  },
  EXP4013: {
    title: "Custom scopes are refused",
    summary:
      'A class is registered with a custom scope, such as @provideInScope(X, "tenant"). It would have one instance for the whole application, shared by all requests and all users.',
  },
  EXP4014: {
    title: "Middleware path fits no route",
    summary:
      "this.Middleware.add() was given a path that no route of the application has, so its middleware runs for none of them. A path Express cannot read refuses the start.",
  },
  EXP4015: {
    title: "createTestApp() cannot do what an option asks",
    summary:
      "A mock, a hook or shutdown: true was given that createTestApp() cannot carry out. As a warning: skipModules or enableLogging was given, which do nothing.",
  },
  EXP4016: {
    title: "Authenticator gave an error or an object without details",
    summary:
      "authenticate() returned an error, or an object that has no details or a promise as its details, so it does not say who is calling, and the request is refused with a 500. Throw the error, do not return it, and await what goes into details.",
    preview: true,
  },
  EXP4017: {
    title: "Interceptor does not run as written",
    summary:
      "A route names an interceptor that cannot run, or creating what runs them failed, and the start is refused. As a warning: the constructor of a class outside the container gets undefined for what it asks for.",
  },
  EXP4018: {
    title: "Two versions of v4 in one application",
    summary:
      "@expressots/compat 5 is installed beside an @expressots/adapter-express below 5, which brings a core 4 of its own. Each reads only its own decorators, so an @OnEvent handler would be lost without a word.",
  },
  EXP4019: {
    title: "A class extends GuardCache",
    summary:
      "A class that extends GuardCache overrides get(), set() or clearScope(). It is taken for the built-in cache, whose results are kept with each request, so the method would never be called.",
  },
  EXP4021: {
    title: "No CORS origin is named",
    summary:
      "security() or a preset was given no cors.origin, or one without a value, such as an environment variable that is not set. Browsers refuse other websites the answers of the application. Up to version 4, leaving it out accepted every origin.",
  },
  EXP4022: {
    title: "Compat is installed under core's name",
    summary:
      "The project is on v5, and @expressots/compat, the API of v4, is what node_modules has as @expressots/core. An install can keep it there after an upgrade. `expressots check` reports it.",
    preview: true,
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
  /**
   * Raised only by the v5 preview in `@expressots/core/next`. Such codes are
   * documented with the v5 `AGENTS.md`, not in the tables v4 projects read.
   */
  readonly preview?: true;
}

/**
 * A code from {@link frameworkErrorCodes}.
 * @public API
 */
export type FrameworkErrorCode = keyof typeof frameworkErrorCodes;
