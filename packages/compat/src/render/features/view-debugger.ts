import * as path from "path";
import type { IRouter, NextFunction, Request, Response } from "express";
import { isInsideFolder } from "../adapters/base-adapter.js";
import type { IRenderService } from "../render-interface.js";
import { Logger } from "../../provider/logger/logger.provider.js";

/** What a request that failed is answered with. The error is in the log. */
const VIEW_DEBUGGER_FAILED =
  "The view debugger could not answer. The application's log says why.";

const toUrlPath = (file: string): string => file.split(path.sep).join("/");

/** Headers a proxy or a tunnel adds: with one, the caller is elsewhere. */
const RELAYED = [
  "forwarded",
  "via",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-real-ip",
];

const LOCAL_ADDRESS = /^(::1|(::ffff:)?127(\.\d{1,3}){3})$/i;
const LOCAL_HOST =
  /^(([a-z0-9-]+\.)*localhost\.?|127(\.\d{1,3}){3}|\[::1\])(:\d+)?$/i;

/**
 * Whether a request was made on this machine and to a local name, and not by a
 * page of another website. It reads the connection and `Host`, never `req.ip`
 * or `req.hostname`: with a trusted proxy those are what a header says.
 *
 * A proxy on this machine that passes a local `Host` and adds no header cannot
 * be told from a developer. The `debug` option says so.
 */
function isLocalRequest(req: Request): boolean {
  // Browsers send it; curl and older browsers do not.
  const site = req.headers["sec-fetch-site"] ?? "none";
  return (
    (site === "none" || site === "same-origin") &&
    LOCAL_ADDRESS.test(req.socket.remoteAddress ?? "") &&
    LOCAL_HOST.test(req.headers.host ?? "") &&
    RELAYED.every((name) => req.headers[name] === undefined)
  );
}

/**
 * View Debugger
 *
 * @description Provides debug endpoints for inspecting the render system.
 * On when `NODE_ENV` is `development`, or with `debug: true`. They answer only
 * requests made on the same machine to a local name; for any other caller the
 * routes do not exist.
 *
 * @public API
 */
export class ViewDebugger {
  private renderService: IRenderService;
  private logger: Logger;
  private isRegistered: boolean = false;

  constructor(renderService: IRenderService) {
    this.renderService = renderService;
    this.logger = new Logger();
  }

  /**
   * Register debug routes on the Express app.
   *
   * @param app - Express application or router
   */
  registerRoutes(app: IRouter): void {
    if (this.isRegistered) {
      return;
    }

    const local =
      (answer: (req: Request, res: Response) => unknown) =>
      (req: Request, res: Response, next: NextFunction): void => {
        if (isLocalRequest(req)) answer(req, res);
        else next();
      };

    // Main debug endpoint
    app.get(
      "/__views",
      local((req, res) => this.handleViewsEndpoint(req, res)),
    );

    // Preview a view. The view name can contain slashes (e.g.
    // `users/profile`), so we use a named splat (`*view`) — the
    // path-to-regexp v6 form `:view(*)` shipped by Express 4 is not
    // valid in path-to-regexp v8 (Express 5) and now throws
    // `Missing parameter name`. Path-to-regexp v8 captures the splat
    // segments as `req.params.view: string[]`; the helpers below
    // normalise that to a slash-joined string for backward compat.
    app.get(
      "/__views/preview/*view",
      local((req, res) => this.handlePreviewEndpoint(req, res)),
    );

    // Get view info — same shape as preview.
    app.get(
      "/__views/info/*view",
      local((req, res) => this.handleInfoEndpoint(req, res)),
    );

    // Get metrics
    app.get(
      "/__views/metrics",
      local((req, res) => this.handleMetricsEndpoint(req, res)),
    );

    this.isRegistered = true;
    this.logger.info("View debugger enabled at /__views", "view-debugger");
  }

  /**
   * Handle the main views endpoint.
   */
  private handleViewsEndpoint(req: Request, res: Response): void {
    try {
      const data = {
        engines: this.renderService.getRegisteredEngines(),
        activeEngine: this.renderService.getActiveEngine().name,
        views: this.viewNames(),
        config: this.viewConfig(),
        metrics: this.renderService.getMetrics(),
        endpoints: {
          list: "GET /__views",
          preview: "GET /__views/preview/:view",
          info: "GET /__views/info/:view",
          metrics: "GET /__views/metrics",
        },
      };

      res.type("json").json(data);
    } catch (error: unknown) {
      this.answerFailure(res, "GET /__views", error);
    }
  }

