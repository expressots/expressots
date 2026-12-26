/**
 * Studio Orchestrator
 *
 * Two modes:
 * 1. UI-only mode (default): Just serves the UI, connects to agent in user's app
 * 2. Standalone mode: Starts its own agent (for demos or when not using core integration)
 */

import express, { Express, Request, Response, NextFunction } from "express";
import { createServer, Server } from "http";
import { io as SocketIOClient, Socket } from "socket.io-client";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { StudioAgent } from "@expressots/studio-agent";
import { isPort, withAgentPort } from "./page.js";

/**
 * Configuration options for the {@link Studio} orchestrator.
 *
 * All fields are optional at construction time; the constructor fills in
 * the defaults listed per field.
 */
export interface StudioConfig {
  /** Port the Studio UI HTTP server listens on. Default: 3333. */
  uiPort: number;
  /**
   * Interface the Studio UI HTTP server binds to. Defaults to
   * `127.0.0.1`, so the UI is reachable from this machine only. Falls
   * back to `EXPRESSOTS_STUDIO_UI_HOST`.
   */
  uiHost: string;
  /**
   * Port of the Studio Agent WebSocket server. In UI-only mode the Studio
   * probes this port for an agent running inside the user's app; in
   * standalone mode the embedded agent binds to it. The page connects to it
   * too. Default: 3334.
   */
  agentPort: number;
  /**
   * Path to the SQLite database used for request recording (standalone
   * mode only). Default: ".studio/studio.db".
   */
  dbPath: string;
  /** Source directory of the host application. Default: "./src". */
  srcPath: string;
  /** Service name reported by the embedded agent. Default: "expressots-app". */
  serviceName?: string;
  /** If true, starts a standalone agent (default: false, just serves UI) */
  standalone?: boolean;
}

/**
 * Orchestrator for ExpressoTS Studio: serves the Studio UI and connects
 * it to a Studio Agent.
 *
 * Operates in one of two modes, selected via `StudioConfig.standalone`:
 *
 * 1. UI-only mode (default): serves the UI and probes for an agent
 *    already running inside the user's application on `agentPort`.
 * 2. Standalone mode: starts its own embedded `StudioAgent` in addition
 *    to the UI server.
 *
 * Lifecycle: construct with optional config overrides, then call
 * `start()` to bring up the servers and `stop()` to tear them down.
 *
 * @example
 * ```typescript
 * const studio = new Studio({ uiPort: 3333, agentPort: 3334 });
 * await studio.start();
 * // ... later
 * await studio.stop();
 * ```
 */
export class Studio {
  private config: StudioConfig;
  private agent: StudioAgent | null = null;
  private uiApp: Express | null = null;
  private uiServer: Server | null = null;
  private agentClient: Socket | null = null;
  private agentConnected: boolean = false;

  /**
   * Create a Studio orchestrator.
   *
   * @param config - Partial configuration; any omitted field falls back
   *   to its documented default (see `StudioConfig`).
   * @throws When `agentPort` is not a port number.
   */
  constructor(config: Partial<StudioConfig> = {}) {
    this.config = {
      uiPort: config.uiPort ?? 3333,
      uiHost:
        config.uiHost ??
        (process.env.EXPRESSOTS_STUDIO_UI_HOST?.trim() || "127.0.0.1"),
      agentPort: config.agentPort ?? 3334,
      dbPath: config.dbPath ?? ".studio/studio.db",
      srcPath: config.srcPath ?? "./src",
      serviceName: config.serviceName ?? "expressots-app",
      standalone: config.standalone ?? false,
    };
    if (!isPort(this.config.agentPort)) {
      throw new RangeError(
        `The agent's port (--agent-port) has to be a whole number from 1 to 65535, not ${this.config.agentPort}.`,
      );
    }
  }

  /**
   * Start the Studio.
   *
   * In standalone mode this boots an embedded agent first; otherwise it
   * probes for an existing agent on `agentPort` (waiting up to 3 seconds).
   * In both cases the UI HTTP server is then started on `uiPort`.
   *
   * @returns Resolves once the UI server is listening. Rejects if the UI
   *   port cannot be bound.
   */
  async start(): Promise<void> {
    if (this.config.standalone) {
      await this.startAgent();
    } else {
      // UI-only mode: Try to connect to existing agent
      await this.connectToAgent();
    }

    // Start the UI server
    await this.startUIServer();
  }

  /**
   * Stop the Studio.
   *
   * Disconnects from a remote agent (if connected), closes the UI server,
   * and stops the embedded agent when one was started in standalone mode.
   * Safe to call when nothing is running.
   *
   * @returns Resolves once all owned servers have shut down.
   */
  async stop(): Promise<void> {
    // Disconnect from agent
    if (this.agentClient) {
      this.agentClient.disconnect();
      this.agentClient = null;
    }

    // Stop UI server
    if (this.uiServer) {
      await new Promise<void>((resolve) => {
        this.uiServer!.close(() => resolve());
      });
      this.uiServer = null;
    }

    // Stop agent (only if we started it)
    if (this.agent) {
      await this.agent.stop();
      this.agent = null;
    }
  }

