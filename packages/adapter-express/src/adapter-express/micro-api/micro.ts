import {
  Logger,
  PROBLEM_JSON,
  errorTypeUri,
  problemFromError,
  problemInstance,
  sendProblem,
  setProblemJson,
  getRouteRegistry,
  getErrorHints,
  getDefaultSuggestionsConfig,
  formatSuggestions,
  isCheckRun,
  isProductionEnvironment,
  isWithheld,
  logRefusedRequest,
} from "@expressots/core";
import { IConsoleMessage } from "@expressots/shared";
import express from "express";
import { Server } from "http";
import { disableBuffering } from "../log-buffer.js";
import {
  initializeStudio,
  stopStudio,
  isStudioEnabled as checkStudioEnabled,
  getStudioAgent,
  reportStudioRuntimeInfo,
  rescanStudioRoutes,
} from "../studio/index.js";
import { SERVERLESS_HOST_SETTING } from "./serverless/serverless-app.js";
import { finishMicroCheckRun } from "./micro-check-run.js";
import { settleContentType } from "../express-utils/content-type.js";
import { createDefaultErrorHandler } from "../express-utils/default-error-handler.js";
import { exitProcess } from "../express-utils/exit-process.js";
import { normalizePrefix } from "../express-utils/path-middleware.js";
import { thrownError } from "../express-utils/thrown-error.js";
import { inTurns } from "../express-utils/turns.js";
import { withUnreadBodyHeaders } from "../express-utils/unread-body-headers.js";

/**
 * Minimal configuration for micro API
 * @public API
 */
export interface MicroConfig {
  /** Disable automatic JSON parsing (default: true) */
  autoParseJson?: boolean;
  /** Global route prefix (e.g., "/api") */
  globalPrefix?: string;
  /** Show startup banner (default: true) */
  showBanner?: boolean;
  /** Application environment. Auto-detected from NODE_ENV if not provided. */
  environment?: string;
  /** Studio Agent configuration. Auto-enabled in development when the package is installed. */
  studio?: {
    /** Explicitly enable/disable Studio (default: auto-detect in development) */
    enabled?: boolean;
    /** WebSocket port for the Studio Agent (default: 3334) */
    port?: number;
    /** Path to the SQLite database (default: ".studio/studio.db") */
    dbPath?: string;
    /** Service name shown in Studio (default: "expressots-micro") */
    serviceName?: string;
  };
}

/**
 * The request a route handler of `micro()` gets. It is `express.Request` under
 * a name of this package: the declarations of an application that exports its
 * `micro()` name it, and need no package below `@types/express` (TS2742).
 * @public API
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the name is the point
export interface MicroRequest extends express.Request {}

/**
 * Route handler that can return a value or use res directly
 */
type RouteHandler<TRequest extends express.Request = express.Request> = (
  req: TRequest,
  res: express.Response,
  next: express.NextFunction,
) => unknown | Promise<unknown>;

/**
 * Middleware type (Express-compatible)
 */
type Middleware = express.RequestHandler | express.ErrorRequestHandler;

/**
 * How a micro application answers errors, for `setErrorHandler()`.
 */
export interface MicroErrorHandlerOptions {
  /**
   * Answer every failure as an RFC 9457 problem document
   * (`application/problem+json`), in every environment: an error a route
   * throws and a request for a route that does not exist. An unexpected
   * error is answered with 500 and logged; its message is sent outside
   * production only.
   */
  problemJson?: boolean;
}

/**
 * Pure simplicity micro API interface
 *
 * `TRequest` is the request type route handlers receive. It defaults to
 * `express.Request`; serverless adapters that decorate the request (for
 * example `CloudflareRequest<Env>`) can be named here so handlers are typed
 * without casts.
 * @public API
 */
export interface MicroApp<TRequest extends express.Request = MicroRequest> {
  /** Register a GET route */
  get(path: string, ...handlers: [...Array<Middleware>, RouteHandler<TRequest>]): this;

