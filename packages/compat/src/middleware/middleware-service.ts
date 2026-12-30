import {
  ErrorRequestHandler,
  static as expressStatic,
  json,
  NextFunction,
  Request,
  RequestHandler,
  RequestParamHandler,
  Response,
  Router,
  urlencoded,
} from "express";

import { injectable } from "../di/inversify.js";
import { isPromise } from "../di/utils/async.js";
import defaultErrorHandler, {
  problemErrorHandler,
} from "../error/error-handler-middleware.js";
import { problemInstance, sendRefusal } from "../error/problem.js";
import { ErrorHandlerOptions, IMiddleware } from "./middleware-interface.js";
import { ExceptionHandlerMiddleware } from "../error/exception-handler-middleware.js";
import { Logger } from "../provider/logger/logger.provider.js";
import { multer } from "./interfaces/multer.interface.js";
import { ServeStaticOptions } from "./interfaces/serve-static.interface.js";
import { middlewareNameOf } from "./known-middleware.js";
import {
  middlewareResolver,
  isMiddlewareAvailable,
  isPackageAvailable,
  resolvePackage,
  getResolverStartupWarnings,
  clearResolverStartupWarnings,
} from "./middleware-resolver.js";
import {
  getMiddlewareRegistry,
  MiddlewareEntry as RegistryEntry,
} from "./middleware-registry.js";
import { refuseMissingSecret } from "./session-secret.js";
import { runWhen } from "./run-middleware.js";
import { staticHeaders } from "./static-headers.js";
import {
  warnOfCsrfOption,
  warnOfMissingPackages,
} from "./security-warnings.js";
import { setGlobalUploadConfig } from "./upload-registry.js";
import type {
  ParseOptions,
  MiddlewareLoggerConfig,
  LoggerImplementation,
  SecurityConfig,
  SecurityPreset,
  CompressConfig,
  SessionConfig as V4SessionConfig,
  UploadConfig,
  UploadHandler,
  StaticConfig,
  MiddlewareConfig as V4MiddlewareConfig,
  OptimizationConfig,
  PipelineAnalysis,
  Recommendation,
} from "./middleware-config.js";
import { ContentNegotiationService } from "./content-negotiation/content-negotiation-service.js";
import { ContentNegotiationOptions } from "./interfaces/content-negotiation.interface.js";
import type { ValidationConfig } from "../provider/validation/validation.interface.js";
import {
  MiddlewareProfiler,
  MiddlewareMetrics,
  ProfilerStats,
} from "./middleware-profiler.js";

/**
 * ExpressHandler Type
 *
 * The ExpressHandler type is a union type that represents various types of Express middleware functions.
 * It can be one of the following types:
 * - express.ErrorRequestHandler: Handles errors in the middleware pipeline.
 * - express.RequestParamHandler: Handles parameters in the middleware pipeline.
 * - express.RequestHandler: General request handler.
 * - undefined: Represents the absence of a handler.
 */
export type ExpressHandler =
  ErrorRequestHandler | RequestParamHandler | RequestHandler | undefined;

/** The options of `express-rate-limit` that say what a request over the limit gets. */
interface RateLimitAnswer {
  message?: unknown;
  handler?: (
    req: Request,
    res: Response,
    next: NextFunction,
    options: { statusCode: number; message: string },
  ) => void;
}

/**
 * Expresso middleware interface.
 */
interface IExpressoMiddleware {
  use(req: Request, res: Response, next: NextFunction): Promise<void> | void;
}

/**
 * Abstract class for creating custom Expresso middleware.
 *
 * @layer public
 * @audience application-developers
 * @concept custom-middleware
 * @difficulty intermediate
 *
 * @summary Quick Start
 * Create custom middleware classes by extending this abstract class.
 *
 * @example
 * ```typescript
 * class AuthMiddleware extends ExpressoMiddleware {
 *   use(req: Request, res: Response, next: NextFunction): void {
 *     const token = req.headers.authorization;
 *     if (!token) {
 *       return res.status(401).json({ error: "Unauthorized" });
 *     }
 *     next();
 *   }
 * }
 *
 * // Use in application
 * services.Middleware.add(new AuthMiddleware());
 * ```
 *
 * @layer internal
 * @audience framework-developers
 *
 * **Internal Behavior**
 * - Provides `name` getter (returns constructor name)
 * - Abstract `use()` method must be implemented
 * - Compatible with Express middleware signature
 *
 * @see {@link IMiddleware.add} for adding middleware
 *
 * @public API
 */
@injectable()
export abstract class ExpressoMiddleware implements IExpressoMiddleware {
  get name(): string {
    return this.constructor.name;
  }

