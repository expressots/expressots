/* eslint-disable @typescript-eslint/no-unused-vars */
import express, {
  Application,
  NextFunction,
  Request,
  RequestHandler,
  Response,
  Router,
} from "express";
import {
  interfaces,
  Middleware as MiddlewareClass,
  ContentNegotiationService,
  CsvFormatter,
  JsonFormatter,
  PlainTextFormatter,
  XmlFormatter,
  YamlFormatter,
  GuardExecutor,
  ContextManager,
  findFlowTracker,
  NotFoundError,
  InterceptorExecutor,
  InterceptorRegistry,
  warnOfInterceptors,
  refuseInterceptors,
  refuseSkippedInterceptors,
  INTERCEPTOR_METADATA_KEY,
  FrameworkError,
  Logger,
  PROBLEM_JSON,
  errorTypeUri,
  getErrorHints,
  getDefaultSuggestionsConfig,
  formatSuggestions,
  isCheckRun,
  setProblemJson,
} from "@expressots/core";
import type { SuggestionsConfig } from "@expressots/core";
import type { InterceptorClass, IInterceptor } from "@expressots/core";
import { GuardContextFactory } from "./guard-context-factory.js";
import { BaseMiddleware } from "./base-middleware.js";
import { settleContentType } from "./content-type.js";
import {
  getControllersFromMetadata,
  getControllersFromContainer,
  selectControllers,
  type ControllerSelection,
  getControllerMetadata,
  getControllerMethodMetadata,
  getControllerParameterMetadata,
  instanceOfIHttpActionResult,
  getContentNegotiationMetadata,
} from "./utils.js";
import { getValidationMetadata } from "./validation-decorators.js";
import {
  TYPE,
  METADATA_KEY,
  DEFAULT_ROUTING_ROOT_PATH,
  PARAMETER_TYPE,
  DUPLICATED_CONTROLLER_NAME,
} from "./constants.js";
import { HttpResponseMessage } from "./httpResponseMessage.js";

import type {
  AuthProvider,
  BaseController,
  ConfigFunction,
  ControllerHandler,
  ControllerMethodMetadata,
  ExtractedParameters,
  HttpContext,
  IExpressoMiddleware,
  Middleware,
  NewableFunction,
  ParameterMetadata,
  Principal,
  RoutingConfig,
} from "./interfaces.js";
import type { OutgoingHttpHeaders } from "node:http";
import { countUploads, getRenderMetadata, isMulterMiddleware } from "./decorators.js";
import {
  isConditionalMiddleware,
  type ConditionalMiddlewareConfig,
} from "./conditional-middleware.js";
import { isComposedMiddleware, type ComposedMiddlewareConfig } from "./middleware-composition.js";
import { getControllerGuards, getMethodGuards } from "./guard-utils.js";
import { GuardMiddleware } from "./guard-middleware.js";

import { ValidationService } from "./validation-service.js";
import { refuseUnappliedRules, warnIfBodyNotParsed, warnIfNotValidated } from "./dev-warnings.js";
import { InterceptorMiddleware, createInterceptorMiddleware } from "./interceptor-middleware.js";
import { getHttpContext, setHttpContext } from "./http-context-store.js";
import { recordedError, callInstance, thrownError } from "./thrown-error.js";
import { dropView, trackViews, viewAnswer } from "./view-answer.js";
import { installRouteInfoAccessors, setRouteInfo, type RouteInfo } from "./route-info-store.js";

// Lazy-load route registry from @expressots/core. Static import because
// `getRouteRegistry` is part of the core's public surface; we just guard
// against it being undefined to keep this non-critical (suggestions are
// optional).
import { getRouteRegistry as coreGetRouteRegistry } from "@expressots/core";

function getRouteRegistryModule(): {
  getRouteRegistry: () => { register: (method: string, path: string, fullPath: string) => void };
} | null {
  if (typeof coreGetRouteRegistry !== "function") return null;
  return { getRouteRegistry: coreGetRouteRegistry };
}

/**
 * Properly join route path segments, handling:
 * - Controller "/" + method "/users" = "/users"
 * - Controller "/api" + method "users" = "/api/users"
 * - Controller "/api/" + method "/users" = "/api/users"
 * - Controller "/" + method "/" = "/"
 */
function joinRoutePaths(...segments: Array<string | undefined>): string {
  const parts: Array<string> = [];

  for (const segment of segments) {
    if (!segment || segment === "") continue;

    // For root path only, skip if we have parts
    if (segment === "/" && parts.length > 0) continue;

    // Remove trailing slash
    let cleaned = segment.endsWith("/") && segment.length > 1 ? segment.slice(0, -1) : segment;

    // Handle leading slash
    if (parts.length > 0) {
      // Ensure leading slash for non-first segments
      cleaned = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
    } else {
      // First segment - ensure starts with /
      cleaned = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
    }

    if (cleaned && cleaned !== "/") {
      parts.push(cleaned);
    } else if (parts.length === 0) {
      parts.push("/");
    }
  }

  if (parts.length === 0) return "/";

  // Join and normalize double slashes
  return parts.join("").replace(/\/+/g, "/");
}

/**
 * What a route's handler needs to know about the route on every request,
 * read from the decorators' metadata once, when the route is registered.
 */
interface RouteFacts {
  /** `Controller.method`, as the flow tracker and the warnings name it. */
  stepName: string;
  /** What `@Render` declared. Absent when the controller class is unknown. */
  render?: ReturnType<typeof getRenderMetadata>;
  /** What the content negotiation decorators declared. */
  negotiation?: ReturnType<typeof getContentNegotiationMetadata>;
  /** Whether a parameter names a schema, as in `@validatedBody(Schema)`. */
  hasValidatedParams: boolean;
}

const notAuthenticated = (): Promise<boolean> => Promise.resolve(false);

/**
 * The user of a request when there is no auth provider: nobody. The three
 * answers are the same for every request, so they are one function and
 * not three made per request.
 */
