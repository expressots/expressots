/* eslint-disable @typescript-eslint/no-namespace */
import { Server as HTTPServer } from "http";
import { IConsoleMessage } from "./console.interface.js";

/**
 * Options of `shutdown` when an application starts to listen.
 * @public API
 */
export interface ShutdownOptions {
  /**
   * How long a stop may take, in milliseconds: what still starts, the requests
   * in progress and the shutdown hooks together. Requests are cut off two
   * seconds before the end (a fifth of it, when it is under 10 seconds), and a
   * provider's `shutdown()` that hangs is left behind one second before, so
   * that `serverShutdown()` always runs. Defaults to 10 000. Keep it below what
   * the platform waits before it kills the process: 30 seconds on Kubernetes,
   * 10 for `docker stop`.
   */
  timeout?: number;
}

/**
 * What `listen()` takes besides the port and the banner's details.
 * @public API
 */
export interface ListenOptions {
  /** How a signal ends the process, or `false` to handle signals yourself. */
  shutdown?: false | ShutdownOptions;
}

/**
 * Namespace for the Server Application.
 * @namespace Server
 * @public API
 */
export namespace Server {
  /**
   * Interface for the WebServer application implementation.
   */
  export interface IWebServer {
    listen(
      port: number | string,
      appInfo?: IConsoleMessage,
      options?: ListenOptions,
    ): Promise<IWebServerPublic>;
  }

  /**
   * Constructor type for IWebServer.
   */
  export interface IWebServerConstructor<T extends IWebServer> {
    new (): T;
  }

  /**
   * Interface for the WebServerBuilder.
   * @public API
   */
  export interface IWebServerBuilder {
    /**
     * Start listening on the given port.
     * @param port - The port number to listen on.
     * @param consoleMessage - Optional App info message to display on startup.
     * @param options - How the application stops on a signal.
     */
    listen(
      port: number | string,
      consoleMessage?: IConsoleMessage,
      options?: ListenOptions,
    ): Promise<IWebServerPublic>;
  }

  /**
   * Public Interface for the WebServer application.
   * @public API
   */
  export interface IWebServerPublic {
    /**
     * Get the underlying HTTP server. (default: Express.js)
     * @returns The underlying HTTP server after initialization.
     * @public API
     */
    getHttpServer(): Promise<HTTPServer>;

    /**
     * Get the port the server is listening on.
     * Useful for dynamic port assignment (port: 0) in testing scenarios.
     * @returns The actual port number the server is bound to.
     * @public API
     */
    getPort(): Promise<number>;
  }
}

export type IWebServer = Server.IWebServer;
export type IWebServerConstructor<T extends IWebServer> = Server.IWebServerConstructor<T>;
export type IWebServerBuilder = Server.IWebServerBuilder;
export type IWebServerPublic = Server.IWebServerPublic;