  abstract use(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> | void;
}

/**
 * MiddlewareOptions Type
 *
 * The MiddlewareOptions type represents arguments that can be passed to a middleware function.
 * It can either be a expressjs request handler function, a middleware configuration object that is composed by a route and an expressjs handler or
 */
export type MiddlewareOptions =
  ExpressHandler | MiddlewareConfig | IExpressoMiddleware;

/**
 * MiddlewareConfig Interface
 *
 * The MiddlewareConfig interface specifies the structure for middleware configuration objects.
 * - path: Optional. The route path for which the middleware is configured.
 * - middlewares: An array of ExpressHandler types that make up the middleware pipeline for the route specified by 'path'.
 */
type MiddlewareConfig = {
  path?: string;
  middlewares: Array<ExpressHandler | IExpressoMiddleware>;
};

/**
 * Middleware category for banner display and organization.
 * @public API
 */
export type MiddlewareCategory =
  | "parser"
  | "security"
  | "logging"
  | "validation"
  | "error"
  | "session"
  | "static"
  | "other";

/**
 * Enhanced middleware entry with metadata for introspection.
 * @public API
 */
export interface MiddlewareEntry {
  /** Display name of the middleware */
  name: string;
  /** Whether this is a built-in or custom middleware */
  type: "built-in" | "custom";
  /** Category for organization */
  category: MiddlewareCategory;
  /** Order in the pipeline (0-based) */
  order: number;
  /** Route path (or "Global" for global middleware) */
  path: string;
  /** The actual middleware */
  middleware: ExpressHandler | MiddlewareConfig | IExpressoMiddleware;
}

/**
 * MiddlewarePipeline Interface
 *
 * The MiddlewarePipeline interface represents the metadata and actual middleware to be executed in a middleware pipeline.
 * - order: The insertion order of the middleware (for stable sorting).
 * - middleware: Can be either an ExpressHandler function or a MiddlewareConfig object defining a more complex middleware setup.
 */
interface MiddlewarePipeline {
  /** Insertion order for stable sorting */
  order: number;
  /** The middleware handler or config */
  middleware: ExpressHandler | MiddlewareConfig | IExpressoMiddleware;
  /** Middleware name for lookup. No two entries have the same one. */
  name?: string;
  /** The name before a further entry with it got a number, without its path. */
  baseName?: string;
  /** Middleware category */
  category?: MiddlewareCategory;
  /** Whether this is built-in */
  isBuiltIn?: boolean;
  /** Condition function for conditional middleware */
  condition?: (req: Request) => boolean;
}

/**
 * Middleware pipeline info for banner display.
 * @public API
 */
export interface MiddlewarePipelineInfo {
  /** Total middleware count */
  total: number;
  /** Middleware entries */
  entries: Array<MiddlewareEntry>;
  /** Middleware count by category */
  byCategory: Record<MiddlewareCategory, number>;
}

/**
 * MiddlewareType Enum
 *
 * The MiddlewareType enum represents the various types of middleware that can be added to the middleware collection.
 * - Config: Middleware configuration object.
 * - ExpressHandler: Express request handler function.
 * - IExpressoMiddleware: Custom Expresso middleware.
 */
enum MiddlewareType {
  Config,
  ExpressHandler,
  IExpressoMiddleware,
}

/**
 * Mapping of known middleware names to categories.
 */
const MIDDLEWARE_CATEGORIES: Record<string, MiddlewareCategory> = {
  // Parsers
  jsonParser: "parser",
  urlencodedParser: "parser",
  bodyParser: "parser",
  cookieParser: "parser",
  // Security
  cors: "security",
  helmet: "security",
  rateLimit: "security",
  // Session
  session: "session",
  cookieSession: "session",
  // Logging
  morgan: "logging",
  RequestLoggingMiddleware: "logging",
  // Static
  serveStatic: "static",
  serveFavicon: "static",
  // Compression/Other
  compression: "other",
  multer: "other",
};

/**
 * Conditional middleware configuration.
 * @public API
 */
export interface ConditionalMiddlewareConfig {
  /** The middleware handler */
  middleware: ExpressHandler;
  /** Condition function - middleware runs only if this returns true */
  condition: (req: Request) => boolean;
  /** Optional name for the middleware */
  name?: string;
  /** Optional category */
  category?: MiddlewareCategory;
}

/** The method of `Middleware` that takes the options of a built-in one. */
const CONFIGURED_BY: Record<string, string> = {
  jsonParser: "parse",
  urlencodedParser: "parse",
  cookieParser: "parse",
  helmet: "security",
  cors: "security",
  rateLimit: "security",
  compression: "compress",
  cookieSession: "session",
  session: "session",
};

/**
 * What to do when a built-in middleware is there already.
 *
 * @param name - The name of the built-in one.
 * @param listed - Its name in the pipeline, `name (2)` beside another of it.
 */
function fixForSecondCall(name: string, listed: string): string {
  if (name === "serveStatic") {
    return "Its folder is not served: give it a prefix, or add it with this.Middleware.add(express.static(folder)).";
  }
  if (name === "spa-fallback") {
    return "Its page is not sent: give it a prefix of its own.";
  }
  if (name === "customLogger") {
    return "Add this logger with this.Middleware.add().";
  }
  const method = CONFIGURED_BY[name];
  const together = method
    ? `Give all options in one this.Middleware.${method}() call, or in the overrides of this.Middleware.applyPreset(), or`
    : "To replace it,";
  return `${together} call this.Middleware.remove("${listed}") before this one.`;
}

/**
 * A path in the form in which two are compared: `api`, `/api` and `/api/` are
 * one path. Without a path it is empty.
 */
function pathKey(path: unknown): string {
  if (!path) return "";
  if (Array.isArray(path)) return path.map(pathKey).join(" ");
  if (path instanceof RegExp) return `RegExp ${path}`;
  const own = String(path)
    .replace(/\/{2,}/g, "/")
    .replace(/^\/|\/$/g, "");
  return `/${own}`;
}

/**
 * Whether this is an upload handler of multer, as `upload.single("file")` and
 * `this.Middleware.upload().single("file")` make it. It reads the whole body.
 */
function isUploadHandler(middleware: unknown): boolean {
  return (
    typeof middleware === "function" && middleware.name === "multerMiddleware"
  );
}

/** Whether every request for the second path is one for the first, too. */
function coversPath(first: unknown, second: unknown): boolean {
  const [outer, inner] = [pathKey(first), pathKey(second)];
  return (
    outer === "" ||
    outer === inner ||
    inner.startsWith(outer === "/" ? outer : `${outer}/`)
  );
}

/** The names of an entry's middleware, for one without a path. */
function namesOf(middlewares: MiddlewareConfig["middlewares"]): string {
  return middlewares
    .map((fn) => (typeof fn === "function" ? fn.name : fn?.constructor?.name))
    .filter((n) => n && n !== "anonymous" && n !== "")
    .join(", ");
}

/** The handlers that `addHealthCheck()` made. */
const healthHandlers = new WeakSet<object>();

/**
 * Category icons for visual pipeline display.
 */
const CATEGORY_ICONS: Record<MiddlewareCategory, string> = {
  parser: "📦",
  security: "🔒",
  logging: "📝",
  validation: "✅",
  error: "⚠️",
  session: "🔑",
  static: "📁",
  other: "⚙️",
};

/**
 * Middleware service for managing Express middleware pipeline.
 *
 * @layer public
 * @audience application-developers
 * @concept middleware-management
 * @difficulty beginner
 *
 * @summary Quick Start
 * Configure and manage middleware for your ExpressoTS application.
 *
 * @example
 * ```typescript
 * @provide(App)
 * export class App extends AppExpress {
 *   configureServices(services: IService): void {
 *     // Add built-in middleware
 *     services.Middleware.addCors();
 *     services.Middleware.addBodyParser();
 *     services.Middleware.addHelmet();
 *
 *     // Add custom middleware
 *     services.Middleware.add((req, res, next) => {
 *       // Custom logic
 *       next();
 *     });
 *   }
 * }
 * ```
 *
 * **Features:**
 * - Built-in middleware helpers (CORS, Helmet, Body Parser, etc.)
 * - Custom middleware support
 * - Middleware presets for common configurations
 * - Conditional middleware execution
 * - Content negotiation
 * - Request validation
 * - Performance profiling
 *
 * @layer internal
 * @audience framework-developers
 *
 * **Internal Architecture**
 *
 * Middleware service:
 * - Maintains ordered pipeline array
 * - Uses Map for O(1) middleware lookup
 * - Caches sorted pipeline for performance
 * - Supports conditional middleware execution
 * - Integrates with middleware resolver for auto-discovery
 *
 * **Design Decisions**
 * - Singleton pattern (one instance per app)
 * - Ordered pipeline (insertion order preserved)
 * - Cached sorting (invalidated on changes)
 * - Built-in middleware auto-discovery
 *
 * @see {@link IMiddleware} for interface definition
 * @see {@link middlewareResolver} for middleware resolution
 *
 * @layer advanced
 * @audience power-users
 *
 * **Advanced Usage**
 *
 * Conditional middleware:
 * ```typescript
 * services.Middleware.addConditional({
 *   middleware: rateLimiter,
 *   condition: (req) => !req.headers["x-internal-service"],
 *   name: "conditional-rate-limit"
 * });
 * ```
 *
 * Middleware presets:
 * ```typescript
 * services.Middleware.usePreset("api", {
 *   overrides: {
 *     Cors: { origin: "https://myapp.com" }
 *   }
 * });
 * ```
 *
 * @public API
 */
export class Middleware implements IMiddleware {
  // O(1) lookup map for middleware by name
  private middlewareMap = new Map<string, MiddlewarePipeline>();
  // Ordered pipeline array
  private middlewarePipeline: Array<MiddlewarePipeline> = [];
  // Insertion order counter for stable sorting
  private insertionOrder = 0;
  // Cached sorted pipeline
  private sortedPipelineCache: Array<MiddlewarePipeline> | null = null;
  // Error handler
  private errorHandler: ExpressHandler | undefined;
  private problemJson = false;
  // Singleton logger (renamed to avoid conflict with logger() method)
  private _logger: Logger;
  // Content negotiation service
  private contentNegotiationService: ContentNegotiationService | undefined;
  // Profiler instance
  private profiler: MiddlewareProfiler | null = null;
  // Profiling enabled flag
  private profilingEnabled = false;
  // v4: Custom presets storage
  private customPresets = new Map<string, V4MiddlewareConfig>();
  // v4: Last applied preset info (for Studio integration)
  private _lastPreset: {
    name: string;
    hasOverrides: boolean;
    config: V4MiddlewareConfig;
  } | null = null;
  // v4: Middleware registry reference
  private registry = getMiddlewareRegistry();
  // v4: Buffered startup logs (displayed after banner)
  private startupLogs: Array<{ message: string; type: "info" | "warn" }> = [];
  // v4: Track registered middleware names for summary
  private registeredMiddlewareNames: Array<string> = [];

  constructor() {
    this._logger = new Logger();
  }

  /**
   * Buffer a startup log message to be displayed after the banner.
   * Only buffers in development mode.
   * @param message - The message to buffer
   * @param type - Log type: "info" or "warn"
   */
  private bufferStartupLog(
    message: string,
    type: "info" | "warn" = "info",
  ): void {
    this.startupLogs.push({ message, type });
  }

  /**
   * Get all buffered startup logs for display after the banner.
   * Includes warnings from the middleware resolver (e.g., missing packages).
   * @returns Array of startup log entries
   */
  public getStartupLogs(): Array<{ message: string; type: "info" | "warn" }> {
    // Combine service logs with resolver warnings
    const logs = [...this.startupLogs, ...getResolverStartupWarnings()];

    // Add registered middleware summary at the end if any were registered
    if (this.registeredMiddlewareNames.length > 0) {
      logs.push({
        message: `Registered: ${this.registeredMiddlewareNames.join(", ")}`,
        type: "info",
      });
    }
    return logs;
  }

