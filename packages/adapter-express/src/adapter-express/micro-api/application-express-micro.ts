import {
  IMiddleware,
  interfaces,
  isCheckRun,
  Logger,
  Middleware,
  setProblemJson,
} from "@expressots/core";
import { Env, IConsoleMessage } from "@expressots/shared";
import express from "express";
import { Server } from "http";
import { MiddlewareConfig } from "../application-express.types.js";
import { createDefaultErrorHandler } from "../express-utils/default-error-handler.js";
import { exitProcess } from "../express-utils/exit-process.js";
import {
  isSpaFallback,
  mountPath,
  mountPaths,
  mountSpaFallbacks,
  normalizePrefix,
  toHandler,
} from "../express-utils/path-middleware.js";
import { inTurns } from "../express-utils/turns.js";
import { withUnreadBodyHeaders } from "../express-utils/unread-body-headers.js";
import { IIOC, IOC } from "./application-express-micro-container.js";
import { IRoute, Route } from "./application-express-micro-route.js";
import { finishMicroCheckRun } from "./micro-check-run.js";

/**
 * Configuration options for the Express Micro API adapter
 * @public API
 */
export type MicroAPIConfig = {
  containerOptions: interfaces.ContainerOptions;
};

/**
 * Interface for the Create Method of Express Micro API adapter
 */
export interface ICreateMicroAPI {
  /**
   * Set the global route prefix
   * @param prefix - The global route prefix
   * @public API
   */
  setGlobalRoutePrefix(prefix: string): void;

  /**
   * Get the Container instance
   * @returns IIOC - The container instance interface
   * @public API
   */
  get Container(): IIOC;

  /**
   * Get the Express HTTP Server instance
   * @returns express.Application
   * @public API
   */
  getHttpServer(): Server;

  /**
   * Build the Web Server Micro API
   * @returns IWebServerMicroAPI
   * @public API
   */
  build(): IWebServerMicroAPI;
}

/**
 * Interface for the Build Method of the Web Server Micro API adapter
 */
export interface IWebServerMicroAPI {
  /**
   * Get the Middleware instance
   * @returns IMiddleware
   * @public API
   */
  get Middleware(): IMiddleware;

  /**
   * Get the Route instance
   * @returns IRoute
   * @public API
   */
  get Route(): IRoute;

  /**
   * Listen for incoming requests
   * @param port - The port to listen on
   * @param appInfo - Information about the application
   * @public API
   */
  listen(port: number | string, appInfo?: IConsoleMessage): Promise<void>;
}

class AppExpressMicro {
  private logger: Logger = new Logger();
  private app: express.Application;
  private httpServer: Server;
  private port: number;
  private environment: Env.Environment;
  private container: IIOC;
  private globalPrefix: string = "/";
  private middlewareManager: IMiddleware;
  private routeManager: IRoute;

  /**
   * Handle the exit of the server
   * @private
   */
  private handleExit(): void {
    exitProcess(0);
  }

  /**
   * Configure the middleware for the application
   * @private
   */
  private configureMiddleware(): void {
    const warnOfUnusable = (middleware: unknown): void =>
      this.logger.warn(
        `Middleware ${middleware?.constructor?.name || "unknown"} does not have a 'use' or 'handler' method`,
        "micro",
      );
    const pipeline = (this.middlewareManager as Middleware).getMiddlewarePipeline();

    for (const listed of pipeline) {
      if (isSpaFallback(listed)) continue;
      const entry = listed.middleware;
      const handler = toHandler(entry);
      if (handler) {
        this.app.use(...withUnreadBodyHeaders(handler));
      } else if ((entry as MiddlewareConfig | undefined)?.middlewares) {
        const config = entry as MiddlewareConfig;
        // As it is written too: that is where all of them ran up to 4.6.0.
        // Only a text is joined; Express reads a list or a RegExp itself.
        const path: unknown = config.path || "/";
        const at =
          config.path && typeof path === "string"
            ? [...new Set([path, ...mountPaths(this.globalPrefix, path)])]
            : ([path].flat() as Array<string | RegExp>);
        mountPath(this.app, at, config, warnOfUnusable);
      } else {
        warnOfUnusable(entry);
      }
    }
  }