  /** Connect to an existing agent running in the user's app */
  private async connectToAgent(): Promise<void> {
    // The agent binds 127.0.0.1 by default; name it explicitly so the probe
    // does not depend on how `localhost` resolves on this machine.
    const agentUrl = `http://127.0.0.1:${this.config.agentPort}`;
    const token = process.env.EXPRESSOTS_STUDIO_TOKEN?.trim();

    return new Promise((resolve) => {
      const probe = SocketIOClient(agentUrl, {
        transports: ["websocket"],
        reconnection: false,
        timeout: 3000,
        ...(token ? { auth: { token } } : {}),
      });
      this.agentClient = probe;

      const cleanup = (connected: boolean) => {
        this.agentConnected = connected;
        probe.removeAllListeners();
        probe.disconnect();
        if (this.agentClient === probe) {
          this.agentClient = null;
        }
        resolve();
      };

      const timeout = setTimeout(() => {
        if (!this.agentConnected) {
          cleanup(false);
        }
      }, 3000);

      probe.on("connect", () => {
        clearTimeout(timeout);
        cleanup(true);
      });

      probe.on("connect_error", () => {
        // Wait for timeout fallback; reconnection is disabled.
      });
    });
  }

  /** Start the Studio Agent (standalone mode only) */
  private async startAgent(): Promise<void> {
    this.agent = new StudioAgent({
      port: this.config.agentPort,
      dbPath: this.config.dbPath,
      serviceName: this.config.serviceName,
      enableRecording: true,
      enableProfiling: true,
    });

    try {
      await this.agent.start();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
      // The agent names the setting of an application; here it is an option.
      throw new Error(
        `Port ${this.config.agentPort} is taken, probably by the Studio agent of an application. ` +
          "Leave out --standalone to connect to that one, or choose a free port with --agent-port.",
        { cause: error },
      );
    }
  }

  /** Start the UI server */
  private async startUIServer(): Promise<void> {
    this.uiApp = express();
    this.uiApp.use(this.createRateLimiter(120, 60_000));

    // Try to find the built UI files
    const uiDistPath = this.findUIDistPath();

    if (uiDistPath && fs.existsSync(uiDistPath)) {
      // SPA fallback. Express 5 / path-to-regexp v8 dropped the implicit
      // `*` wildcard — bare `'*'` now throws `Missing parameter name at
      // index 1`. Use the v8-compliant named-splat form `/{*splat}` (the
      // `splat` identifier is conventional; the captured value is unused
      // because we always serve the same `index.html`). Without the
      // braces it does not match `/` itself.
      //
      // The shell is read once and served from memory: it does not change
      // while Studio runs, and this keeps the fallback, which matches
      // every unknown path, from reading the disk on each request.
      const indexHtml = withAgentPort(
        fs.readFileSync(path.join(uiDistPath, "index.html"), "utf-8"),
        this.config.agentPort,
      );
      const sendPage = (_req: Request, res: Response): void => {
        // Studio may be started with another agent port the next time.
        res.set("Cache-Control", "no-cache").type("html").send(indexHtml);
      };
      // Before the static files, whose index.html does not know the port.
      this.uiApp.get("/index.html", sendPage);
      this.uiApp.use(express.static(uiDistPath, { index: false }));
      this.uiApp.get("/{*splat}", sendPage);
    } else {
      // Development mode - show placeholder. Same v8 wildcard rules apply.
      this.uiApp.get("/*splat", (_req: Request, res: Response) => {
        res.send(this.getDevModeHTML());
      });
    }

    this.uiServer = createServer(this.uiApp);

    return new Promise((resolve, reject) => {
      // Always pass the host: without it Node binds every interface.
      this.uiServer!.listen(this.config.uiPort, this.config.uiHost, () => {
        resolve();
      });

      this.uiServer!.on("error", (err: Error) => {
        reject(err);
      });
    });
  }

  /**
   * Simple in-memory rate limiter for the local UI server. Studio binds
   * to localhost by default; this caps SPA fallback / static file churn
   * from runaway clients without adding a dependency.
   */
  private createRateLimiter(maxHits: number, windowMs: number) {
    const buckets = new Map<string, { count: number; resetAt: number }>();
    return (req: Request, res: Response, next: NextFunction): void => {
      const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
      const now = Date.now();
      let bucket = buckets.get(key);
      if (!bucket || now >= bucket.resetAt) {
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      if (bucket.count > maxHits) {
        res.status(429).send("Too many requests");
        return;
      }
      next();
    };
  }

  /** Find the bundled UI dist path */
  private findUIDistPath(): string | null {
    // The UI is bundled into this package at build time and lives at
    // `<package>/dist/ui/` next to the orchestrator's compiled JS.
    const here = path.dirname(fileURLToPath(import.meta.url));
    const candidate = path.resolve(here, "ui");
    return fs.existsSync(candidate) ? candidate : null;
  }

  /**
   * Resolve the brand icon SVG as a base64 data URI. Used by the dev-mode
   * fallback HTML, which is served as a catch-all when the UI bundle is
   * missing — so we can't rely on `/expressots-icon.svg` being reachable.
   * Returns a tiny inline SVG placeholder if the asset is missing.
   */
  private getIconDataUri(): string {
    try {
      const here = path.dirname(fileURLToPath(import.meta.url));
      const candidates = [
        path.resolve(here, "ui", "expressots-icon.svg"),
        path.resolve(here, "..", "public", "expressots-icon.svg"),
        path.resolve(here, "..", "..", "public", "expressots-icon.svg"),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) {
          const svg = fs.readFileSync(c, "utf8");
          return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
        }
      }
    } catch {
      // fall through
    }
    // Minimal inline fallback (green circle) — matches the brand tone but
    // ships zero external dependencies.
    const fallback =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<circle cx="32" cy="32" r="30" fill="#171717"/>' +
      '<circle cx="32" cy="32" r="22" fill="#3de678"/></svg>';
    return `data:image/svg+xml;base64,${Buffer.from(fallback).toString("base64")}`;
  }