  /**
   * Clear all buffered startup logs.
   */
  public clearStartupLogs(): void {
    this.startupLogs = [];
    this.registeredMiddlewareNames = [];
    clearResolverStartupWarnings();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PRIVATE HELPER METHODS
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Retrieves the type of the middleware.
   *
   * @param middleware - The middleware to be checked.
   * @returns The type of the middleware.
   */
  private getMiddlewareType(middleware: MiddlewareOptions): MiddlewareType {
    if (
      middleware &&
      typeof middleware === "object" &&
      ("path" in middleware || "middlewares" in middleware)
    ) {
      return MiddlewareType.Config;
    }
    if (typeof middleware === "function") {
      return MiddlewareType.ExpressHandler;
    }
    return MiddlewareType.IExpressoMiddleware;
  }

  /**
   * Checks if a middleware with the given name exists in the middleware collection.
   * Uses O(1) Map lookup instead of O(n) array scan.
   *
   * @param middlewareName - The name of the middleware to be checked.
   * @returns A boolean value indicating whether the middleware exists or not.
   */
  private middlewareExists(middlewareName: string): boolean {
    return this.middlewareMap.has(middlewareName);
  }

  /**
   * The name for a new entry: the given one, or with a number when another
   * entry has it: `AuthMiddleware`, `AuthMiddleware (2)`.
   */
  private uniqueName(name: string): string {
    let unique = name;
    for (let count = 2; this.middlewareExists(unique); count++) {
      unique = `${name} (${count})`;
    }
    return unique;
  }

  /**
   * Whether this very function or instance runs for this path already, or
   * without a path when none is given.
   */
  private isAdded(middleware: unknown, path?: unknown): boolean {
    const key = pathKey(path);
    return this.middlewarePipeline.some((entry) => {
      if (this.getMiddlewareType(entry.middleware) !== MiddlewareType.Config) {
        return key === "" && entry.middleware === middleware;
      }
      const config = entry.middleware as MiddlewareConfig;
      return (
        pathKey(config.path) === key &&
        (config.middlewares as Array<unknown>).includes(middleware)
      );
    });
  }

  /**
   * Whether an upload handler is kept. The body of a request is read once, so
   * a second one is left out when its entry has the path, as it is written, or
   * else the names of one before it. Any other stays, for the first may leave
   * some requests alone or be removed, and a warning names the paths both are
   * for.
   *
   * @param path - The path of its entry, `undefined` for every path.
   * @param names - The names in its entry.
   * @param isSecond - Whether the entry has one before it.
   */
  private keepsUploadHandler(
    path: string | undefined,
    names: string,
    isSecond: boolean,
  ): boolean {
    const before = this.middlewarePipeline.flatMap(
      ({ middleware, baseName }) => {
        const config =
          this.getMiddlewareType(middleware) === MiddlewareType.Config
            ? (middleware as MiddlewareConfig)
            : { path: undefined, middlewares: [middleware] };
        return (config.middlewares as Array<unknown>).some(isUploadHandler)
          ? [{ path: config.path, names: baseName }]
          : [];
      },
    );
    const isLeftOut = before.some(
      (entry) => (entry.path || entry.names) === (path || names),
    );
    const shared = (isSecond ? [...before, { path }] : before).flatMap(
      (entry) => {
        if (coversPath(entry.path, path)) return [path];
        return coversPath(path, entry.path) ? [entry.path] : [];
      },
    );
    if (shared.length > 0) {
      const paths = new Set(shared.map((each) => each || "every path"));
      this._logger.warn(
        `[multerMiddleware] ${isLeftOut ? "already exists. Skipping..." : "is not the first upload handler."} The body of a request is read once, and an upload handler before this one reads the uploads to ${[...paths].join(" and ")}. Use one, or give each a path of its own: this.Middleware.add({ path: "/photos", middlewares: [upload.single("photo")] }).`,
        "middleware-service",
      );
    }
    return !isLeftOut;
  }

  /**
   * Invalidate the sorted pipeline cache.
   */
  private invalidateCache(): void {
    this.sortedPipelineCache = null;
  }

  /**
   * Generic method to add built-in middleware with consistent pattern.
   *
   * @param name - Middleware name for lookup
   * @param category - Middleware category
   * @param middlewareFactory - Factory function that creates the middleware
   * @param path - Where it runs. Each path can have one.
   * @returns True if middleware was added, false if skipped
   */
  private addBuiltInMiddleware(
    name: string,
    category: MiddlewareCategory,
    middlewareFactory: () => ExpressHandler | null,
    path?: string,
  ): boolean {
    const existing = this.middlewarePipeline.find(
      (m) =>
        m.isBuiltIn &&
        m.baseName === name &&
        pathKey((m.middleware as MiddlewareConfig).path) === pathKey(path),
    );
    if (existing) {
      const listed = this.getMiddlewareName(existing);
      this._logger.warn(
        `[${listed}] already exists, and the options of this call have no effect. ${fixForSecondCall(name, listed)}`,
        "middleware-service",
      );
      return false;
    }

    const middleware = middlewareFactory();
    if (!middleware) {
      return false;
    }
    const uniqueName = this.uniqueName(name);

    const entry: MiddlewarePipeline = {
      order: this.insertionOrder++,
      middleware: path ? { path, middlewares: [middleware] } : middleware,
      name: uniqueName,
      baseName: name,
      category,
      isBuiltIn: true,
    };

    this.middlewarePipeline.push(entry);
    this.middlewareMap.set(uniqueName, entry);
    this.invalidateCache();

    return true;
  }

  /**
   * Get middleware name from a pipeline entry.
   */
  private getMiddlewareName(m: MiddlewarePipeline): string {
    if (m.name) {
      return m.name;
    }

    const middlewareType = this.getMiddlewareType(m.middleware);

    if (middlewareType === MiddlewareType.Config) {
      const config = m.middleware as MiddlewareConfig;
      if (config.path) return config.path;
      const names = config.middlewares
        .map((fn) =>
          typeof fn === "function"
            ? middlewareNameOf(fn)
            : fn?.constructor?.name,
        )
        .filter((n) => n && n !== "anonymous" && n !== "");
      return names.length > 0 ? names.join(", ") : "ConfigMiddleware";
    } else if (middlewareType === MiddlewareType.IExpressoMiddleware) {
      return (m.middleware as IExpressoMiddleware).constructor.name;
    } else {
      return middlewareNameOf(m.middleware) || "Anonymous";
    }
  }

  /**
   * Get the category of a middleware.
   */
  private getMiddlewareCategory(
    name: string,
    // Parameter reserved for future use (built-in middleware differentiation)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _isBuiltIn?: boolean,
  ): MiddlewareCategory {
    // Check known categories
    if (MIDDLEWARE_CATEGORIES[name]) {
      return MIDDLEWARE_CATEGORIES[name];
    }

    // Try to infer from name
    const lowerName = name.toLowerCase();
    if (
      lowerName.includes("parser") ||
      lowerName.includes("body") ||
      lowerName.includes("json")
    ) {
      return "parser";
    }
    if (
      lowerName.includes("cors") ||
      lowerName.includes("helmet") ||
      lowerName.includes("auth") ||
      lowerName.includes("security")
    ) {
      return "security";
    }
    if (
      lowerName.includes("log") ||
      lowerName.includes("morgan") ||
      lowerName.includes("request")
    ) {
      return "logging";
    }
    if (lowerName.includes("valid")) {
      return "validation";
    }
    if (lowerName.includes("error") || lowerName.includes("handler")) {
      return "error";
    }
    if (lowerName.includes("session") || lowerName.includes("cookie")) {
      return "session";
    }
    if (lowerName.includes("static") || lowerName.includes("favicon")) {
      return "static";
    }

    return "other";
  }

  /**
   * Get the path for a middleware.
   */
  private getMiddlewarePath(m: MiddlewarePipeline): string {
    const middlewareType = this.getMiddlewareType(m.middleware);
    if (middlewareType === MiddlewareType.Config) {
      return (m.middleware as MiddlewareConfig).path || "Global";
    }
    return "Global";
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // INTERNAL MIDDLEWARE HELPERS (used by v4 unified methods)
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Internal: Sets up Multer middleware for handling multipart/form-data.
   * Used by upload() method.
   * @internal
   */
  private setupMulter(options?: multer.Options): multer.Multer {
    const multerMiddleware = middlewareResolver("multer", options);

    if (multerMiddleware) {
      return multerMiddleware as unknown as multer.Multer;
    }

    return null as unknown as multer.Multer;
  }

  /**
   * Internal: Adds a middleware to serve static files.
   * Used by static() method.
   * @internal
   */
  private serveStatic(root: string, options?: ServeStaticOptions): void {
    this.addBuiltInMiddleware("serveStatic", "static", () =>
      expressStatic(root, options),
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CUSTOM MIDDLEWARE METHODS
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Helper method to add middleware configuration objects.
   */
  private addConfigMiddleware(middleware: MiddlewareConfig): void {
    const config = middleware as MiddlewareConfig;

    if (config.middlewares.length === 0) {
      this._logger.warn(
        `No middlewares in the route [${config.path}]. Skipping...`,
        "middleware-service",
      );
      return;
    }

    const middlewares = config.middlewares.filter((fn, index, all) => {
      const isKnown =
        Boolean(fn) &&
        (all.indexOf(fn) !== index || this.isAdded(fn, config.path));
      if (isKnown) {
        const name =
          (typeof fn === "function"
            ? middlewareNameOf(fn)
            : fn?.constructor?.name) || "Anonymous";
        this._logger.warn(
          `[${name}] already exists${config.path ? ` for the path ${config.path}` : ""}. Skipping...`,
          "middleware-service",
        );
      }
      if (isKnown || !isUploadHandler(fn)) return !isKnown;
      return this.keepsUploadHandler(
        config.path,
        namesOf(all),
        all.slice(0, index).some(isUploadHandler),
      );
    });
    if (middlewares.length === 0) return;

    const configKey = this.uniqueName(
      String(
        config.path || namesOf(middlewares) || `custom_${this.insertionOrder}`,
      ),
    );

    const entry: MiddlewarePipeline = {
      order: this.insertionOrder++,
      middleware:
        middlewares.length === config.middlewares.length
          ? config
          : { ...config, middlewares },
      name: configKey,
      baseName: namesOf(config.middlewares),
      category: "other",
      isBuiltIn: false,
    };

    this.middlewarePipeline.push(entry);
    this.middlewareMap.set(configKey, entry);
    this.invalidateCache();
  }

  /**
   * Helper method to add express request handler functions.
   */
  private addExpressHandlerMiddleware(middleware: ExpressHandler): void {
    const ownName =
      middlewareNameOf(middleware) || `anonymous_${this.insertionOrder}`;

    if (this.isAdded(middleware)) {
      this._logger.warn(
        `[${middlewareNameOf(middleware) || "Anonymous"}] already exists. Skipping...`,
        "middleware-service",
      );
      return;
    }
    if (
      isUploadHandler(middleware) &&
      !this.keepsUploadHandler(undefined, ownName, false)
    ) {
      return;
    }

    const middlewareName = this.uniqueName(ownName);
    if (
      middlewareName !== ownName &&
      (ownName === "jsonParser" || ownName === "urlencodedParser")
    ) {
      this._logger.warn(
        `[${ownName}] already exists, and a body is read once: this one only gets the bodies that the first leaves, those of another content type. For another limit, set it in the first, as in this.Middleware.parse({ json: { limit: "1mb" } }).`,
        "middleware-service",
      );
    }

    const entry: MiddlewarePipeline = {
      order: this.insertionOrder++,
      middleware,
      name: middlewareName,
      baseName: ownName,
      category: this.getMiddlewareCategory(ownName),
      isBuiltIn: false,
    };

    this.middlewarePipeline.push(entry);
    this.middlewareMap.set(middlewareName, entry);
    this.invalidateCache();
  }

  /**
   * Helper method to add custom Expresso middleware.
   */
  private addIExpressoMiddleware(middleware: IExpressoMiddleware): void {
    const ownName = middleware.constructor.name;

    if (this.isAdded(middleware)) {
      this._logger.warn(
        `[${ownName}] already exists. Skipping...`,
        "middleware-service",
      );
      return;
    }
    const middlewareName = this.uniqueName(ownName);

    const entry: MiddlewarePipeline = {
      order: this.insertionOrder++,
      middleware,
      name: middlewareName,
      category: this.getMiddlewareCategory(ownName),
      isBuiltIn: false,
    };

    this.middlewarePipeline.push(entry);
    this.middlewareMap.set(middlewareName, entry);
    this.invalidateCache();
  }

  /**
   * Adds a middleware to the middleware collection.
   *
   * @param options - The Express request handler function, middleware configuration object,
   * or a custom Expresso middleware.
   *
   * @example Express Handler
   * ```typescript
   * const middleware = (req, res, next) => {
   *   // Your middleware logic here
   *   next();
   * }
   * ```
   *
   * @example Middleware Configuration Object
   * ```typescript
   * const middleware = {
   *   path: "/",
   *   middlewares: [] // Array of Express Handlers
   * }
   * ```
   *
   * @example Expresso Middleware
   * ```typescript
   * class CustomMiddleware implements IExpressoMiddleware {
   *   use(req: Request, res: Response, next: NextFunction): Promise<void> | void {
   *     // Your middleware logic here
   *     next();
   *   }
   * }
   * ```
   */
  addMiddleware(options: MiddlewareOptions): void {
    switch (this.getMiddlewareType(options)) {
      case MiddlewareType.Config:
        this.addConfigMiddleware(options as MiddlewareConfig);
        break;
      case MiddlewareType.ExpressHandler:
        this.addExpressHandlerMiddleware(options as ExpressHandler);
        break;
      case MiddlewareType.IExpressoMiddleware:
        this.addIExpressoMiddleware(options as IExpressoMiddleware);
        break;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CONDITIONAL MIDDLEWARE
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Add middleware that only executes when a condition is met.
   *
   * @param config - Conditional middleware configuration
   *
   * @example
   * ```typescript
   * // Only apply rate limiting for non-internal requests
   * middleware.addConditional({
   *   middleware: rateLimiter,
   *   condition: (req) => !req.headers["x-internal-service"],
   *   name: "conditional-rate-limit"
   * });
   *
   * // Only apply auth for non-public routes
   * middleware.addConditional({
   *   middleware: authMiddleware,
   *   condition: (req) => !req.path.startsWith("/public"),
   *   name: "conditional-auth"
   * });
   * ```
   *
   * @public API
   */
  addConditional(config: ConditionalMiddlewareConfig): void {
    const givenName = config.name || `conditional_${this.insertionOrder}`;

    if (
      this.middlewarePipeline.some(
        (m) => m.condition && m.baseName === givenName,
      )
    ) {
      this._logger.warn(
        `[${givenName}] already exists, and this conditional middleware does not run. Give it a name of its own in this.Middleware.addConditional().`,
        "middleware-service",
      );
      return;
    }
    const name = this.uniqueName(givenName);

    // Wrap the middleware with the condition check
    const wrappedMiddleware: RequestHandler = (req, res, next) =>
      runWhen(
        config.condition,
        config.middleware as RequestHandler,
        req,
        res,
        next,
      );

    const entry: MiddlewarePipeline = {
      order: this.insertionOrder++,
      middleware: wrappedMiddleware,
      name,
      baseName: givenName,
      category: config.category || "other",
      isBuiltIn: false,
      condition: config.condition,
    };

    this.middlewarePipeline.push(entry);
    this.middlewareMap.set(name, entry);
    this.invalidateCache();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ERROR HANDLER
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Configures the error handling middleware for the application.
   *
   * @param options - The object containing the configuration options for the error handler middleware.
   */
  setErrorHandler(options: ErrorHandlerOptions = {}): void {
    const {
      errorHandler: errorHandling,
      showStackTrace,
      enableExceptionFilters = false,
      container,
      problemJson = false,
    } = options;

    // A custom handler writes its own response, in its own shape.
    this.problemJson = problemJson && !errorHandling;

    // What the handler falls back to when no exception filter answers.
    const builtInHandler = (
      error: Error,
      req: Request,
      res: Response,
      next: NextFunction,
    ): void => {
      if (problemJson) {
        problemErrorHandler(
          error,
          req,
          res,
          next,
          showStackTrace,
          this.reportAnsweredError,
        );
      } else {
        defaultErrorHandler(error, res, next, showStackTrace);
      }
    };

    // Custom error handler takes precedence (backward compatibility)
    if (errorHandling) {
      this.errorHandler = errorHandling;
      if (enableExceptionFilters) {
        this._logger.warn(
          "Custom errorHandler provided - exception filters are disabled. Remove errorHandler to use exception filters.",
          "middleware-service",
        );
      }
      return;
    }

    // If exception filters are enabled, wrap the error handler with ExceptionHandlerMiddleware
    if (enableExceptionFilters && container) {
      try {
        const exceptionHandler = new ExceptionHandlerMiddleware(
          container,
          undefined,
          showStackTrace ?? false,
          problemJson ? builtInHandler : undefined,
        );
        this.errorHandler = exceptionHandler.handle;
      } catch (error) {
        this._logger.warn(
          `Failed to enable exception filters: ${error}. Falling back to default error handler.`,
          "middleware-service",
        );
        // Fall back to default handler
        this.errorHandler = builtInHandler;
      }
    } else {
      // Default error handler
      this.errorHandler = builtInHandler;
    }

    // Warn if enableExceptionFilters is true but container is not provided
    if (enableExceptionFilters && !container) {
      this._logger.warn(
        "enableExceptionFilters is true but container is not provided. Exception filters will not be enabled.",
        "middleware-service",
      );
    }
  }

  /**
   * Gets the configured error handler middleware.
   *
   * @returns The error handler middleware.
   */
  public getErrorHandler(): ExpressHandler {
    return this.errorHandler;
  }

  /**
   * Whether the application asked for problem documents with
   * `setErrorHandler({ problemJson: true })`. The adapter reads it to
   * answer a missing route and a failed validation in the same shape.
   *
   * @returns `true` when error responses are problem documents.
   * @internal
   */
  public isProblemJsonEnabled(): boolean {
    return this.problemJson;
  }

  /**
   * Log an error the problem-document handler answered with a 5xx: an
   * unexpected error would otherwise leave no trace of what it was.
   */
  private readonly reportAnsweredError = (
    error: unknown,
    status: number,
    req: Request,
  ): void => {
    if (status < 500) return;
    this._logger.error(
      `Unhandled error in ${req.method} ${problemInstance(req.originalUrl || req.url) ?? ""}`,
      "error-handler",
      error,
    );
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // CONTENT NEGOTIATION
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Configures content negotiation middleware for automatic response format selection.
   *
   * @param options - Configuration options for content negotiation
   * @public API
   */
  public addContentNegotiation(options?: ContentNegotiationOptions): void {
    if (!this.contentNegotiationService) {
      this.contentNegotiationService = new ContentNegotiationService();
    }

    this.contentNegotiationService.configure(options || {});
  }

  /**
   * Gets the content negotiation service instance.
   * @returns Content negotiation service or undefined if not configured
   * @internal
   */
  public getContentNegotiationService(): ContentNegotiationService | undefined {
    return this.contentNegotiationService;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // VALIDATION
  // ═══════════════════════════════════════════════════════════════════════════

  // Validation Service - will be set by adapter-express
  private validationServiceFactory?: () => unknown;

  /**
   * Configures validation for automatic request parameter validation.
   *
   * @param options - Configuration options for validation
   * @public API
   */
  public addValidation(options?: ValidationConfig): void {
    (
      this as unknown as { _validationConfig: ValidationConfig }
    )._validationConfig = options || {};
  }

  /**
   * Gets the validation configuration.
   * @internal
   */
  public getValidationConfig(): ValidationConfig | undefined {
    return (this as unknown as { _validationConfig?: ValidationConfig })
      ._validationConfig;
  }

  /**
   * Sets the validation service factory (called by adapter-express).
   * @internal
   */
  public setValidationServiceFactory(factory: () => unknown): void {
    this.validationServiceFactory = factory;
  }

  /**
   * Gets the validation service instance.
   * @internal
   */
  public getValidationService(): unknown {
    return this.validationServiceFactory?.();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PROFILING
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Enable middleware profiling to track execution times.
   *
   * @param options - Profiler options
   * @returns The profiler instance
   *
   * @example
   * ```typescript
   * const profiler = middleware.enableProfiling();
   *
   * // Later, get metrics
   * const stats = profiler.getStats();
   * console.log(stats.metrics);
   * ```
   *
   * @public API
   */
  enableProfiling(options?: { maxSamples?: number }): MiddlewareProfiler {
    if (!this.profiler) {
      this.profiler = new MiddlewareProfiler(options);
    }
    this.profilingEnabled = true;
    return this.profiler;
  }

  /**
   * Disable middleware profiling.
   * @public API
   */
  disableProfiling(): void {
    this.profilingEnabled = false;
    if (this.profiler) {
      this.profiler.setEnabled(false);
    }
  }

  /**
   * Get the profiler instance.
   * @returns The profiler or null if not enabled
   * @public API
   */
  getProfiler(): MiddlewareProfiler | null {
    return this.profiler;
  }

  /**
   * Get profiling metrics for all middleware.
   *
   * @returns Array of middleware metrics or empty array if profiling is disabled
   * @public API
   */
  getProfilingMetrics(): Array<MiddlewareMetrics> {
    return this.profiler?.getAllMetrics() ?? [];
  }

  /**
   * Get profiling statistics.
   *
   * @returns Profiler statistics or null if profiling is disabled
   * @public API
   */
  getProfilingStats(): ProfilerStats | null {
    return this.profiler?.getStats() ?? null;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // HEALTH CHECK
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Add a health check endpoint that reports middleware status.
   *
   * @param options - Health check options
   *
   * @example
   * ```typescript
   * middleware.addHealthCheck({
   *   path: "/health/middleware",
   *   includeMetrics: true
   * });
   * ```
   *
   * @public API
   */
  addHealthCheck(options?: {
    path?: string;
    includeMetrics?: boolean;
    detailed?: boolean;
  }): void {
    const path = options?.path ?? "/health/middleware";

    const isThere = this.middlewarePipeline.some(({ middleware }) => {
      const { path: at, middlewares = [] } = middleware as MiddlewareConfig;
      return (
        pathKey(at) === pathKey(path) &&
        middlewares.some((one) => one && healthHandlers.has(one))
      );
    });
    if (isThere) {
      this._logger.warn(
        `[${path}] already is a health check, and the options of this call have no effect. Give all options in one this.Middleware.addHealthCheck() call, or another path.`,
        "middleware-service",
      );
      return;
    }

    const healthHandler: RequestHandler = (req, res) => {
      const info = this.getPipelineInfo();
      const response: Record<string, unknown> = {
        status: "healthy",
        timestamp: new Date().toISOString(),
        middleware: {
          total: info.total,
          byCategory: info.byCategory,
        },
      };

      if (options?.detailed) {
        response.middleware = {
          ...(response.middleware as object),
          entries: info.entries.map((e) => ({
            name: e.name,
            type: e.type,
            category: e.category,
            path: e.path,
          })),
        };
      }

      if (options?.includeMetrics && this.profiler) {
        response.metrics = this.profiler.getStats();
      }

      res.type("json").json(response);
    };

    healthHandlers.add(healthHandler);
    this.addMiddleware({ path, middlewares: [healthHandler] });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PIPELINE RETRIEVAL
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Retrieves middleware pipeline in the order they were added.
   * Uses cached sorting for performance.
   *
   * @returns An array of middleware pipeline entries.
   */
  public getMiddlewarePipeline(): Array<MiddlewarePipeline> {
    this.sortedPipelineCache ??= [...this.middlewarePipeline].sort(
      (a, b) => a.order - b.order,
    );
    if (!this.viewDebugRoutes?.stack.length) return this.sortedPipelineCache;

    // After everything the application registered, so its checks come first.
    return [
      ...this.sortedPipelineCache,
      {
        order: this.insertionOrder,
        middleware: this.viewDebugRoutes,
        name: "view-debugger",
        category: "other",
        isBuiltIn: true,
      },
    ];
  }

  /** The function's own name, with the number of a further one. */
  private shownName(m: MiddlewarePipeline): string {
    const own = middlewareNameOf(m.middleware);
    return own && !m.isBuiltIn && m.name?.startsWith(`${own} (`) ? m.name : own;
  }

  /**
   * View middleware pipeline formatted as a table.
   */
  public viewMiddlewarePipeline(): void {
    const sortedMiddlewarePipeline = this.getMiddlewarePipeline();

    const formattedPipeline = sortedMiddlewarePipeline.map((m) => {
      const middlewareType = this.getMiddlewareType(m.middleware);

      if (middlewareType === MiddlewareType.Config) {
        const middlewareNames = (
          m.middleware as MiddlewareConfig
        ).middlewares.map((mw) => middlewareNameOf(mw) || "Anonymous");

        return {
          order: m.order,
          path: (m.middleware as MiddlewareConfig).path,
          middleware: `[${middlewareNames.join(", ")}]`,
        };
      } else if (middlewareType === MiddlewareType.IExpressoMiddleware) {
        return {
          order: m.order,
          path: (m.middleware as MiddlewareConfig).path ?? "Global",
          middleware:
            m.name ?? (m.middleware as IExpressoMiddleware).constructor.name,
        };
      } else {
        return {
          order: m.order,
          path: "Global",
          middleware: this.shownName(m),
        };
      }
    });

    console.table(formattedPipeline);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // VISUAL PIPELINE
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Get a visual ASCII representation of the middleware pipeline.
   *
   * @returns ASCII art diagram of the pipeline
   *
   * @example
   * ```typescript
   * console.log(middleware.visualizePipeline());
   * // ╔══════════════════════════════════════════════════════════════╗
   * // ║                  MIDDLEWARE PIPELINE                        ║
   * // ╠══════════════════════════════════════════════════════════════╣
   * // ║ 📦 jsonParser                              [parser]         ║
   * // ║     ↓                                                       ║
   * // ║ 🔒 cors                                    [security]       ║
   * // ║     ↓                                                       ║
   * // ║ 🔒 helmet                                  [security]       ║
   * // ╚══════════════════════════════════════════════════════════════╝
   * ```
   *
   * @public API
   */
  visualizePipeline(): string {
    const pipeline = this.getMiddlewarePipeline();
    const width = 64;

    const lines: Array<string> = [
      "╔" + "═".repeat(width) + "╗",
      "║" +
        "MIDDLEWARE PIPELINE".padStart((width + 19) / 2).padEnd(width) +
        "║",
      "╠" + "═".repeat(width) + "╣",
    ];

    if (pipeline.length === 0) {
      lines.push("║" + "(empty)".padStart((width + 7) / 2).padEnd(width) + "║");
    } else {
      for (let i = 0; i < pipeline.length; i++) {
        const m = pipeline[i];
        const name = this.getMiddlewareName(m);
        const category = m.category ?? this.getMiddlewareCategory(name);
        const icon = CATEGORY_ICONS[category];
        const categoryLabel = `[${category}]`;

        const content = `${icon} ${name}`;
        const contentWithCategory =
          content.padEnd(width - categoryLabel.length - 2) + categoryLabel;
        lines.push("║ " + contentWithCategory.padEnd(width - 1) + "║");

        if (i < pipeline.length - 1) {
          lines.push("║" + "    ↓".padEnd(width) + "║");
        }
      }
    }

    lines.push("╚" + "═".repeat(width) + "╝");

    return lines.join("\n");
  }

  /**
   * Get a compact summary of the middleware pipeline.
   *
   * @returns Single-line summary
   * @public API
   */
  getPipelineSummary(): string {
    const info = this.getPipelineInfo();
    const categories = Object.entries(info.byCategory)
      .filter(([, count]) => count > 0)
      .map(
        ([cat, count]) =>
          `${CATEGORY_ICONS[cat as MiddlewareCategory]}${count}`,
      )
      .join(" ");

    return `Middleware: ${info.total} total | ${categories}`;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // INTROSPECTION METHODS
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Get structured pipeline info for banner display and introspection.
   * @returns Middleware pipeline information
   * @public API
   */
  public getPipelineInfo(): MiddlewarePipelineInfo {
    const sorted = this.getMiddlewarePipeline();
    const entries: Array<MiddlewareEntry> = [];
    const byCategory: Record<MiddlewareCategory, number> = {
      parser: 0,
      security: 0,
      logging: 0,
      validation: 0,
      error: 0,
      session: 0,
      static: 0,
      other: 0,
    };

    sorted.forEach((m, index) => {
      const name = this.getMiddlewareName(m);
      const category =
        m.category || this.getMiddlewareCategory(name, m.isBuiltIn);
      const path = this.getMiddlewarePath(m);
      const isBuiltIn = m.isBuiltIn ?? !name.includes("Middleware");

      entries.push({
        name,
        type: isBuiltIn ? "built-in" : "custom",
        category,
        order: index,
        path,
        middleware: m.middleware,
      });

      byCategory[category]++;
    });

    return {
      total: entries.length,
      entries,
      byCategory,
    };
  }

  /**
   * Get a formatted view for banner display.
   * @param maxDisplay - Maximum number of middleware to show
   * @returns Formatted middleware view
   * @public API
   */
  public getFormattedView(maxDisplay: number = 6): {
    entries: Array<{
      name: string;
      category: MiddlewareCategory;
      type: "built-in" | "custom";
    }>;
    total: number;
    remaining: number;
  } {
    const info = this.getPipelineInfo();
    const entries = info.entries.slice(0, maxDisplay).map((e) => ({
      name: e.name,
      category: e.category,
      type: e.type,
    }));

    return {
      entries,
      total: info.total,
      remaining: Math.max(0, info.total - maxDisplay),
    };
  }

  /**
   * Get middleware count by category.
   * @returns Record of category to count
   * @public API
   */
  public getCountByCategory(): Record<MiddlewareCategory, number> {
    return this.getPipelineInfo().byCategory;
  }

  /**
   * Get middleware by name.
   * @param name - The middleware name
   * @returns The middleware entry or undefined
   * @public API
   */
  public getByName(name: string): MiddlewareEntry | undefined {
    return this.getPipelineInfo().entries.find((e) => e.name === name);
  }

  /**
   * Remove a middleware from the pipeline by name. Of several with one name,
   * the second is `name (2)`, the third `name (3)`.
   *
   * @param name - The middleware name to remove
   * @returns True if removed, false if not found
   * @public API
   */
  public remove(name: string): boolean {
    if (!this.middlewareMap.has(name)) {
      return false;
    }

    this.middlewareMap.delete(name);
    const index = this.middlewarePipeline.findIndex((m) => m.name === name);
    if (index >= 0) {
      this.middlewarePipeline.splice(index, 1);
    }
    this.invalidateCache();

    return true;
  }

  /**
   * Clear all middleware from the pipeline.
   * @public API
   */
  public clear(): void {
    this.middlewarePipeline = [];
    this.middlewareMap.clear();
    this.insertionOrder = 0;
    this.invalidateCache();
  }

  /**
   * Get the total number of middleware in the pipeline.
   * @returns Number of middleware
   * @public API
   */
  public count(): number {
    return this.middlewarePipeline.length;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V4 UNIFIED METHODS
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Configure request parsing (unified method).
   * Replaces: addBodyParser, addUrlEncodedParser, addCookieParser
   */
  public parse(options?: ParseOptions): void {
    const opts = options || {};

    // JSON parsing (default: enabled)
    if (opts.json !== false) {
      const jsonOpts =
        typeof opts.json === "object" ? opts.json : { limit: "100kb" };
      this.addBuiltInMiddleware("jsonParser", "parser", () => json(jsonOpts));
    }

    // URL-encoded parsing (default: enabled)
    if (opts.urlencoded !== false) {
      const urlencodedOpts =
        typeof opts.urlencoded === "object"
          ? opts.urlencoded
          : { extended: true };
      this.addBuiltInMiddleware("urlencodedParser", "parser", () =>
        urlencoded(urlencodedOpts),
      );
    }

    // Cookie parsing (default: disabled, requires package)
    if (opts.cookies) {
      const cookieOpts = typeof opts.cookies === "object" ? opts.cookies : {};
      this.addBuiltInMiddleware("cookieParser", "parser", () =>
        middlewareResolver(
          "cookieParser",
          cookieOpts.secret,
          cookieOpts.options,
        ),
      );
    }

    this.bufferStartupLog("Request parsing configured");
  }

  /**
   * Configure logging with any implementation.
   * Replaces: addMorgan
   */
  public logger(config?: MiddlewareLoggerConfig): void {
    // Skip in test if configured
    if (config?.disableInTest !== false && process.env.NODE_ENV === "test") {
      return;
    }

    // Custom logger takes precedence
    if (config?.custom) {
      const customHandler = config.custom;
      if (this.isAdded(customHandler)) {
        this._logger.warn(
          `[${middlewareNameOf(customHandler) || "customLogger"}] already exists. Skipping...`,
          "middleware-service",
        );
        return;
      }
      this.addBuiltInMiddleware(
        "customLogger",
        "logging",
        () => customHandler as ExpressHandler,
      );
      this.bufferStartupLog("Using custom logger");
      return;
    }

    const implementation = config?.implementation || "auto";
    const handler = this.resolveLoggerImplementation(
      implementation,
      config?.options,
      config?.skip,
    );

    if (handler) {
      const implName =
        implementation === "auto" ? this.detectBestLogger() : implementation;
      this.addBuiltInMiddleware(`logger-${implName}`, "logging", () => handler);
      this.bufferStartupLog(
        `Using ${implName} logger${implementation === "auto" ? " (auto-detected)" : ""}`,
      );
    }
  }

  // Internal logger getter
  private get loggerInstance(): Logger {
    return this._logger;
  }

  /**
   * Detect the best available logger.
   */
  private detectBestLogger(): LoggerImplementation {
    if (isPackageAvailable("pino-http")) return "pino";
    if (isPackageAvailable("express-winston")) return "winston";
    if (isMiddlewareAvailable("morgan")) return "morgan";
    return "console";
  }

  /** Why a package gave no logger, for the line that says so. */
  private whyUnusable(packageName: string): string {
    return isPackageAvailable(packageName)
      ? "could not be loaded"
      : "not installed";
  }

  /**
   * Resolve logger implementation.
   */
  private resolveLoggerImplementation(
    implementation: LoggerImplementation,
    options?: unknown,
    skip?: (req: Request) => boolean,
  ): ExpressHandler | null {
    const impl =
      implementation === "auto" ? this.detectBestLogger() : implementation;

    switch (impl) {
      case "morgan": {
        const morganOpts = options as { format?: string } | undefined;
        const format = morganOpts?.format || "combined";
        // Only pass options object if skip is defined to avoid passing undefined
        if (skip) {
          return middlewareResolver("morgan", format, { skip });
        }
        return middlewareResolver("morgan", format);
      }

      case "pino": {
        const pino =
          resolvePackage<(opts?: unknown) => ExpressHandler>("pino-http");
        if (pino) {
          return pino(options);
        }
        this.bufferStartupLog(
          `pino-http ${this.whyUnusable("pino-http")}, falling back to morgan`,
          "warn",
        );
        return this.resolveLoggerImplementation("morgan", options, skip);
      }

      case "winston": {
        const winston = resolvePackage<{
          logger: (opts?: unknown) => ExpressHandler;
        }>("express-winston");
        if (winston?.logger) {
          return winston.logger(options);
        }
        this.bufferStartupLog(
          `express-winston ${this.whyUnusable("express-winston")}, falling back to morgan`,
          "warn",
        );
        return this.resolveLoggerImplementation("morgan", options, skip);
      }

      case "console": {
        // Simple console logger
        const handler: RequestHandler = (req, _res, next) => {
          console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
          next();
        };
        return handler;
      }

      default:
        return null;
    }
  }

  /**
   * Unified security configuration.
   * Replaces: addHelmet, addCors, addRateLimiter
   *
   * No other origin is allowed until `cors.origin` names it (EXP4021).
   */
  public security(config?: SecurityConfig | SecurityPreset): void {
    // Handle preset strings
    const secConfig: SecurityConfig =
      typeof config === "string"
        ? this.getSecurityPreset(config)
        : config || this.getSecurityPreset("standard");

    // First, so that one warning names every package that is missing
    warnOfMissingPackages(
      (
        [
          ["helmet", secConfig.headers !== false],
          ["cors", secConfig.cors !== false],
          ["express-rate-limit", Boolean(secConfig.rateLimit)],
        ] as const
      ).flatMap(([name, asked]) =>
        asked && !isPackageAvailable(name) ? [name] : [],
      ),
    );
    warnOfCsrfOption(secConfig.csrf);

    // Helmet/security headers
    if (secConfig.headers !== false) {
      const helmetOpts =
        typeof secConfig.headers === "object" ? secConfig.headers : {};
      this.addBuiltInMiddleware("helmet", "security", () =>
        middlewareResolver("helmet", helmetOpts),
      );
    }

    // CORS
    if (secConfig.cors !== false) {
      // Every origin only when the application asks for it. The resolver
      // allows none where no origin is named.
      const corsOpts =
        secConfig.cors === true ? { origin: true } : { ...secConfig.cors };
      this.addBuiltInMiddleware("cors", "security", () =>
        middlewareResolver("cors", corsOpts),
      );
    }

    // Rate limiting
    if (secConfig.rateLimit) {
      const rateLimitOpts =
        typeof secConfig.rateLimit === "object"
          ? secConfig.rateLimit
          : { windowMs: 60000, max: 100 };
      this.addBuiltInMiddleware("rateLimit", "security", () =>
        middlewareResolver(
          "rateLimit",
          this.withProblemAnswer(rateLimitOpts as RateLimitAnswer),
        ),
      );
    }

    // Custom security middleware
    if (secConfig.custom) {
      for (const middleware of secConfig.custom) {
        this.addMiddleware(middleware);
      }
    }

    this.bufferStartupLog("Security configured");
  }

  /**
   * The options of the rate limit, with an answer for a request over it that
   * follows `setErrorHandler({ problemJson: true })`. The setting is read at
   * that request, for it may be made after the limit. A `handler` or a
   * `message` of the application stays the answer.
   */
  private withProblemAnswer(options: RateLimitAnswer): RateLimitAnswer {
    if (options.handler !== undefined || options.message !== undefined) {
      return options;
    }
    return {
      ...options,
      // What the package's own handler does, given the options it resolved.
      handler: (req, res, _next, { statusCode, message }): void => {
        if (this.problemJson) sendRefusal(req, res, statusCode, message);
        else res.status(statusCode).send(message);
      },
    };
  }

  /**
   * Get security preset configuration. Only `relaxed` accepts every origin;
   * the others leave `origin` for the application to name.
   */
  private getSecurityPreset(preset: SecurityPreset): SecurityConfig {
    const presets: Record<SecurityPreset, SecurityConfig> = {
      standard: {
        headers: "helmet",
        rateLimit: false,
      },
      strict: {
        headers: "helmet",
        cors: { origin: false, credentials: true },
        rateLimit: { windowMs: 60000, max: 60 },
      },
      api: {
        headers: "helmet",
        cors: {
          methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
          allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
        },
        rateLimit: { windowMs: 60000, max: 100 },
      },
      minimal: {
        headers: false,
        rateLimit: false,
      },
      relaxed: {
        headers: false,
        cors: { origin: true },
        rateLimit: false,
      },
    };
    return presets[preset] || presets.standard;
  }

  /**
   * Configure compression.
   * Replaces: addCompression
   */
  public compress(config?: CompressConfig): void {
    const impl = config?.implementation || "auto";
    let handler: ExpressHandler | null = null;

    if (impl === "auto") {
      // Try shrink-ray first, then compression
      if (isPackageAvailable("shrink-ray-current")) {
        const shrinkRay =
          resolvePackage<(opts?: unknown) => ExpressHandler>(
            "shrink-ray-current",
          );
        if (shrinkRay) {
          handler = shrinkRay(config);
          this.bufferStartupLog("Using shrink-ray compression (auto-detected)");
        }
      }

      if (!handler) {
        handler = middlewareResolver("compression", config);
        if (handler) {
          this.bufferStartupLog("Using compression (auto-detected)");
        }
      }
    } else if (impl === "shrink-ray") {
      const shrinkRay =
        resolvePackage<(opts?: unknown) => ExpressHandler>(
          "shrink-ray-current",
        );
      if (shrinkRay) {
        handler = shrinkRay(config);
      }
    } else {
      handler = middlewareResolver("compression", config);
    }

    if (handler) {
      this.addBuiltInMiddleware("compression", "other", () => handler);
    }
  }

  /**
   * Unified session management.
   * Replaces: addSession, addCookieSession
   *
   * The types `cookie` and `store` need a secret: without one, or with an
   * empty one in a list, the start is refused (EXP4023).
   */
  public session(config: V4SessionConfig): void {
    refuseMissingSecret(config);
    switch (config.type) {
      case "cookie": {
        // Use cookie-session
        const cookieSessionOpts = {
          name: config.name || "session",
          // The first signs, every one is accepted.
          keys: config.keys ?? [config.secret].flat(),
          ...config.cookie,
        };
        this.addBuiltInMiddleware("cookieSession", "session", () =>
          middlewareResolver("cookieSession", cookieSessionOpts),
        );
        break;
      }

      case "store": {
        // Use express-session
        const sessionOpts = {
          secret: config.secret,
          name: config.name,
          store: config.store,
          resave: config.resave ?? false,
          saveUninitialized: config.saveUninitialized ?? false,
          rolling: config.rolling,
          cookie: config.cookie,
        };
        this.addBuiltInMiddleware("session", "session", () =>
          middlewareResolver("session", sessionOpts),
        );
        break;
      }

      case "jwt": {
        // JWT session - minimal implementation
        this.bufferStartupLog(
          "JWT sessions require custom implementation. Use Middleware.add() with your JWT middleware.",
          "warn",
        );
        break;
      }
    }
  }

  /**
   * Enhanced file upload handling.
   * Returns upload handlers, and sets the limits of every `@FileUpload()`.
   *
   * Every option counts for the handlers this returns. For `@FileUpload()` only
   * the `limits` do: a limit in the decorator wins over the one of the same name
   * here. `destination` has no effect on `@FileUpload()` in v4; 5.0 will use it.
   *
   * @param config - Upload configuration
   * @returns Upload handler with single, array, fields, any, none methods
   *
   * @example
   * ```typescript
   * // In app.ts - limits for every upload
   * this.Middleware.upload({ limits: { fileSize: 10 * 1024 * 1024 } });
   *
   * // In controller - a larger file is answered with 400
   * @FileUpload({ fieldName: 'avatar' })
   * uploadAvatar(req: Request) { }
   * ```
   *
   * @public API
   */
  public upload(config?: UploadConfig): UploadHandler {
    // @FileUpload() reads the limits from there
    if (config) {
      setGlobalUploadConfig(config);
      this.bufferStartupLog("Upload configured");
    }

    const multerOpts: multer.Options = {
      dest: config?.destination,
      limits: config?.limits,
    };

    if (config?.fileFilter) {
      const userFilter = config.fileFilter;
      multerOpts.fileFilter = (_req, file, cb): void => {
        try {
          const result = userFilter(file as unknown as Express.Multer.File);
          if (isPromise(result)) {
            Promise.resolve(result)
              .then((accepted) => cb(null, accepted))
              .catch((err) => cb(err));
          } else {
            cb(null, result);
          }
        } catch (err) {
          cb(err as Error);
        }
      };
    }

    const multerInstance = this.setupMulter(multerOpts);

    return {
      single: (fieldName: string) => multerInstance.single(fieldName),
      array: (fieldName: string, maxCount?: number) =>
        multerInstance.array(fieldName, maxCount),
      fields: (fields: Array<{ name: string; maxCount?: number }>) =>
        multerInstance.fields(fields),
      any: () => multerInstance.any(),
      none: () => multerInstance.none(),
    };
  }

  /**
   * Enhanced static file serving.
   * Replaces: serveStatic, addServeFavicon
   *
   * A header of `headers` or `cacheControl` that cannot be sent, such as one
   * whose variable is not set, refuses the start (EXP4006).
   */
  public static(
    config: StaticConfig | string | Array<StaticConfig | string>,
  ): void {
    const configs = Array.isArray(config) ? config : [config];

    for (const cfg of configs) {
      if (typeof cfg === "string") {
        // Simple path string
        this.serveStatic(cfg);
      } else {
        // Full config object
        const { forFiles, forPage } = staticHeaders(cfg);
        const setHeaders = cfg.options?.setHeaders;
        const staticOpts: ServeStaticOptions = {
          maxAge: cfg.maxAge,
          etag: cfg.etag,
          index: cfg.spa ? false : cfg.index,
          ...cfg.options,
        };
        if (forFiles.length > 0 || setHeaders) {
          staticOpts.setHeaders = (res, path, stat): void => {
            for (const [name, value] of forFiles) res.setHeader(name, value);
            // Express calls this from a callback of the file system, where an
            // error would end the process, and offers no way to answer 500.
            const fail = (
              error: unknown,
              what = "failed, so the file is not sent",
            ): void => {
              this._logger.error(
                `options.setHeaders of static() ${what}`,
                "middleware-service",
                error as Error,
              );
              res.destroy();
            };
            try {
              const result: unknown = setHeaders?.(res, path, stat);
              if (isPromise(result)) {
                result.then(undefined, (error) =>
                  fail(
                    error,
                    "returned a promise that rejected, so the connection is closed. Set the headers before it returns",
                  ),
                );
              }
            } catch (error: unknown) {
              fail(error);
            }
          };
        }

        if (cfg.prefix) {
          // Route-specific static serving
          this.addMiddleware({
            path: cfg.prefix,
            middlewares: [expressStatic(cfg.path, staticOpts)],
          });
        } else {
          this.serveStatic(cfg.path, staticOpts);
        }

        // SPA support. The adapter knows this entry by its name and mounts it
        // after the routes, so the page is for what nothing else answers.
        if (cfg.spa) {
          const indexPath = cfg.index || "index.html";
          const spaHandler: RequestHandler = (req, res, next) => {
            if (req.method !== "GET" && req.method !== "HEAD") return next();
            // A client that prefers JSON, as axios does, gets the 404.
            res.vary("Accept");
            if (req.accepts(["html", "json"]) !== "html") return next();
            // What the view debugger refused stays refused.
            if (
              !cfg.prefix &&
              this.viewDebugRoutes?.stack.length &&
              /^\/__views(\/|$)/.test(req.path)
            ) {
              return next();
            }
            const filePath = `${cfg.path}/${indexPath}`;
            const root = process.cwd();
            res.sendFile(filePath, { root, headers: forPage }, (err) => {
              if (err) next(err);
            });
          };
          this.addBuiltInMiddleware(
            "spa-fallback",
            "static",
            () => spaHandler,
            cfg.prefix,
          );
        }
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V4 MIDDLEWARE REGISTRY
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Register a named middleware for use in routes.
   */
  public register(
    name: string,
    handler: RequestHandler | Array<RequestHandler> | RegistryEntry,
  ): void {
    this.registry.register(name, handler);
    // Track registered names for summary (no individual logging)
    this.registeredMiddlewareNames.push(name);
  }

  /**
   * Get a registered middleware by name.
   */
  public get(name: string): RequestHandler | Array<RequestHandler> | undefined {
    return this.registry.get(name);
  }

  /**
   * Check if a middleware is registered.
   */
  public has(name: string): boolean {
    return this.registry.has(name);
  }

  /**
   * Get all registered middleware names.
   */
  public getRegisteredNames(): Array<string> {
    return this.registry.getRegisteredNames();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V4 PRESET SYSTEM
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Define a custom reusable preset.
   */
  public definePreset(name: string, config: V4MiddlewareConfig): void {
    this.customPresets.set(name, config);
    this.bufferStartupLog(`Defined custom preset: ${name}`);
  }

  /**
   * Apply a preset configuration.
   *
   * `parse`, `logger` and `security` in the overrides are merged into the
   * preset's, setting by setting. Any other category replaces it.
   */
  public applyPreset(
    preset: string,
    overrides?: Partial<V4MiddlewareConfig>,
  ): void {
    const config = this.getPresetConfig(preset);
    if (!config) {
      this.loggerInstance.error(
        `Preset '${preset}' not found. Available: ${this.getAvailablePresetNames().join(", ")}`,
        "middleware",
      );
      return;
    }

    // Merge with overrides
    const finalConfig = overrides
      ? this.mergeConfigs(config, overrides)
      : config;

    this._lastPreset = {
      name: preset,
      hasOverrides: !!overrides,
      config: finalConfig,
    };

    // Apply each category
    if (finalConfig.parse) {
      if (typeof finalConfig.parse === "boolean") {
        this.parse();
      } else {
        this.parse(finalConfig.parse);
      }
    }

    if (finalConfig.logger) {
      if (typeof finalConfig.logger === "boolean") {
        this.logger();
      } else {
        this.logger(finalConfig.logger);
      }
    }

    if (finalConfig.security) {
      if (typeof finalConfig.security === "boolean") {
        this.security();
      } else {
        this.security(finalConfig.security);
      }
    }

    if (finalConfig.compress) {
      if (typeof finalConfig.compress === "boolean") {
        this.compress();
      } else {
        this.compress(finalConfig.compress);
      }
    }

    if (finalConfig.session) {
      this.session(finalConfig.session);
    }

    if (finalConfig.static) {
      this.static(finalConfig.static);
    }

    this.bufferStartupLog(`Applied preset: ${preset}`);
  }

  /**
   * Get all available presets.
   */
  public getAllPresets(): Record<string, V4MiddlewareConfig> {
    const builtIn = this.getBuiltInPresets();
    const custom = Object.fromEntries(this.customPresets);
    return { ...builtIn, ...custom };
  }

  /**
   * Returns info about the last applied preset (name, whether overrides
   * were used, and the effective merged config). Used by the adapter to
   * forward preset metadata to Studio.
   */
  public getLastAppliedPreset(): {
    name: string;
    hasOverrides: boolean;
    config: V4MiddlewareConfig;
  } | null {
    return this._lastPreset;
  }

  /**
   * Get built-in presets.
   *
   * Each preset is tuned for a specific workload:
   * - api: REST APIs (large payloads, rate-limited)
   * - web: traditional server-rendered apps (cookies, sessions)
   * - spa: single-page apps served with static fallback
   * - microservice: internal service-to-service (minimal surface, no security)
   * - graphql: single endpoint with large JSON payloads
   * - minimal: parsing only, no security or compression
   * - development: relaxed for local iteration, verbose logging
   * - production: hardened defaults for shipped deployments
   *
   * Of those with CORS, only development accepts every origin. The others
   * allow none until the application names it, and production says so itself.
   */
  private getBuiltInPresets(): Record<string, V4MiddlewareConfig> {
    return {
      api: {
        parse: {
          json: { limit: "10mb" },
          urlencoded: { extended: true, limit: "10mb" },
        },
        logger: { implementation: "auto" },
        security: "api",
        compress: { level: 6 },
      },
      web: {
        parse: {
          json: { limit: "5mb" },
          urlencoded: { extended: true, limit: "5mb" },
          cookies: true,
        },
        logger: { implementation: "auto" },
        security: "standard",
        compress: true,
      },
      spa: {
        parse: {
          json: { limit: "5mb" },
          urlencoded: { extended: true, limit: "5mb" },
        },
        security: "standard",
        compress: true,
      },
      microservice: {
        parse: {
          json: { limit: "1mb" },
          urlencoded: { extended: false, limit: "1mb" },
        },
        compress: { level: 6 },
      },
      graphql: {
        parse: { json: { limit: "50mb" } },
        security: {
          headers: "helmet",
          cors: { methods: ["GET", "POST", "OPTIONS"] },
        },
        compress: true,
      },
      minimal: {
        parse: true,
      },
      development: {
        parse: {
          json: { limit: "50mb" },
          urlencoded: { extended: true, limit: "50mb" },
        },
        logger: { implementation: "morgan", options: { format: "dev" } },
        security: "relaxed",
      },
      production: {
        parse: {
          json: { limit: "10mb" },
          urlencoded: { extended: true, limit: "10mb" },
        },
        logger: { implementation: "auto", disableInTest: true },
        security: "strict",
        compress: { level: 6 },
      },
    };
  }

  /**
   * Get preset config by name.
   */
  private getPresetConfig(name: string): V4MiddlewareConfig | undefined {
    return this.customPresets.get(name) || this.getBuiltInPresets()[name];
  }

  /**
   * Get available preset names.
   */
  private getAvailablePresetNames(): Array<string> {
    return [
      ...Object.keys(this.getBuiltInPresets()),
      ...this.customPresets.keys(),
    ];
  }

  /**
   * Merge two configs. `parse` and `logger` are merged one level deep; the
   * rest of the override replaces the base.
   */
  private mergeConfigs(
    base: V4MiddlewareConfig,
    override: Partial<V4MiddlewareConfig>,
  ): V4MiddlewareConfig {
    return {
      ...base,
      ...override,
      parse:
        override.parse !== undefined
          ? typeof override.parse === "object" && typeof base.parse === "object"
            ? { ...base.parse, ...override.parse }
            : override.parse
          : base.parse,
      logger:
        override.logger !== undefined
          ? typeof override.logger === "object" &&
            typeof base.logger === "object"
            ? { ...base.logger, ...override.logger }
            : override.logger
          : base.logger,
      security: this.mergeSecurity(base.security, override.security),
      compress:
        override.compress !== undefined ? override.compress : base.compress,
      session: override.session !== undefined ? override.session : base.session,
      static: override.static !== undefined ? override.static : base.static,
    };
  }

  /**
   * The preset's security with each setting that the overrides give in place of
   * the preset's. A setting is not merged further: `credentials` of the preset
   * must not end up beside an `origin` it was not written for.
   */
  private mergeSecurity(
    base: V4MiddlewareConfig["security"],
    given: V4MiddlewareConfig["security"],
  ): V4MiddlewareConfig["security"] {
    if (given === undefined) return base;
    if (!base || !given || typeof given !== "object") return given;
    const preset =
      typeof base === "object"
        ? base
        : this.getSecurityPreset(base === true ? "standard" : base);
    return {
      ...preset,
      ...Object.fromEntries(
        Object.entries(given).filter(([, value]) => value !== undefined),
      ),
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V4 ADVANCED FEATURES
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Conditional middleware application.
   */
  public when(
    condition: boolean | (() => boolean),
    handler: RequestHandler | (() => void),
  ): void {
    const shouldApply =
      typeof condition === "function" ? condition() : condition;

    if (shouldApply) {
      if (typeof handler === "function" && handler.length === 0) {
        // It's a callback function, execute it
        (handler as () => void)();
      } else {
        // It's a middleware handler
        this.addMiddleware(handler as RequestHandler);
      }
    }
  }

  /**
   * Auto-optimize middleware pipeline.
   */
  public optimize(config?: OptimizationConfig): void {
    if (config?.autoReorder) {
      this.reorderForPerformance();
    }

    if (config?.metrics) {
      this.enableProfiling();
    }

    this.bufferStartupLog("Middleware pipeline optimized");
  }

  /**
   * Reorder middleware for optimal performance.
   */
  private reorderForPerformance(): void {
    // Priority order: security first, then parsers, then logging, then others
    const priorityOrder: Record<MiddlewareCategory, number> = {
      security: 1,
      parser: 2,
      logging: 3,
      session: 4,
      validation: 5,
      static: 6,
      other: 7,
      error: 100, // Error handlers go last
    };

    this.middlewarePipeline.sort((a, b) => {
      const priorityA = (a.category && priorityOrder[a.category]) || 50;
      const priorityB = (b.category && priorityOrder[b.category]) || 50;
      if (priorityA !== priorityB) {
        return priorityA - priorityB;
      }
      return a.order - b.order;
    });

    this.invalidateCache();
  }

  /**
   * Analyze middleware pipeline.
   */
  public analyze(): PipelineAnalysis {
    const info = this.getPipelineInfo();
    const issues: Array<string> = [];
    const bottlenecks: Array<string> = [];

    // Check for common issues
    if (!this.middlewareExists("jsonParser")) {
      issues.push("No JSON body parser configured");
    }

    if (
      !this.middlewareExists("compression") &&
      process.env.NODE_ENV === "production"
    ) {
      issues.push("Compression not enabled in production");
    }

    if (
      !this.middlewareExists("rateLimit") &&
      process.env.NODE_ENV === "production"
    ) {
      issues.push("Rate limiting not enabled in production");
    }

    // Identify potential bottlenecks
    if (this.profilingEnabled && this.profiler) {
      const metrics = this.profiler.getAllMetrics();
      for (const metric of metrics) {
        if (metric.avgExecutionMs > 50) {
          bottlenecks.push(
            `${metric.name}: avg ${metric.avgExecutionMs.toFixed(2)}ms`,
          );
        }
      }
    }

    return {
      count: info.total,
      estimatedOverhead: info.total * 0.1, // Rough estimate: 0.1ms per middleware
      order: info.entries.map((e) => ({
        name: e.name,
        category: e.category,
        isBuiltIn: e.type === "built-in",
      })),
      issues,
      bottlenecks,
    };
  }

  /**
   * Get recommendations for improvement.
   */
  public getRecommendations(): Array<Recommendation> {
    const recommendations: Array<Recommendation> = [];
    const analysis = this.analyze();

    // Check compression
    if (!this.middlewareExists("compression")) {
      recommendations.push({
        type: "performance",
        severity: "medium",
        message: "Compression is not enabled. Responses can be 60-80% smaller.",
        action: "this.Middleware.compress()",
      });
    }

    // Check rate limiting in production
    if (
      !this.middlewareExists("rateLimit") &&
      process.env.NODE_ENV === "production"
    ) {
      recommendations.push({
        type: "security",
        severity: "high",
        message:
          "Rate limiting not enabled in production. API is vulnerable to abuse.",
        action: "this.Middleware.security({ rateLimit: true })",
      });
    }

    // Check helmet in production
    if (
      !this.middlewareExists("helmet") &&
      !this.middlewareExists("helmetMiddleware") &&
      process.env.NODE_ENV === "production"
    ) {
      recommendations.push({
        type: "security",
        severity: "high",
        message: "Security headers (Helmet) not enabled in production.",
        action: "this.Middleware.security('standard')",
      });
    }

    // Check for issues
    for (const issue of analysis.issues) {
      recommendations.push({
        type: "best-practice",
        severity: "low",
        message: issue,
      });
    }

    return recommendations;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V4 ALIAS: add() for addMiddleware()
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Add custom middleware to global pipeline.
   * Alias for addMiddleware() with shorter name.
   */
  public add(middleware: MiddlewareOptions): void {
    this.addMiddleware(middleware);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V4 RENDER ENGINE
  // ═══════════════════════════════════════════════════════════════════════════

  /** Render service instance (lazy initialized) */
  private renderService:
    import("../render/render-service.js").RenderService | null = null;

  /** Routes of the view debugger, which run after all other middleware. */
  private viewDebugRoutes: Router | null = null;

  /** Express app reference for render service */
  private expressApp: import("express").Application | null = null;

  /**
   * Set the Express app reference for render service initialization.
   * Called internally by AppExpress.
   * @internal
   */
  public setExpressApp(app: import("express").Application): void {
    this.expressApp = app;
  }

  /**
   * Configure view rendering with unified API.
   * Supports traditional engines (EJS, Pug, Handlebars) and modern frameworks (React, Vue, Svelte).
   *
   * @param config - Render configuration or preset name
   */
  public async render(
    config?:
      | import("../render/render-config.js").RenderConfig
      | import("../render/render-config.js").PresetName,
  ): Promise<void> {
    if (!this.expressApp) {
      throw new Error(
        "Express app not available. render() must be called within configureServices().",
      );
    }

    // Lazy import to avoid circular dependencies.
    // The `.js` extension is required by NodeNext for ESM consumers; the
    // CJS build also accepts it (TypeScript rewrites unchanged).
    const { RenderService } = await import("../render/render-service.js");

    if (!this.renderService) {
      this.viewDebugRoutes = Router();
      this.renderService = new RenderService(
        this.expressApp,
        this.viewDebugRoutes,
      );
    }

    await this.renderService.configure(config || {});

    // Buffer startup log
    const engine = this.renderService.getActiveEngine().name;
    this.bufferStartupLog(`Render engine configured: ${engine}`, "info");
  }

  /**
   * Get the render service instance.
   *
   * @returns Render service or null if not configured
   */
  public getRenderService():
    import("../render/render-service.js").RenderService | null {
    return this.renderService;
  }
}