  /** Register a POST route */
  post(path: string, ...handlers: [...Array<Middleware>, RouteHandler<TRequest>]): this;

  /** Register a PUT route */
  put(path: string, ...handlers: [...Array<Middleware>, RouteHandler<TRequest>]): this;

  /** Register a PATCH route */
  patch(path: string, ...handlers: [...Array<Middleware>, RouteHandler<TRequest>]): this;

  /** Register a DELETE route */
  delete(path: string, ...handlers: [...Array<Middleware>, RouteHandler<TRequest>]): this;

  /** Add global middleware */
  use(...middleware: Array<Middleware>): this;
  use(path: string, ...middleware: Array<Middleware>): this;

  /**
   * Set how errors are answered: with a handler of your own, or with
   * `{ problemJson: true }` for the framework's problem documents. An object
   * without `problemJson` sets nothing, and a warning says so.
   */
  setErrorHandler(handler: express.ErrorRequestHandler | MicroErrorHandlerOptions): this;

  /** Start listening for requests */
  listen(port: number | string, appInfo?: IConsoleMessage): Promise<void>;

  /** Get the underlying HTTP server (null before listen resolves) */
  getHttpServer(): Server | null;

  /** Get the Express app instance (for advanced use) */
  getApp(): express.Application;

  /** Configure Studio integration (call before listen) */
  setStudio(config: NonNullable<MicroConfig["studio"]>): this;

  /** Check if Studio Agent is currently enabled */
  isStudioEnabled(): boolean;
}

/**
 * Create a new micro API instance
 *
 * @example
 * ```typescript
 * const app = micro();
 * app.get("/", () => "Hello World");
 * app.listen(3000);
 * ```
 *
 * @param config - Optional configuration
 * @returns MicroApp instance
 * @public API
 */