  /** Get development mode HTML */
  private getDevModeHTML(): string {
    const modeText = this.config.standalone
      ? "🔧 Standalone Mode - Agent running here"
      : this.agentConnected
        ? "✅ Connected to your app's agent"
        : "⏳ Waiting for agent connection...";

    const modeColor = this.config.standalone
      ? "#f59e0b"
      : this.agentConnected
        ? "#22c55e"
        : "#6b7280";

    const iconDataUri = this.getIconDataUri();

    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="icon" type="image/svg+xml" href="${iconDataUri}">
  <title>ExpressoTS Studio</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #171717;
      color: #fff;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .container { text-align: center; padding: 40px; max-width: 600px; }
    .logo {
      width: 96px;
      height: 96px;
      margin: 0 auto 20px;
      display: block;
      border-radius: 50%;
      box-shadow: 0 8px 32px rgba(61, 230, 120, 0.2);
    }
    h1 {
      font-size: 2.5rem;
      margin-bottom: 10px;
      background: linear-gradient(90deg, #3de678, #19ce59);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }
    .subtitle { color: #9ca3af; font-size: 1.1rem; margin-bottom: 30px; }
    .status {
      background: rgba(61, 230, 120, 0.08);
      border: 1px solid ${modeColor}40;
      border-radius: 12px;
      padding: 20px 30px;
      margin-bottom: 30px;
    }
    .status h2 { color: ${modeColor}; font-size: 1.2rem; margin-bottom: 10px; }
    .status p { color: #9ca3af; }
    .agent-info {
      background: rgba(34, 197, 94, 0.1);
      border: 1px solid rgba(34, 197, 94, 0.3);
      border-radius: 8px;
      padding: 15px;
      margin-top: 20px;
    }
    .agent-info code { color: #22c55e; font-family: 'JetBrains Mono', monospace; }
    .instructions { color: #6b7280; font-size: 0.9rem; margin-top: 30px; line-height: 1.8; }
    .instructions code {
      background: rgba(255,255,255,0.1);
      padding: 2px 8px;
      border-radius: 4px;
      font-family: 'JetBrains Mono', monospace;
    }
    .help-box {
      background: rgba(99, 102, 241, 0.1);
      border: 1px solid rgba(99, 102, 241, 0.3);
      border-radius: 8px;
      padding: 20px;
      margin-top: 30px;
      text-align: left;
    }
    .help-box h3 { color: #818cf8; margin-bottom: 10px; }
    .help-box ol { padding-left: 20px; color: #9ca3af; }
    .help-box li { margin-bottom: 8px; }
  </style>
</head>
<body>
  <div class="container">
    <img class="logo" src="${iconDataUri}" alt="ExpressoTS" />
    <h1>ExpressoTS Studio</h1>
    <p class="subtitle">Developer Experience Platform</p>
    
    <div class="status">
      <h2>${modeText}</h2>
      <div class="agent-info">
        <code>ws://localhost:${this.config.agentPort}</code>
      </div>
    </div>
    
    ${
      !this.agentConnected && !this.config.standalone
        ? `
    <div class="help-box">
      <h3>📋 How to capture requests:</h3>
      <ol>
        <li>Install the agent in your app: <code>npm install @expressots/studio-agent</code></li>
        <li>Restart your ExpressoTS app</li>
        <li>Refresh this page</li>
      </ol>
    </div>
    `
        : ""
    }
    
    <p class="instructions">
      The Studio UI failed to load. Try reinstalling @expressots/studio.
    </p>
  </div>
</body>
</html>
    `;
  }

  /**
   * Check whether an agent is reachable.
   *
   * @returns True when a remote agent answered the connection probe, or
   *   when an embedded agent is running (standalone mode).
   */
  isAgentConnected(): boolean {
    return this.agentConnected || this.agent !== null;
  }

  /**
   * Get the embedded Studio Agent instance.
   *
   * @returns The agent started by this Studio in standalone mode, or null
   *   in UI-only mode.
   */
  getAgent(): StudioAgent | null {
    return this.agent;
  }

  /**
   * Get the resolved configuration (defaults applied).
   *
   * @returns A copy of the active configuration; mutating it has no effect.
   */
  getConfig(): StudioConfig {
    return { ...this.config };
  }
}