  /**
   * Set the global route prefix
   * @param prefix - The global route prefix
   * @public API
   */
  public setGlobalRoutePrefix(prefix: string): void {
    this.globalPrefix = prefix;
  }

  /**
   * Get the Middleware instance
   * @returns IMiddleware
   * @public API
   */
  public get Middleware(): IMiddleware {
    return this.middlewareManager;
  }

  /**
   * Get the Route instance
   * @returns IRoute
   * @public API
   */
  public get Route(): IRoute {
    return this.routeManager;
  }

  /**
   * Get the Container instance
   * @returns IIOC
   * @public API
   */
  public get Container(): IIOC {
    return this.container;
  }

  /**
   * Get the Express HTTP Server instance
   * @returns express.Application
   * @public API
   */
  public getHttpServer(): Server {
    return this.httpServer;
  }

  /**
   * Create a new instance of the Express Micro API adapter
   * @param config - Configuration options
   * @returns ICreateMicroAPI
   * @public API
   */
  public create(config?: MicroAPIConfig): ICreateMicroAPI {
    this.app = express();
    this.routeManager = new Route(this.app);
    this.container = new IOC(config?.containerOptions);
    this.middlewareManager = new Middleware();

    this.environment = "development";

    return this as unknown as ICreateMicroAPI;
  }

  /**
   * Build the Web Server Micro API
   * @returns IWebServerMicroAPI
   * @public API
   */
  public build(): IWebServerMicroAPI {
    (this.routeManager as Route).setGlobalRoutePrefix(normalizePrefix(this.globalPrefix));
    return this as unknown as IWebServerMicroAPI;
  }

  /**
   * Listen for incoming requests
   * @param port - The port to listen on
   * @param appInfo - Information about the application
   * @public API
   */
  public async listen(port: number | string, appInfo?: IConsoleMessage): Promise<void> {
    const logger: Logger = new Logger();
    const normalizedPort = typeof port === "string" ? parseInt(port, 10) : port;

    this.configureMiddleware();
    setProblemJson(this.app, (this.middlewareManager as Middleware).isProblemJsonEnabled());

    (this.routeManager as Route).applyRoutes();
    mountSpaFallbacks(
      this.app,
      this.globalPrefix,
      (this.middlewareManager as Middleware).getMiddlewarePipeline(),
    );

    // With no handler registered, the framework answers as it does for the
    // other kinds of application.
    const errorHandler =
      this.Middleware.getErrorHandler() ??
      createDefaultErrorHandler(this.logger, {
        register: "app.Middleware.setErrorHandler({ problemJson: true })",
        context: "micro",
      });
    this.app.use(errorHandler as express.ErrorRequestHandler);

    // A check run stops here, with everything registered and no port opened.
    if (isCheckRun()) {
      return finishMicroCheckRun(this.app);
    }

    return new Promise((resolve, reject) => {
      this.httpServer = this.app.listen.call(inTurns(this.app), normalizedPort, () => {
        const address = this.httpServer.address();

        if (typeof address === "object" && address?.port) {
          this.port = address.port;
        } else {
          this.port = normalizedPort;
        }

        const name = appInfo?.appName || "ExpressoTS Micro";
        const version = appInfo?.appVersion || "1.0.0";
        logger.info(
          `${name} version ${version} is running on port ${this.port} - Environment: ${this.environment}`,
          "micro",
        );

        (["SIGTERM", "SIGHUP", "SIGBREAK", "SIGQUIT", "SIGINT"] as Array<NodeJS.Signals>).forEach(
          (signal) => {
            process.on(signal, this.handleExit.bind(this));
          },
        );
        resolve();
      });

      this.httpServer.on("error", (error) => {
        logger.error(`Error starting server: ${error.message}`, "micro");
        reject(error);
      });
    });
  }
}

/**
 * Create a new instance of the Express Micro API adapter
 * @param config - Configuration options
 * @returns ICreateMicroAPI
 * @public API
 */
export function createMicroAPI(config?: MicroAPIConfig): ICreateMicroAPI {
  const microAPI = new AppExpressMicro();
  const create = microAPI.create.bind(microAPI);
  return create(config);
}