export function micro<TRequest extends express.Request = MicroRequest>(
  config?: MicroConfig,
): MicroApp<TRequest> {
  // Disable the banner-first log buffering; micro() has no banner system.
  // Imported from ./log-buffer directly rather than via AppExpress: pulling
  // in AppExpress for this one call dragged the whole DI/full-framework
  // stack into every micro build (141 KiB gzip on a Worker).
  // This restores normal console output for micro API users
  disableBuffering();

  const app = express();
  setProblemJson(app, false);
  const logger = new Logger();
  const prefix = normalizePrefix(config?.globalPrefix);
  const globalPrefix = prefix === "/" ? "" : prefix;
  let httpServer: Server;
  let errorHandler: express.ErrorRequestHandler | null = null;
  let problemJson = false;
  let studioConfig: NonNullable<MicroConfig["studio"]> = config?.studio ?? {};

  // Lazy proxy for the Studio Agent middleware. Installed at position 0 so
  // it always runs before route handlers — even though initializeStudio()
  // is only called in listen(). Once the agent starts, it sets the real
  // handler; until then the proxy is a no-op pass-through.
  let studioMiddlewareDelegate: express.RequestHandler | null = null;
  app.use((req, res, next) => {
    if (studioMiddlewareDelegate) {
      return studioMiddlewareDelegate(req, res, next);
    }
    next();
  });

  // Finalize the middleware stack on the first request. `listen()` also calls
  // this, but serverless adapters consume `getApp()` and never call `listen()`
  // — so without a lazy trigger the 404 fallback and setErrorHandler would be
  // dead on Cloudflare, Vercel and Lambda. Registered here, ahead of user
  // routes, so that by the time a request falls through the stack the
  // terminal handlers have been appended.
  app.use((_req, _res, next) => {
    finalize();
    next();
  });

  // Auto-enable JSON parsing by default.
  //
  // The parsers are wrapped rather than registered directly: on a serverless
  // runtime that synthesises a mock request, body-parser reaches for
  // `req.socket` and throws on *every* request, including GETs with no body.
  // The adapter sets SERVERLESS_HOST_SETTING at construction, and these stand
  // down — the adapter has already parsed the body by then, so nothing is
  // lost. The wrapper name matters: it must not collide with the names
  // `prepareServerlessApp` rejects, or micro's own parsers would trip its
  // guard.
  if (config?.autoParseJson !== false) {
    const parsers = [express.json(), express.urlencoded({ extended: true })];

    for (const parser of parsers) {
      app.use(function expressotsAutoParser(req, res, next) {
        if (app.get(SERVERLESS_HOST_SETTING)) {
          return next();
        }
        return parser(req, res, next);
      });
    }
  }

  /**
   * Wrap handler to auto-send return values
   */
  const wrapHandler = (handler: RouteHandler<TRequest>): express.RequestHandler => {
    return async (req, res, next) => {
      try {
        // The adapter for the target runtime is what decorates the request
        // (e.g. cloudflareAdapter adds `cloudflare` and `services`); the
        // route only names the shape it expects.
        const result = await handler(req as TRequest, res, next);

        // If response already sent, don't send again
        if (res.headersSent) {
          return;
        }

        // Auto-send return values
        if (result !== undefined) {
          settleContentType(res);
          if (typeof result === "string") {
            res.send(result);
          } else {
            res.json(result);
          }
        }
      } catch (error) {
        next(thrownError(error));
      }
    };
  };

  /**
   * Register a route with Express-style middleware ordering
   */
  const route = (
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    ...handlers: [...Array<Middleware>, RouteHandler<TRequest>]
  ): MicroApp<TRequest> => {
    const fullPath = `${globalPrefix}${path.startsWith("/") ? path : `/${path}`}`;
    const handler = handlers.pop() as RouteHandler<TRequest>;
    const middleware = handlers as Array<Middleware>;

    app[method](fullPath, ...middleware, wrapHandler(handler));
    logger.info(`Route ${method.toUpperCase()} '${fullPath}' registered`, "micro");

    // Register in the suggestions engine so 404s can produce "Did you mean ...?"
    try {
      getRouteRegistry().register(method.toUpperCase(), fullPath, fullPath);
    } catch {
      // Suggestions registry is optional; never fail registration because of it.
    }

    return microApp;
  };

  /**
   * Install a catch-all 404 fallback that mirrors the behavior of the full
   * inversify-express-server: log "Did you mean ...?" via the framework Logger
   * and respond with a structured RFC-7807-style JSON body.
   *
   * Skipped entirely when the suggestion engine is disabled (the env-aware
   * default disables it in NODE_ENV=production).
   */
  const installNotFoundHandler = (): void => {
    app.use((req, res, next) => {
      if (res.headersSent) {
        return next();
      }

      const requestedPath = req.originalUrl || req.url;
      const requestedMethod = req.method;

      const body: Record<string, unknown> = {
        type: errorTypeUri("not-found"),
        title: "Route Not Found",
        status: 404,
        detail: `Route '${requestedMethod} ${requestedPath}' does not exist`,
        instance: requestedPath,
        errorCode: "EXP2003",
        timestamp: new Date().toISOString(),
      };

      const suggestionsConfig = getDefaultSuggestionsConfig();
      if (suggestionsConfig.enabled) {
        const hints = getErrorHints(
          new Error(`Route '${requestedMethod} ${requestedPath}' not found`),
          {
            path: requestedPath,
            method: requestedMethod,
            statusCode: 404,
          },
          suggestionsConfig,
        );

        if (hints.length > 0) {
          try {
            const formatted = formatSuggestions(hints);
            if (formatted) {
              logger.warn(
                `Route not found: ${requestedMethod} ${requestedPath}${formatted}`,
                "router-404",
              );
            }
          } catch {
            // best-effort logging
          }

          const routeSuggestion = hints.find((hint) => hint.type === "route");
          const actionHint = hints.find((hint) => hint.type === "hint");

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
        }
      }

      if (problemJson) {
        res.status(404).type(PROBLEM_JSON).json(body);
      } else {
        res.status(404).type("json").json(body);
      }
    });
  };

  /**
   * Append the terminal middleware — the 404 fallback and the error handler —
   * exactly once, whatever is hosting the app.
   *
   * This used to live inline in `listen()`, which meant every serverless
   * target silently lost both: adapters consume `getApp()` and never listen.
   * `setErrorHandler` type-checked and did nothing, and unmatched routes fell
   * through to whatever the adapter did on its own.
   */
  /**
   * Answer an error as a problem document, in every environment. An error
   * meant for the client (an `AppError`, or one with a status and
   * `expose: true`) keeps its status and message. Any other keeps a 4xx
   * status it carries, or is a 500, and has its message sent outside
   * production only. A 500, and an error whose message is not sent, is logged.
   * A body or a path that cannot be read is logged as a warning of one line.
   */
  const answerWithProblem: express.ErrorRequestHandler = (err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }
    const path = problemInstance(req.originalUrl || req.url);
    const problem = problemFromError(err, {
      instance: path,
      exposeUnexpected: !isProductionEnvironment(),
    });
    sendProblem(res, problem);
    if (problem.status >= 500 || isWithheld(err)) {
      logger.error(`Unhandled error in ${req.method} ${path ?? ""}`, "micro", err);
    } else {
      logRefusedRequest(err, req, "micro");
    }
  };

  let finalized = false;
  const finalize = (): void => {
    if (finalized) {
      return;
    }
    finalized = true;

    // 404 fallback first, so unmatched routes get suggestions instead of
    // falling through to Express's default HTML — or worse, to a regular
    // middleware that arity-confused its way into running on every request.
    installNotFoundHandler();

    // Then the error handler, always registered with 4 arity so Express
    // recognises it as error-handling regardless of whether the user wrote
    // `(err, req, res)` or `(err, req, res, next)`. Without the wrapper,
    // Express would treat a 3-arg user handler as ordinary middleware and run
    // it on every request, swallowing 404s and crashing when the user calls
    // `res.status(...)` (positional `res` would actually be Express's `next`).
    //
    // Registered unconditionally and resolved at call time, so
    // `setErrorHandler()` still takes effect when it is called after the
    // stack has been finalized.
    //
    // With no handler set, the answer is the one an application class
    // gets: a problem document outside production, and in production
    // `next(err)`, which leaves Express's own response exactly as it was.
    const defaultErrorHandler = createDefaultErrorHandler(logger, {
      register: "app.setErrorHandler({ problemJson: true })",
      context: "micro",
    });
    const wrappedErrorHandler: express.ErrorRequestHandler = (err, req, res, next) => {
      if (errorHandler) {
        return errorHandler(err, req, res, next);
      }
      if (problemJson) {
        return answerWithProblem(err, req, res, next);
      }
      return defaultErrorHandler(err, req, res, next);
    };
    app.use(wrappedErrorHandler);
  };

  /**
   * Handle server shutdown. In development, exit immediately for fast
   * hot-reload. In production, drain connections before exiting.
   */
  const handleExit = (): void => {
    const environment = config?.environment || process.env.NODE_ENV || "development";

    void stopStudio();

    if (environment === "development") {
      exitProcess(0);
    }

    if (httpServer) {
      httpServer.close(() => exitProcess(0));
      setTimeout(() => exitProcess(0), 5000).unref();
    } else {
      exitProcess(0);
    }
  };

  const microApp: MicroApp<TRequest> = {
    get: (path, ...handlers) => route("get", path, ...handlers),
    post: (path, ...handlers) => route("post", path, ...handlers),
    put: (path, ...handlers) => route("put", path, ...handlers),
    patch: (path, ...handlers) => route("patch", path, ...handlers),
    delete: (path, ...handlers) => route("delete", path, ...handlers),

    use(...args: Array<unknown>) {
      if (typeof args[0] === "string") {
        app.use(args[0], ...(args.slice(1) as Array<Middleware>).flatMap(withUnreadBodyHeaders));
      } else {
        app.use(...(args as Array<Middleware>).flatMap(withUnreadBodyHeaders));
      }
      return microApp;
    },

    setErrorHandler(handler) {
      if (typeof handler === "function") {
        errorHandler = handler;
        problemJson = false;
      } else {
        errorHandler = null;
        problemJson = handler.problemJson === true;
        if (handler.problemJson === undefined) {
          logger.warn(
            "setErrorHandler() was given neither a function nor problemJson, so it sets nothing: errors are answered as without the call. Write app.setErrorHandler({ problemJson: true }) for problem documents, or app.setErrorHandler((err, req, res, next) => { ... }) for a handler of your own. Or remove the call.",
            "micro",
          );
        }
      }
      setProblemJson(app, problemJson);
      return microApp;
    },

    async listen(port, appInfo) {
      const normalizedPort = typeof port === "string" ? parseInt(port, 10) : port;
      const listenStartedAt = Date.now();

      // A check run stops here: the routes are registered, and nothing
      // that listens is started, Studio included.
      if (isCheckRun()) {
        finalize();
        return finishMicroCheckRun(app);
      }

      // Initialize Studio Agent. The agent's middleware is registered via
      // app.use() inside initializeStudio, but that lands AFTER the user's
      // routes in the Express stack. Our lazy proxy (installed at position 0
      // during micro() creation) ensures CORS headers are injected before
      // any route handler sends a response.
      const studioStarted = await initializeStudio(app, {
        ...studioConfig,
        serviceName: studioConfig.serviceName ?? "expressots-micro",
        appPort: normalizedPort,
        globalPrefix: globalPrefix || undefined,
      });

      if (studioStarted) {
        const agent = getStudioAgent();
        if (agent) {
          studioMiddlewareDelegate = agent.createMiddleware();
        }
      }

      // Append the 404 fallback and error handler. Idempotent, so a request
      // that already triggered the lazy finalize does not double-register.
      finalize();

      return new Promise((resolve, reject) => {
        httpServer = app.listen.call(inTurns(app), normalizedPort, async () => {
          const address = httpServer.address();
          const actualPort =
            typeof address === "object" && address?.port ? address.port : normalizedPort;

          if (config?.showBanner !== false) {
            const name = appInfo?.appName || "ExpressoTS Micro";
            const version = appInfo?.appVersion || "1.0.0";
            const environment = config?.environment || process.env.NODE_ENV || "development";
            logger.info(
              `${name} version ${version} is running on port ${actualPort} - Environment: ${environment}`,
              "micro",
            );
          }

          // Push runtime info to Studio Agent now that we know the actual port
          reportStudioRuntimeInfo({
            appPort: actualPort,
            globalPrefix: globalPrefix || undefined,
            startupMs: Date.now() - listenStartedAt,
          });

          // Re-scan routes so Studio sees the fully-populated Express router
          void rescanStudioRoutes();

          // Handle graceful shutdown
          (["SIGTERM", "SIGHUP", "SIGBREAK", "SIGQUIT", "SIGINT"] as Array<NodeJS.Signals>).forEach(
            (signal) => {
              process.on(signal, handleExit);
            },
          );

          resolve();
        });

        httpServer.on("error", (error) => {
          logger.error(`Server error: ${error.message}`, "micro");
          reject(error);
        });
      });
    },

    getHttpServer() {
      return httpServer ?? null;
    },

    getApp() {
      return app;
    },

    setStudio(cfg) {
      studioConfig = cfg;
      return microApp;
    },

    isStudioEnabled() {
      return checkStudioEnabled();
    },
  };

  return microApp;
}