  /** The folders of the views, as full paths. */
  private viewFolders(): Array<string> {
    return [this.renderService.getConfig().viewsDir ?? "views"]
      .flat()
      .map((dir) => path.resolve(dir));
  }

  /** The files in the views folders, each named from its folder. */
  private viewNames(): Array<string> {
    const folders = this.viewFolders();
    return this.renderService.getViewFiles().map((name) => {
      const file = path.resolve(name);
      const folder = folders.find((dir) => isInsideFolder(dir, file));
      return folder
        ? toUrlPath(path.relative(folder, file))
        : path.basename(file);
    });
  }

  /** What helps to find a view, without saying where the application is. */
  private viewConfig(): { engine?: string; viewsDir: Array<string> } {
    const root = process.cwd();
    return {
      engine: this.renderService.getConfig().engine,
      viewsDir: this.viewFolders().map((dir) =>
        isInsideFolder(root, dir)
          ? toUrlPath(path.relative(root, dir))
          : path.basename(dir),
      ),
    };
  }

  /**
   * Handle the view preview endpoint.
   */
  private async handlePreviewEndpoint(
    req: Request,
    res: Response,
  ): Promise<void> {
    try {
      const view = this.resolveViewParam(req.params.view);
      const data = req.query.data ? JSON.parse(req.query.data as string) : {};

      const html = await this.renderService.render(view, data);

      res.setHeader("Content-Type", "text/html");
      res.send(this.wrapPreview(view, html));
    } catch (error: unknown) {
      this.answerFailure(res, "GET /__views/preview/:view", error, {
        view: this.resolveViewParam(req.params.view),
      });
    }
  }

  /**
   * Normalise the `view` route param across Express 4 and 5.
   *
   * Express 4 / path-to-regexp v6 captured `/__views/preview/:view(*)`
   * as a single string. Express 5 / path-to-regexp v8 changed the
   * named-splat capture to `string[]` (one entry per slash-separated
   * segment). The view engine needs the slash-joined form, so we always
   * collapse the array shape back to that.
   */
  private resolveViewParam(value: unknown): string {
    if (Array.isArray(value)) return value.join("/");
    return typeof value === "string" ? value : "";
  }

  /**
   * Handle the view info endpoint.
   */
  private handleInfoEndpoint(req: Request, res: Response): void {
    try {
      const view = this.resolveViewParam(req.params.view);
      const matchingFiles = this.viewNames().filter((file) =>
        file.includes(view),
      );

      res.type("json").json({
        view,
        files: matchingFiles,
        engine: this.renderService.getActiveEngine().name,
      });
    } catch (error: unknown) {
      this.answerFailure(res, "GET /__views/info/:view", error);
    }
  }

  /**
   * Handle the metrics endpoint.
   */
  private handleMetricsEndpoint(req: Request, res: Response): void {
    try {
      res.type("json").json(this.renderService.getMetrics());
    } catch (error: unknown) {
      this.answerFailure(res, "GET /__views/metrics", error);
    }
  }

  /**
   * Answer a request that failed with a fixed sentence, and log the error
   * with the route it happened in.
   */
  private answerFailure(
    res: Response,
    route: string,
    error: unknown,
    members: Record<string, unknown> = {},
  ): void {
    this.logger.error(`${route} failed`, "view-debugger", error);
    res
      .status(500)
      .type("json")
      .json({ error: VIEW_DEBUGGER_FAILED, ...members });
  }

  /**
   * Wrap preview HTML with debug info.
   */
  private wrapPreview(view: string, html: string): string {
    const safeView = this.escapeHtml(view);
    const safeEngine = this.escapeHtml(
      this.renderService.getActiveEngine().name,
    );

    return `<!DOCTYPE html>
<html>
<head>
  <title>View Preview: ${safeView}</title>
  <style>
    .debug-bar {
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      background: #1a1a2e;
      color: #eee;
      padding: 8px 16px;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 13px;
      z-index: 99999;
      display: flex;
      align-items: center;
      gap: 16px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.2);
    }
    .debug-bar strong {
      color: #00d9ff;
    }
    .debug-bar a {
      color: #ff6b6b;
      text-decoration: none;
    }
    .debug-bar a:hover {
      text-decoration: underline;
    }
    .content-wrapper {
      padding-top: 50px;
    }
  </style>
</head>
<body>
  <div class="debug-bar">
    <span>📁 <strong>${safeView}</strong></span>
    <span>|</span>
    <span>Engine: <strong>${safeEngine}</strong></span>
    <span>|</span>
    <a href="/__views">← Back to Views</a>
  </div>
  <div class="content-wrapper">
    ${html}
  </div>
</body>
</html>`;
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
}