function anonymousPrincipal(): Principal {
  return {
    details: null,
    isAuthenticated: notAuthenticated,
    isInRole: notAuthenticated,
    isResourceOwner: notAuthenticated,
  };
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

/**
 * The framework's own formatters, which cannot read a stream. The exact class
 * counts: one of the application may extend it.
 */
const OWN_FORMATTERS: ReadonlyArray<unknown> = [
  JsonFormatter,
  XmlFormatter,
  CsvFormatter,
  YamlFormatter,
  PlainTextFormatter,
];

/**
 * Refuses what a `@StreamResponse()` route returned when it is a stream, or an
 * async iterator: JSON has neither. An object with data of its own is sent,
 * though it can be iterated too.
 */
function refuseReturnedStream(value: unknown, route: string): void {
  if (typeof value !== "object" || value === null || !(Symbol.asyncIterator in value)) return;
  // An iterator can have its methods as own keys: a compiled async generator does.
  const hasData = Object.values(value).some((item) => typeof item !== "function");
  if (!("pipe" in value) && hasData) return;
  throw new FrameworkError(
    `${route} has @StreamResponse() and returned a stream or an async iterator, which is not sent.`,
    "EXP2002",
    {
      requestedBy: route,
      why: "a returned value is sent as JSON, and a stream has none.",
      fix: 'write it in the handler, with @response() res as a parameter: await pipeline(Readable.from(rows), res.type("text/plain")), where pipeline is from "node:stream/promises", Readable from "node:stream", and rows gives text or bytes (for objects, JSON.stringify(row) + "\\n"). Or return an array.',
    },
  );
}

export class InversifyExpressServer {
  private _router: Router;
  /** The full path of each route of the controllers, once built. */
  readonly routes: Array<string> = [];
  /**
   * Says what is wrong with the interceptors of the routes (EXP4017), once
   * built. For the end of the start: its last hooks may still bind.
   */
  interceptorCheck: ((isStarting: boolean) => void) | undefined;
  private _container: interfaces.Container;
  private _app: Application;
  private _configFn!: ConfigFunction;
  private _errorConfigFn!: ConfigFunction;
  private _fallbackConfigFn?: ConfigFunction;
  private _routingConfig: RoutingConfig;
  private _AuthProvider!: new () => AuthProvider;
  private _forceControllers: boolean;
  private _controllerSelection: ControllerSelection | undefined;
  private _contentNegotiationService?: ContentNegotiationService;
  private _validationService?: ValidationService;
  private _problemJson = false;

  /**
   * Wrapper for the express server.
   *
   * @param container Container loaded with all controllers and their dependencies.
   * @param customRouter optional express.Router custom router
   * @param routingConfig optional interfaces.RoutingConfig routing config
   * @param customApp optional express.Application custom app
   * @param authProvider optional interfaces.AuthProvider auth provider
   * @param forceControllers optional boolean setting to force controllers (defaults do true)
   */
  constructor(
    container: interfaces.Container,
    customRouter?: Router | null,
    routingConfig?: RoutingConfig | null,
    customApp?: Application | null,
    authProvider?: (new () => AuthProvider) | null,
    forceControllers = true,
  ) {
    this._container = container;
    this._forceControllers = forceControllers;
    this._router = customRouter || Router();
    this._routingConfig = routingConfig || {
      rootPath: DEFAULT_ROUTING_ROOT_PATH,
    };
    this._app = customApp || express();
    // The route's controller, method and guards are read from the request
    // as `req.__expressots…`; they are served from beside it.
    installRouteInfoAccessors(this._app);
    if (authProvider) {
      this._AuthProvider = authProvider;
      container.bind<AuthProvider>(TYPE.AuthProvider).to(this._AuthProvider);
    }
  }

  /**
   * Sets the configuration function to be applied to the application.
   * Note that the config function is not actually executed until a call to
   * InversifyExpresServer.build().
   *
   * This method is chainable.
   *
   * @param fn Function in which app-level middleware can be registered.
   */
  public setConfig(fn: ConfigFunction): InversifyExpressServer {
    this._configFn = fn;
    return this;
  }

  /**
   * Sets the function that registers what answers when no route does. It runs
   * between the controllers and the 404.
   *
   * @internal
   */
  public setFallbackConfig(fn: ConfigFunction): InversifyExpressServer {
    this._fallbackConfigFn = fn;
    return this;
  }

  /**
   * Sets the error handler configuration function to be applied to the application.
   * Note that the error config function is not actually executed until a call to
   * InversifyExpressServer.build().
   *
   * This method is chainable.
   *
   * @param fn Function in which app-level error handlers can be registered.
   */
  public setErrorConfig(fn: ConfigFunction): InversifyExpressServer {
    this._errorConfigFn = fn;
    return this;
  }

  /**
   * Say whether the application answers errors with problem documents
   * (`setErrorHandler({ problemJson: true })`). A missing route and a
   * failed validation are then answered in that shape in every
   * environment.
   *
   * This method is chainable.
   *
   * @param enabled - Whether problem documents were asked for.
   */
  /**
   * Say which controllers this server registers: those the application's
   * modules list, or every controller that is loaded. Without it every
   * loaded controller is registered.
   *
   * @param selection - The listed controllers and what was asked for.
   */
  public setControllerSelection(selection: ControllerSelection): InversifyExpressServer {
    this._controllerSelection = selection;
    return this;
  }

  public setProblemJson(enabled: boolean): InversifyExpressServer {
    this._problemJson = enabled;
    this._validationService?.setProblemJson(enabled);
    setProblemJson(this._app, enabled);
    return this;
  }

  /**
   * Applies all routes and configuration to the server, returning the express application.
   */
  public build(): express.Application {
    trackViews(this._app, (message) => {
      const logger = this.resolveLogger();
      if (logger) logger.warn(message, "adapter-express");
      else console.warn(message);
    });

    // The very first middleware to be invoked: create an HttpContext per
    // request and attach it via a WeakMap (see ./http-context-store).
    // This is cheaper than the previous `Reflect.defineMetadata` call
    // because it bypasses reflect-metadata's string-keyed map.
    //
    // We use `app.use(handler)` (no path arg) which runs for every request
    // regardless of method or path — the same behavior as the previous
    // `app.all("*", ...)` registration but without a path-to-regexp pattern,
    // so it is forward-compatible with Express 5 / path-to-regexp v8.
    this._app.use((req: Request, res: Response, next: NextFunction) => {
      // With no auth provider there is no user to look up and nothing to
      // wait for: the context is made here and the request goes on in the
      // same tick, without a promise. The question is the one
      // `_getCurrentUser` asks, and it is asked for every request because
      // a provider can be bound after the server is built.
      if (this._AuthProvider === undefined && !this._container.isBound(TYPE.AuthProvider)) {
        try {
          setHttpContext(req, {
            container: this._container.createChild(),
            request: req,
            response: res,
            user: anonymousPrincipal(),
          });
        } catch (error) {
          next(thrownError(error));
          return;
        }
        next();
        return;
      }

      this._createHttpContext(req, res, next)
        .then((httpContext) => {
          setHttpContext(req, httpContext);
          next();
        })
        .catch((error) => next(thrownError(error)));
    });

    // register server-level middleware before anything else
    if (this._configFn) {
      this._configFn.apply(undefined, [this._app]);
    }

    this.registerControllers();

    this._fallbackConfigFn?.(this._app);

    this.registerNotFoundHandler();

    // register error handlers after controllers
    if (this._errorConfigFn) {
      this._errorConfigFn.apply(undefined, [this._app]);
    }

    return this._app;
  }

  /**
   * Install a catch-all 404 handler that runs after every registered route.
   *
   * When the user has the suggestions feature enabled (default in development),
   * this consults the route registry, computes "Did you mean ...?" suggestions
   * via `getErrorHints` from `@expressots/core`, logs them through the framework
   * Logger, and returns a structured RFC-7807-style JSON 404 instead of the
   * default Express HTML.
   *
   * Users who want the legacy Express HTML 404 can opt out by configuring the
   * Logger with `suggestions.enabled = false` (this also disables the JSON
   * envelope so they can install their own 404 handler in the error-config fn).
   *
   * @private
   */
  private registerNotFoundHandler(): void {
    this._app.use((req: Request, res: Response, next: NextFunction) => {
      if (res.headersSent) {
        return next();
      }

      const suggestionsConfig = this.resolveSuggestionsConfig();

      // Without suggestions (the default in production) Express answers,
      // unless the application asked for problem documents: then a
      // missing route is answered in that shape everywhere.
      if (!suggestionsConfig.enabled && !this._problemJson) {
        return next();
      }

      const requestedPath = req.originalUrl || req.url;
      const requestedMethod = req.method;

      const hints = suggestionsConfig.enabled
        ? getErrorHints(
            new Error(`Route '${requestedMethod} ${requestedPath}' not found`),
            {
              path: requestedPath,
              method: requestedMethod,
              statusCode: 404,
            },
            suggestionsConfig,
          )
        : [];

      if (hints.length > 0) {
        try {
          const formatted = formatSuggestions(hints);
          if (formatted) {
            const logger = this.resolveLogger();
            if (logger) {
              logger.warn(
                `Route not found: ${requestedMethod} ${requestedPath}${formatted}`,
                "router-404",
              );
            } else {
              console.warn(
                `[router-404] Route not found: ${requestedMethod} ${requestedPath}${formatted}`,
              );
            }
          }
        } catch {
          // Suggestion logging is best-effort; never fail the request because of it.
        }
      }

      const routeSuggestion = hints.find((hint) => hint.type === "route");
      const actionHint = hints.find((hint) => hint.type === "hint");

      const body: Record<string, unknown> = {
        type: errorTypeUri("not-found"),
        title: "Route Not Found",
        status: 404,
        detail: `Route '${requestedMethod} ${requestedPath}' does not exist`,
        instance: requestedPath,
        errorCode: "EXP2003",
        timestamp: new Date().toISOString(),
      };

      if (routeSuggestion?.routes && routeSuggestion.routes.length > 0) {
        body.suggestions = routeSuggestion.routes.map((suggestion) => ({
          method: suggestion.route.method,
          path: suggestion.route.fullPath || suggestion.route.path,
          similarity: Math.round(suggestion.similarity * 100),
          reason: suggestion.reason,
        }));
      } else if (actionHint?.actions && actionHint.actions.length > 0) {
        body.actions = actionHint.actions;
      }

      res.status(404).type(PROBLEM_JSON).json(body);
    });
  }

  /**
   * Resolve the user-configured suggestions config, falling back to the
   * env-aware default when the Logger is not bound or has no overrides.
   *
   * @private
   */
  private resolveSuggestionsConfig(): SuggestionsConfig {
    const fallback = getDefaultSuggestionsConfig();
    const logger = this.resolveLogger();
    if (!logger) {
      return fallback;
    }
    try {
      const loggerConfig = (
        logger as unknown as { getConfig?: () => { suggestions?: Partial<SuggestionsConfig> } }
      ).getConfig?.();
      if (loggerConfig?.suggestions) {
        return { ...fallback, ...loggerConfig.suggestions };
      }
    } catch {
      // Logger may not expose getConfig in older versions; fall through.
    }
    return fallback;
  }

  /**
   * Resolve the framework Logger from DI when available.
   *
   * @private
   */
  private resolveLogger(): Logger | undefined {
    try {
      // The `Logger` symbol is the constructor itself in our DI bindings.
      if (this._container.isBound(Logger)) {
        return this._container.get<Logger>(Logger);
      }
    } catch {
      // not bound yet
    }
    return undefined;
  }

  private registerControllers(): void {
    // Fake HttpContext is needed during registration
    this._container.bind<HttpContext>(TYPE.HttpContext).toConstantValue({} as HttpContext);

    // Initialize interceptor system if not already bound
    this.initializeInterceptorSystem();

    const constructors = selectControllers(getControllersFromMetadata(), this._controllerSelection);

    constructors.forEach((constructor) => {
      const { name } = constructor as { name: string };

      if (this._container.isBoundNamed(TYPE.Controller, name)) {
        throw new Error(DUPLICATED_CONTROLLER_NAME(name));
      }

      this._container
        .bind(TYPE.Controller)
        .to(constructor as new (...args: Array<unknown>) => unknown)
        .whenTargetNamed(name);
    });

    const controllers = getControllersFromContainer(this._container, this._forceControllers);
    const guardedRoutes: Array<string> = [];
    const interceptedRoutes = new Map<string, Array<unknown>>();
    const skippedBy: Array<unknown> = [];
    const uploadRoutes: Array<string> = [];

    controllers.forEach((controller: BaseController) => {
      const controllerMetadata = getControllerMetadata(controller.constructor);
      const methodMetadata = getControllerMethodMetadata(controller.constructor);
      const parameterMetadata = getControllerParameterMetadata(controller.constructor);

      if (controllerMetadata && methodMetadata) {
        const controllerMiddleware = this.resolveMiddleware(...controllerMetadata.middleware);

        methodMetadata.forEach((metadata: ControllerMethodMetadata) => {
          let paramList: Array<ParameterMetadata> = [];
          if (parameterMetadata) {
            paramList = parameterMetadata[metadata.key] || [];
          }
          const controllerClass = controller.constructor as NewableFunction;
          refuseUnappliedRules(controllerClass, metadata.key, this._validationService);
          warnIfNotValidated(controllerClass, metadata.key, this._validationService);

          // Create base handler
          let handler: express.RequestHandler = this.handlerFactory(
            (controllerMetadata.target as { name: string }).name,
            metadata.key,
            paramList,
            controller.constructor as NewableFunction, // Pass controller constructor for metadata
            metadata, // Pass method metadata for route-specific filters
          );

          // Wrap handler with interceptor middleware if interceptors are defined
          const interceptors = this.extractInterceptors(
            controller.constructor as NewableFunction,
            metadata.key,
          );

          if (interceptors.length > 0 && this.isInterceptorSystemReady()) {
            handler = this.wrapWithInterceptors(
              handler,
              controller.constructor as NewableFunction,
              metadata.key,
              skippedBy,
            );
          }

          const routeMiddleware = this.resolveMiddleware(...metadata.middleware);

          // Determine version: method-level version overrides controller-level version
          const version = metadata.version || controllerMetadata.version;
          const versionPrefix = version ? `/${version}` : "";

          // Properly join paths to avoid issues like "/api" + "users" = "/apiusers"
          const routePath = joinRoutePaths(versionPrefix, controllerMetadata.path, metadata.path);
          const fullPath = joinRoutePaths(this._routingConfig.rootPath, routePath);
          this.routes.push(fullPath);

          const route = `${metadata.method.toUpperCase()} ${fullPath} (${controllerClass.name}.${metadata.key})`;
          if (
            getControllerGuards(controllerClass).length > 0 ||
            getMethodGuards(controllerClass, metadata.key).length > 0
          ) {
            guardedRoutes.push(route);
          }
          if (interceptors.length > 0) interceptedRoutes.set(route, interceptors);
          const ownMiddleware = [...controllerMetadata.middleware, ...metadata.middleware];
          if (
            countUploads(controllerClass, metadata.key, ownMiddleware) > 0 &&
            this.hasUploadBefore(fullPath)
          ) {
            uploadRoutes.push(route);
          }

          // Register route for suggestions system (synchronous approach)
          try {
            const module = getRouteRegistryModule();
            if (module && module.getRouteRegistry) {
              const registry = module.getRouteRegistry();
              // In upper case, as the registry keeps it: it tells by that
              // whether it has the route, when an application starts again.
              registry.register(metadata.method.toUpperCase(), routePath, fullPath);
            }
          } catch {
            // Route registry not available, skip registration (non-critical)
            // This allows the app to work even if suggestions module isn't available
          }

          this._router[metadata.method](
            routePath,
            ...controllerMiddleware,
            ...routeMiddleware,
            handler,
          );
        });
      }
    });

    if (uploadRoutes.length > 0) {
      new Logger().warn(
        `this.Middleware.add() has an upload handler that also runs for ${uploadRoutes.join(", ")}, which ${uploadRoutes.length === 1 ? "has" : "have"} one too. The body of a request is read once: the one of the application reads the form, and the one of the route refuses the request. Keep one: take it out of this.Middleware.add(), or give it the path of the routes that have none: this.Middleware.add({ path: "/photos", middlewares: [upload.single("photo")] }). Limits for every @FileUpload() need no handler: this.Middleware.upload({ limits: { fileSize: 1000000 } }).`,
        "file-upload",
      );
    }
    this.refuseUnguardedRoutes(guardedRoutes);
    // What runs the interceptors is one object: no route has it, or all.
    const [firstRoute] = interceptedRoutes.keys();
    if (firstRoute) {
      if (!this.isInterceptorSystemReady())
        skippedBy.push(new Error("InterceptorExecutor or InterceptorMiddleware is not bound."));
      if (skippedBy.length > 0) refuseSkippedInterceptors(skippedBy[0], firstRoute);
      refuseInterceptors(interceptedRoutes);
      const check = (isStarting: boolean): void => {
        try {
          warnOfInterceptors(this._container, interceptedRoutes, isStarting);
        } catch {
          // It only informs: whatever fails in it, the application starts.
        }
      };
      // A check run ends before those hooks.
      if (isCheckRun()) check(false);
      else this.interceptorCheck = check;
    }

    this._app.use(this._routingConfig.rootPath, this._router);
  }

  /** Whether an upload handler of the application runs before the route of this path. */
  private hasUploadBefore(path: string): boolean {
    const { stack } = this._app.router as unknown as {
      stack: Array<{ handle: unknown; match(path: string): boolean }>;
    };
    return stack.some((layer) => isMulterMiddleware(layer.handle) && layer.match(path));
  }

  /** The router that has the controllers' routes, once built. */
  get router(): Router {
    return this._router;
  }

  /**
   * Stop the start when routes declare guards that could not run.
   *
   * @param guardedRoutes - Every route that declares a guard.
   * @throws FrameworkError EXP4004 when the guard system is not set up, and
   * EXP4019 when it refuses the application's guard cache.
   * @private
   */
  private refuseUnguardedRoutes(guardedRoutes: Array<string>): void {
    if (guardedRoutes.length === 0) return;

    const { problem, isSetUp, refusal } = this.resolveGuardMiddleware();
    if (refusal) throw refusal;
    if (!problem) return;

    throw new FrameworkError(
      guardedRoutes.length === 1
        ? `The route ${guardedRoutes[0]} declares a guard, and authorization is not set up.`
        : `${guardedRoutes.length} routes declare guards, and authorization is not set up: ${guardedRoutes.join(", ")}.`,
      "EXP4004",
      {
        why: `${problem}, so the guards could not run.`,
        fix: isSetUp
          ? "correct what the error in brackets names. If it is IScopeExtractor, bind your own before you call setupAuthorizationForExpress(), which then keeps it."
          : "import setupAuthorizationForExpress from @expressots/adapter-express and call it in configureServices(): setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, YourAuthProvider), where this.container is what configContainer() returned and YourAuthProvider is the class that tells who the caller is.",
      },
    );
  }

  /**
   * The middleware that runs a route's guards, or the reason there is none.
   * @private
   */
  private resolveGuardMiddleware(): {
    execute?: RequestHandler;
    problem?: string;
    /** Everything is bound, and creating it failed. */
    isSetUp?: boolean;
    /** Why it refuses the application's guard cache. It names the fix. */
    refusal?: FrameworkError;
  } {
    const missing = [GuardExecutor, GuardContextFactory, GuardMiddleware].filter(
      (service) => !this._container.isBound(service),
    );
    if (missing.length > 0) {
      return {
        problem: `${missing.map(({ name }) => name).join(", ")} not bound in the container`,
      };
    }
    try {
      return {
        execute: this._container.get<{ execute: RequestHandler }>(GuardMiddleware).execute,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        problem: `the guard system could not be created (${message.split("\n")[0]})`,
        isSetUp: true,
        refusal: error instanceof FrameworkError && error.code === "EXP4019" ? error : undefined,
      };
    }
  }

  /**
   * Initialize the interceptor system by binding required components
   * @private
   */
  private initializeInterceptorSystem(): void {
    try {
      // Bind InterceptorRegistry if not already bound
      if (!this._container.isBound(InterceptorRegistry)) {
        this._container.bind(InterceptorRegistry).toSelf().inSingletonScope();
      }

      // Bind InterceptorExecutor if not already bound
      if (!this._container.isBound(InterceptorExecutor)) {
        this._container.bind(InterceptorExecutor).toSelf().inSingletonScope();
      }

      // Bind InterceptorMiddleware if not already bound
      if (!this._container.isBound(InterceptorMiddleware)) {
        this._container.bind(InterceptorMiddleware).toSelf().inSingletonScope();
      }
    } catch {
      // A route that names interceptors refuses the start then (EXP4017)
    }
  }

  /**
   * Check if the interceptor system is properly initialized
   * @private
   */
  private isInterceptorSystemReady(): boolean {
    try {
      return (
        this._container.isBound(InterceptorExecutor) &&
        this._container.isBound(InterceptorMiddleware)
      );
    } catch {
      return false;
    }
  }

  /**
   * Extract interceptors from controller and method metadata
   * @private
   */
  private extractInterceptors(
    controllerClass: NewableFunction,
    methodName: string,
  ): Array<InterceptorClass | IInterceptor | unknown> {
    try {
      // Get controller-level interceptors
      const controllerInterceptors =
        (Reflect.getMetadata(
          INTERCEPTOR_METADATA_KEY.controllerInterceptors,
          controllerClass,
        ) as Array<InterceptorClass | IInterceptor | unknown>) || [];

      // Get method-level interceptors
      const methodInterceptors =
        (Reflect.getMetadata(
          INTERCEPTOR_METADATA_KEY.methodInterceptors,
          controllerClass,
          methodName,
        ) as Array<InterceptorClass | IInterceptor | unknown>) || [];

      // Combine: controller + method level
      return [...controllerInterceptors, ...methodInterceptors];
    } catch {
      return [];
    }
  }

  /**
   * Wrap a handler with interceptor middleware. The error that prevents it
   * is added to `skippedBy`.
   * @private
   */
  private wrapWithInterceptors(
    handler: express.RequestHandler,
    controllerClass: NewableFunction,
    methodName: string,
    skippedBy: Array<unknown>,
  ): express.RequestHandler {
    try {
      const interceptorMiddleware = createInterceptorMiddleware(
        this._container as unknown as interfaces.Container,
        controllerClass,
        methodName,
        handler as (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
      );

      return interceptorMiddleware as express.RequestHandler;
    } catch (error) {
      // The start is refused once every route is known
      skippedBy.push(error);
      return handler;
    }
  }

  /**
   * Checks if a middleware item is a class constructor (not an instance).
   * Handles classes that extend ExpressoMiddleware (which has abstract use method).
   * Note: Abstract methods don't exist at runtime, so we check for concrete implementations.
   */
  private isMiddlewareClass(
    middlewareItem: Middleware,
  ): middlewareItem is new () => IExpressoMiddleware {
    // Must be a function (class constructor)
    if (typeof middlewareItem !== "function") {
      return false;
    }

    // Must not be a conditional or composed middleware config
    if (isConditionalMiddleware(middlewareItem) || isComposedMiddleware(middlewareItem)) {
      return false;
    }

    // Must have a prototype
    if (middlewareItem.prototype === undefined) {
      return false;
    }

    // Check if it has a 'use' method in its prototype
    // Classes that extend ExpressoMiddleware must implement the abstract use() method
    // so it will be in the prototype at runtime
    const prototype = middlewareItem.prototype;

    // Check for 'use' method directly in prototype (most common case)
    if ("use" in prototype && typeof (prototype as { use?: unknown }).use === "function") {
      return true;
    }

    // Also check prototype chain in case use() is defined in a parent class
    // This handles cases where the method might be inherited (optimized: only if not found directly)
    let currentPrototype = Object.getPrototypeOf(prototype);
    while (currentPrototype && currentPrototype !== Object.prototype) {
      if (
        "use" in currentPrototype &&
        typeof (currentPrototype as { use?: unknown }).use === "function"
      ) {
        return true;
      }
      currentPrototype = Object.getPrototypeOf(currentPrototype);
    }

    return false;
  }

  private isExpressoMiddleware(middlewareItem: Middleware): middlewareItem is IExpressoMiddleware {
    return (
      typeof middlewareItem === "object" &&
      middlewareItem !== null &&
      "use" in middlewareItem &&
      typeof middlewareItem.use === "function" &&
      !isConditionalMiddleware(middlewareItem) &&
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      !this.isMiddlewareClass(middlewareItem as any)
    );
  }

  private resolveMiddleware(...middleware: Array<Middleware>): Array<express.RequestHandler> {
    return middleware.map((middlewareItem) => {
      // Handle composed middleware first (Phase 3: Middleware Composition)
      if (isComposedMiddleware(middlewareItem)) {
        return this.createComposedMiddlewareHandler(middlewareItem);
      }

      // Handle conditional middleware
      if (isConditionalMiddleware(middlewareItem)) {
        return this.createConditionalMiddlewareHandler(middlewareItem);
      }

      // Handle class constructors (Phase 2: Class Reference Support)
      if (this.isMiddlewareClass(middlewareItem)) {
        return this.createLazyMiddlewareHandler(middlewareItem);
      }

      if (this.isExpressoMiddleware(middlewareItem)) {
        // Returned, as a function returns its own: Express and the chain of
        // when(), combine() and sequence() answer a promise that rejects.
        return (req: Request, res: Response, next: NextFunction): void | Promise<void> =>
          callInstance(middlewareItem, "use", req, res, next);
      }

      if (!this._container.isBound(middlewareItem)) {
        return middlewareItem as express.RequestHandler;
      }

      type MiddlewareInstance = RequestHandler | BaseMiddleware;
      const middlewareInstance = this._container.get<MiddlewareInstance>(middlewareItem);

      if (middlewareInstance instanceof BaseMiddleware) {
        return (req: Request, res: Response, next: NextFunction): void | Promise<void> => {
          const mReq = this._container.get<BaseMiddleware>(middlewareItem);
          mReq.httpContext = this._getHttpContext(req);
          return callInstance(mReq, "handler", req, res, next);
        };
      }

      return middlewareInstance;
    });
  }

  /**
   * Creates a lazy middleware handler for class constructors.
   * Supports both container-bound middleware (via @provide()) and direct instantiation.
   *
   * Performance: container-bound middleware is looked up on every request, and a
   * request-scoped one is not the instance a controller gets; any other is made once.
   *
   * Note: If container resolution fails (e.g., base class missing @injectable()),
   * falls back to direct instantiation for backward compatibility.
   */
  private createLazyMiddlewareHandler(
    MiddlewareClass: new () => IExpressoMiddleware,
  ): express.RequestHandler {
    // Pre-check if container-bound at route registration time (performance optimization)
    const isContainerBound = this._container.isBound(MiddlewareClass);
    let containerResolutionFailed = false;

    // Cache instance for non-container-bound middleware (singleton per handler)
    // Container-bound middleware relies on container scoping (singleton/request scope)
    let cachedInstance: IExpressoMiddleware | undefined;

    return (req: Request, res: Response, next: NextFunction): void | Promise<void> => {
      try {
        let instance: IExpressoMiddleware;

        // Try container resolution first if bound and not previously failed
        if (isContainerBound && !containerResolutionFailed) {
          try {
            // Resolve from container (supports DI, scoping, etc.)
            // Container handles singleton/request scope automatically
            instance = this._container.get<IExpressoMiddleware>(MiddlewareClass);
          } catch (containerError) {
            // Container resolution failed (e.g., base class missing @injectable())
            // Mark as failed and fall back to direct instantiation
            containerResolutionFailed = true;
            try {
              // Create and cache instance if not already cached
              if (!cachedInstance) {
                cachedInstance = new MiddlewareClass();
              }
              instance = cachedInstance;
            } catch (instantiationError) {
              next(thrownError(instantiationError));
              return;
            }
          }
        } else {
          // Create instance directly (no DI support or container not available)
          // Cache instance for reuse across requests (singleton per handler)
          if (!cachedInstance) {
            try {
              cachedInstance = new MiddlewareClass();
            } catch (instantiationError) {
              next(thrownError(instantiationError));
              return;
            }
          }
          instance = cachedInstance;
        }

        // Execute middleware (supports both sync and async)
        // The middleware's use() method should call next() itself
        // We pass the next function directly - when middleware calls next(),
        // it will continue the Express middleware chain (or the composition chain)
        try {
          const result = instance.use(req, res, next);

          // Handle async middleware that returns a Promise
          // If it returns a Promise, return it so the chain can await it
          if (result !== undefined && result !== null) {
            const resultObj = result as unknown as { then?: unknown };
            if (
              typeof resultObj === "object" &&
              resultObj !== null &&
              "then" in resultObj &&
              typeof resultObj.then === "function"
            ) {
              // Return the Promise so the chain can await it
              // The middleware should have already called next(), but the chain
              // will wait for the Promise to resolve/reject
              // `then`, which the promise of any library has, and not `catch`.
              return (result as unknown as Promise<void>).then(undefined, (error) => {
                // If the Promise rejects and next() wasn't called with error, call it now
                next(thrownError(error));
              });
            }
          }
          // Synchronous middleware - returns void, chain relies on next() being called
        } catch (useError) {
          // If use() throws synchronously, pass error to next()
          next(thrownError(useError));
        }
      } catch (error) {
        // Catch any other errors
        next(thrownError(error));
      }
    };
  }

  /**
   * Creates a request handler for conditional middleware.
   * Evaluates the condition and executes the wrapped middleware if condition is true.
   */
  private createConditionalMiddlewareHandler(
    config: ConditionalMiddlewareConfig,
  ): express.RequestHandler {
    // Resolve the wrapped middleware once (at route registration time)
    const wrappedMiddlewareHandlers = this.resolveMiddleware(config.middleware);

    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      let conditionResult: boolean;
      try {
        // Evaluate the condition (supports both sync and async)
        conditionResult = await config.condition(req);
      } catch (error) {
        next(thrownError(error));
        return;
      }

      try {
        // Determine if middleware should execute based on condition and skipOnFalse flag
        const shouldExecute = config.skipOnFalse !== false ? conditionResult : !conditionResult;

        if (shouldExecute) {
          // Condition met, execute the wrapped middleware, one or several.
          // The chain passes a throw and a rejected promise on as errors.
          await this.executeMiddlewareChain(wrappedMiddlewareHandlers, req, res, next);
        } else {
          // Condition not met, skip middleware and continue to next middleware in route
          next();
        }
      } catch (error) {
        // What a middleware passed to next(), or an error
        next(error);
      }
    };
  }

  /**
   * Creates a request handler for composed middleware (Phase 3: Middleware Composition).
   * Executes all middleware in the composition sequentially.
   * Both 'combine' and 'sequence' types behave the same way - they execute middleware
   * sequentially and propagate errors normally (Express handles errors via next(error)).
   *
   * @param config - ComposedMiddlewareConfig containing the middleware array and type
   * @returns Express RequestHandler
   */
  private createComposedMiddlewareHandler(
    config: ComposedMiddlewareConfig,
  ): express.RequestHandler {
    // Resolve all middleware in the composition to Express RequestHandlers
    const resolvedHandlers = config.middleware.flatMap((mw) => this.resolveMiddleware(mw));

    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (resolvedHandlers.length === 0) {
          // No middleware to execute, just continue
          next();
          return;
        }

        // Execute all middleware sequentially
        // Both 'combine' and 'sequence' use the same execution logic
        // Express's error handling (via next(error)) naturally stops execution
        await this.executeMiddlewareChain(resolvedHandlers, req, res, next);
      } catch (error) {
        // If execution throws an error, pass it to Express error handler
        next(error);
      }
    };
  }

  /**
   * Executes a chain of middleware handlers sequentially.
   * Each middleware calls next() to proceed to the next one.
   * Handles both synchronous and asynchronous middleware.
   * An error after the chain has gone on cannot be answered any more, and is logged.
   */
  private executeMiddlewareChain(
    handlers: Array<express.RequestHandler>,
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      let index = 0;
      let settled = false;
      let answered: unknown;

      const fail = (error: unknown): void => {
        if (!settled) {
          settled = true;
          answered = error;
          reject(error);
        } else if (error !== answered && error !== "route" && error !== "router") {
          (this.resolveLogger() ?? new Logger()).error(
            "A middleware failed after the request had gone on",
            "adapter-express",
            error,
          );
        }
      };

      const runNext = (err?: unknown): void => {
        if (err) {
          fail(err);
          return;
        }

        if (index >= handlers.length) {
          // All middleware executed successfully, call Express next() to continue to route handler
          settled = true;
          next();
          resolve();
          return;
        }

        const handler = handlers[index++];

        try {
          // Only next() continues the chain, as in Express. A handler whose
          // promise resolves without it has answered the request, or will:
          // going on would run the route it refused.
          const result = handler(req, res, (err?: unknown) => {
            // Without an error, proceed to next middleware
            runNext(err);
          });

          // A rejected promise is an error like a thrown one.
          if (result !== undefined && result !== null) {
            const resultObj = result as unknown as { then?: unknown };
            if (
              typeof resultObj === "object" &&
              resultObj !== null &&
              "then" in resultObj &&
              typeof resultObj.then === "function"
            ) {
              (result as unknown as Promise<unknown>).then(undefined, (error) =>
                fail(thrownError(error)),
              );
            }
          }
        } catch (error) {
          fail(thrownError(error));
        }
      };

      runNext();
    });
  }

  private copyHeadersTo(headers: OutgoingHttpHeaders, target: Response): void {
    for (const name of Object.keys(headers)) {
      const headerValue = headers[name];

      target.append(name, typeof headerValue === "number" ? headerValue.toString() : headerValue);
    }
  }

  private async handleHttpResponseMessage(
    message: HttpResponseMessage,
    res: express.Response,
  ): Promise<void> {
    this.copyHeadersTo(message.headers, res);

    if (message.content !== undefined) {
      this.copyHeadersTo(message.content.headers, res);

      // If the content is a number, ensure we change it to a string, else our content is
      // treated as a statusCode rather than as the content of the Response
      const content = await message.content.readAsync();
      settleContentType(res);
      res.status(message.statusCode).send(content);
    } else {
      res.sendStatus(message.statusCode);
    }
  }

  private handlerFactory(
    controllerName: string,
    key: string,
    parameterMetadata: Array<ParameterMetadata>,
    controllerConstructor?: NewableFunction,
    methodMetadata?: ControllerMethodMetadata,
  ): RequestHandler {
    // Extract guards from controller and method metadata
    const controllerGuards = controllerConstructor
      ? getControllerGuards(controllerConstructor)
      : [];
    const methodGuards = controllerConstructor ? getMethodGuards(controllerConstructor, key) : [];
    const allGuards = [...controllerGuards, ...methodGuards];

    // Without it the start is refused (EXP4004). A handler made any other
    // way answers 500: a guarded route never runs without its guards.
    const guardMiddleware =
      allGuards.length > 0 ? this.resolveGuardMiddleware().execute : undefined;
    let missingGuardsLogged = false;

    // @Consumes() metadata declared on the route handler, resolved once at
    // route-build time. Requests carrying a body with a non-matching
    // Content-Type are rejected with 415 before guards or validation run.
    const consumesTypes: Array<string> | undefined = controllerConstructor
      ? (Reflect.getMetadata(METADATA_KEY.consumes, controllerConstructor.prototype, key) as
          Array<string> | undefined)
      : undefined;

    // Read once here, where they used to be read on every request: what
    // the route renders, how its response is negotiated, and whether any
    // of its parameters names a schema.
    const prototype = controllerConstructor?.prototype as object | undefined;
    const facts: RouteFacts = {
      stepName: `${controllerName}.${key}`,
      render: prototype ? getRenderMetadata(prototype, key) : undefined,
      negotiation: prototype ? getContentNegotiationMetadata(prototype, key) : undefined,
      hasValidatedParams: controllerConstructor
        ? getValidationMetadata(controllerConstructor, key).length > 0
        : false,
    };

    // What the exception filters and the guards read about this route,
    // built once: it is the same for every request the route handles.
    const routeInfo: RouteInfo | undefined = controllerConstructor
      ? Object.freeze({
          controller: controllerConstructor,
          method: key,
          controllerName,
          controllerGuards,
          methodGuards,
        })
      : undefined;

    // Create handler function
    const handler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        // Enforce @Consumes() before any further processing
        if (consumesTypes && consumesTypes.length > 0) {
          const contentType = req.headers["content-type"];
          if (contentType && !req.is(consumesTypes)) {
            res
              .status(415)
              .type(PROBLEM_JSON)
              .json({
                type: errorTypeUri("unsupported-media-type"),
                title: "Unsupported Media Type",
                status: 415,
                detail: `Content-Type "${contentType}" is not supported by this route. Supported: ${consumesTypes.join(", ")}`,
                instance: req.path,
                errorCode: "EXP2004",
              });
            return;
          }
        }

        // Say which route is handling the request. The exception filters
        // and the guards read it as `req.__expressotsController` and its
        // siblings, which are accessors over this (see route-info-store).
        if (routeInfo) {
          setRouteInfo(req, routeInfo);
        }

        if (allGuards.length > 0 && !guardMiddleware) {
          if (!missingGuardsLogged) {
            missingGuardsLogged = true;
            const message = `${facts.stepName} declares guards, and authorization is not set up: its requests are answered with 500. Call setupAuthorizationForExpress() in configureServices(). Code: EXP4004`;
            const logger = this.resolveLogger();
            if (logger) logger.error(message, "adapter-express");
            else console.error(message);
          }
          res
            .status(500)
            .type(PROBLEM_JSON)
            .json({
              type: errorTypeUri("internal-server-error"),
              title: "Internal Server Error",
              status: 500,
              detail: "This route cannot be served: its authorization is not set up.",
              instance: req.path,
              errorCode: "EXP4004",
            });
          return;
        }

        // Execute guard middleware if guards exist
        if (guardMiddleware) {
          // Both are waited for, so that next.handle() of an interceptor ends
          // when the route has: the guards, then the handler they let through.
          let handled: Promise<void> | undefined;
          await guardMiddleware(req, res, (err?: unknown) => {
            if (err) {
              next(err);
              return;
            }
            // Guards passed, continue to route handler
            handled = this.executeRouteHandler(
              req,
              res,
              next,
              controllerName,
              key,
              parameterMetadata,
              controllerConstructor,
              facts,
            );
          });
          await handled;
          return;
        }

        // No guards, execute route handler directly
        await this.executeRouteHandler(
          req,
          res,
          next,
          controllerName,
          key,
          parameterMetadata,
          controllerConstructor,
          facts,
        );
      } catch (error) {
        next(thrownError(error));
      }
    };

    return handler;
  }

  private async executeRouteHandler(
    req: Request,
    res: Response,
    next: NextFunction,
    controllerName: string,
    key: string,
    parameterMetadata: Array<ParameterMetadata>,
    controllerConstructor?: NewableFunction,
    facts: RouteFacts = {
      // A caller that did not read them at registration: read here, and
      // leave what the controller instance carries to be read from it.
      stepName: `${controllerName}.${key}`,
      hasValidatedParams: controllerConstructor
        ? getValidationMetadata(controllerConstructor, key).length > 0
        : false,
    },
  ): Promise<void> {
    // Get request ID for flow tracking
    const requestContext = ContextManager.getCurrentContext();
    const requestId = requestContext?.requestId;
    const flowTracker = requestId ? findFlowTracker(requestId) : undefined;
    const controllerStepName = facts.stepName;

    try {
      let args = this.extractParameters(req, res, next, parameterMetadata);
      warnIfBodyNotParsed(req, parameterMetadata, controllerStepName);
      const httpContext = this._getHttpContext(req);
      httpContext.container.bind<HttpContext>(TYPE.HttpContext).toConstantValue(httpContext);

      // Validate parameters if validation service is enabled
      const validationService = this.getValidationService();
      if (validationService?.isEnabled() && controllerConstructor) {
        if (facts.hasValidatedParams) {
          // Start validation step only if there are validated parameters
          if (flowTracker?.isEnabled()) {
            flowTracker.startStep("validation", `Validation: ${controllerName}.${key}`);
          }

          const validatedArgs = await validationService.validateParameters(
            req,
            res,
            controllerConstructor,
            key,
            args as Array<unknown>,
          );

          if (validatedArgs === null) {
            // Validation failed, response already sent
            // Create a validation error to store on request
            const validationError = new Error("Validation failed");
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (req as any).__expressotsFlowError = validationError;

            if (flowTracker?.isEnabled()) {
              flowTracker.failStep(validationError);
            }
            return;
          }

          // End validation step
          if (flowTracker?.isEnabled()) {
            flowTracker.endStep("success");
          }

          args = validatedArgs as ExtractedParameters;
        } else if (validationService.appliesWithoutSchema()) {
          // No parameter names a schema. The service can still have work:
          // inferring one from the parameter types, or detecting fields.
          // When it has neither, calling it would wait for nothing.
          const validatedArgs = await validationService.validateParameters(
            req,
            res,
            controllerConstructor,
            key,
            args as Array<unknown>,
          );

          if (validatedArgs === null) {
            // Smart detection found validation errors
            return;
          }

          args = validatedArgs as ExtractedParameters;
        }
      }

      // Start controller step
      if (flowTracker?.isEnabled()) {
        flowTracker.startStep("controller", controllerStepName, {
          controller: controllerName,
          method: key,
        });
      }

      // invoke controller's action
      const controller = httpContext.container.getNamed<BaseController>(
        TYPE.Controller,
        controllerName,
      );
      // Most handlers return a value. Waiting on one that is not a
      // promise only puts the response off to a later tick.
      const returned = (controller[key] as ControllerHandler)(...args) as unknown;
      const value = isPromiseLike(returned) ? await returned : returned;

      // End controller step
      if (flowTracker?.isEnabled()) {
        flowTracker.endStep("success");
      }

      // The handler called res.render(): the view is the answer.
      const view = viewAnswer(res);
      if (view) {
        await view;
        return;
      }

      const { template, defaultData } = facts.render ?? getRenderMetadata(controller, key);

      if (template) {
        // A handler that answered itself, as with a redirect, has no view.
        if (!res.headersSent) {
          const data = value || defaultData || {};
          settleContentType(res);
          res.render(template, data as Record<string, unknown>);
          await viewAnswer(res);
        }
      } else if (value instanceof HttpResponseMessage) {
        await this.handleHttpResponseMessage(value, res);
      } else if (instanceOfIHttpActionResult(value)) {
        const httpResponseMessage = await value.executeAsync();
        await this.handleHttpResponseMessage(httpResponseMessage, res);
      } else if (value instanceof Function) {
        value();
      } else if (!res.headersSent) {
        // Smart response handling: Auto-404 for GET requests returning null/undefined
        // This is a common pattern where null means "resource not found"
        if (value === null || value === undefined) {
          const method = req.method.toUpperCase();

          // For GET requests, null/undefined typically means "not found"
          // For DELETE requests, undefined means "successfully deleted" (204 No Content is already set)
          if (method === "GET") {
            // Extract resource info from path for helpful error message
            const pathParts = req.path.split("/").filter(Boolean);
            const resource = pathParts[pathParts.length - 2] || "Resource";
            // Express 5's path-to-regexp v8 widens param values to
            // `string | string[]` because array-style params are now first
            // class. Coerce to string for the NotFoundError signature.
            const rawId = req.params?.id ?? pathParts[pathParts.length - 1];
            const id = Array.isArray(rawId) ? rawId.join("/") : rawId;

            throw new NotFoundError(resource, id);
          }

          // For other methods (DELETE, PUT, PATCH), undefined is valid (204 No Content)
          // The HttpStatusCodeMiddleware already sets appropriate status codes
          if (method !== "DELETE" && method !== "PUT" && method !== "PATCH") {
            // For POST or other methods with null/undefined, send empty response
            res.end();
          }
          // For DELETE/PUT/PATCH, the middleware already set 204, just end the response
          else {
            res.end();
          }
        } else {
          // Try content negotiation if enabled
          const cnMetadata = facts.negotiation ?? getContentNegotiationMetadata(controller, key);
          const contentNegotiationService = this.getContentNegotiationService();

          if (contentNegotiationService?.isEnabled()) {
            const types = cnMetadata.accept || cnMetadata.produces;
            if (cnMetadata.streamResponse) {
              // A formatter of the application can read a stream.
              const negotiated = contentNegotiationService.negotiate(req, types);
              if (OWN_FORMATTERS.includes(negotiated?.formatter.constructor)) {
                refuseReturnedStream(value, controllerStepName);
              }
            }
            const handled = await contentNegotiationService.handleResponse(
              req,
              res,
              value,
              types,
              cnMetadata.formatOptions,
            );

            if (handled) {
              return; // Response already sent
            }
          }

          // Fallback to default behavior (backward compatible)
          if (cnMetadata.streamResponse) refuseReturnedStream(value, controllerStepName);
          settleContentType(res);
          res.send(value);
        }
      }
    } catch (err) {
      dropView(res);
      // Store error on request for flow tracking
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (req as any).__expressotsFlowError = recordedError(err);

      // End controller step with failure if not already ended
      if (flowTracker?.isEnabled()) {
        const currentFlow = flowTracker.getFlow();
        const lastStep = currentFlow.steps[currentFlow.steps.length - 1];
        if (lastStep && lastStep.name === controllerStepName && lastStep.status === "success") {
          // Step was already ended, don't end again
        } else {
          flowTracker.failStep(err instanceof Error ? err : undefined);
        }
      }
      next(thrownError(err));
    }
  }

  private _getHttpContext(req: express.Request): HttpContext {
    return getHttpContext(req) as HttpContext;
  }

  /**
   * Sets the content negotiation service instance.
   * @param service - Content negotiation service instance
   */
  public setContentNegotiationService(service: ContentNegotiationService): void {
    this._contentNegotiationService = service;
  }

  /**
   * Gets the content negotiation service if available.
   * @returns Content negotiation service or undefined
   */
  private getContentNegotiationService(): ContentNegotiationService | undefined {
    return this._contentNegotiationService;
  }

  /**
   * Sets the validation service instance.
   * @param service - Validation service instance
   */
  public setValidationService(service: ValidationService): void {
    this._validationService = service;
    service.setProblemJson(this._problemJson);
  }

  /**
   * Gets the validation service if available.
   * @returns Validation service or undefined
   */
  private getValidationService(): ValidationService | undefined {
    return this._validationService;
  }

  private async _createHttpContext(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<HttpContext> {
    const principal = await this._getCurrentUser(req, res, next);
    return {
      // We use a childContainer for each request so we can be
      // sure that the binding is unique for each HTTP request
      container: this._container.createChild(),
      request: req,
      response: res,
      user: principal,
    };
  }

  private async _getCurrentUser(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<Principal> {
    // Check if AuthProvider is available (either via constructor or bound via setupAuthorizationForExpress)
    if (this._AuthProvider !== undefined || this._container.isBound(TYPE.AuthProvider)) {
      const authProvider = this._container.get<AuthProvider>(TYPE.AuthProvider);
      return authProvider.getUser(req, res, next);
    }
    return anonymousPrincipal();
  }

  private extractParameters(
    req: Request,
    res: Response,
    next: NextFunction,
    params: Array<ParameterMetadata>,
  ): ExtractedParameters {
    const args: Array<unknown> = [];
    if (!params || !params.length) {
      return [req, res, next];
    }

    params.forEach(({ type, index, parameterName, injectRoot }) => {
      switch (type) {
        case PARAMETER_TYPE.REQUEST:
          args[index] = req;
          break;
        case PARAMETER_TYPE.NEXT:
          args[index] = next;
          break;
        case PARAMETER_TYPE.PARAMS:
          args[index] = this.getParam(req, "params", injectRoot, parameterName);
          break;
        case PARAMETER_TYPE.QUERY:
          args[index] = this.getParam(req, "query", injectRoot, parameterName);
          break;
        case PARAMETER_TYPE.BODY:
          args[index] = req.body;
          break;
        case PARAMETER_TYPE.HEADERS:
          args[index] = this.getParam(req, "headers", injectRoot, parameterName);
          break;
        case PARAMETER_TYPE.COOKIES:
          args[index] = this.getParam(req, "cookies", injectRoot, parameterName);
          break;
        case PARAMETER_TYPE.PRINCIPAL:
          args[index] = this._getPrincipal(req);
          break;
        default:
          args[index] = res;
          break; // response
      }
    });

    args.push(req, res, next);
    return args;
  }

  private getParam(
    source: Request,
    paramType: "params" | "query" | "headers" | "cookies",
    injectRoot: boolean,
    name?: string,
  ): Record<string, unknown> | unknown | undefined {
    const key = paramType === "headers" ? name?.toLowerCase() : name;
    const param = source[paramType] as Record<string, unknown>;

    if (injectRoot) {
      return param;
    }

    return param && key ? param[key] : undefined;
  }

  private _getPrincipal(req: express.Request): Principal | null {
    return this._getHttpContext(req).user;
  }
}
