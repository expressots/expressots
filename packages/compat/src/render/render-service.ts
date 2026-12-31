/* eslint-disable @typescript-eslint/no-explicit-any */
import * as path from "path";
import * as fs from "fs";
import type { Application, IRouter } from "express";
import { Logger } from "../provider/logger/logger.provider.js";
import { EngineRegistry } from "./render-registry.js";
import type { EngineAdapter, IRenderService } from "./render-interface.js";
import type {
  RenderConfig,
  RenderOptions,
  StreamOptions,
  RenderMetrics,
  EngineType,
  PresetName,
} from "./render-config.js";
import { EjsAdapter } from "./adapters/ejs-adapter.js";
import { PugAdapter } from "./adapters/pug-adapter.js";
import { HandlebarsAdapter } from "./adapters/handlebars-adapter.js";
import { ReactAdapter } from "./adapters/react-adapter.js";
import { AutoDetection } from "./features/auto-detection.js";
import { HotReload } from "./features/hot-reload.js";
import { TypeGenerator } from "./features/type-generator.js";
import { ViewDebugger } from "./features/view-debugger.js";
import { getPreset } from "./presets/index.js";
import { getPackageResolver } from "./utils/package-resolver.js";

/**
 * Names the options that were turned on and that nothing reads. `false` asks
 * for what happens anyway.
 */
function optionsWithoutEffect(config: RenderConfig): Array<string> {
  const { ssr, reactOptions } = config;
  const values: Record<string, unknown> = {
    streaming: config.streaming,
    layoutsDir: config.layoutsDir,
    "ssr.streaming": ssr?.streaming,
    "ssr.preload": ssr?.preload,
    "reactOptions.streaming": reactOptions?.streaming,
    "reactOptions.ssr.streaming": reactOptions?.ssr?.streaming,
    "reactOptions.ssr.preload": reactOptions?.ssr?.preload,
  };
  return Object.keys(values).filter((name) => values[name]);
}

/**
 * Render Service
 *
 * @description Main service for managing view rendering across different engines.
 * Provides a unified API for configuration, rendering, and introspection.
 *
 * @example
 * ```typescript
 * const renderService = new RenderService(app);
 * await renderService.configure({
 *   engine: 'react',
 *   viewsDir: 'src/views',
 *   ssr: { hydrate: true }
 * });
 * const html = await renderService.render('Home', { title: 'Welcome' });
 * ```
 *
 * @public API
 */
export class RenderService implements IRenderService {
  private registry: EngineRegistry;
  private config: RenderConfig = {};
  private app: Application;
  private logger: Logger;
  private activeEngine: EngineAdapter | null = null;
  private metrics: RenderMetrics = {
    totalRenders: 0,
    cacheHits: 0,
    cacheMisses: 0,
    avgRenderTime: 0,
    rendersByEngine: {},
  };
  private renderTimes: Array<number> = [];
  private isConfigured: boolean = false;

  // Features (lazy initialized)
  private hotReloader: any = null;
  private viewDebugger: any = null;
  private typeGenerator: any = null;

  /**
   * @param app - Express application
   * @param debugRoutes - Where the routes of the view debugger go. The
   *   middleware service gives a router that runs after all middleware of the
   *   application. Without one they go to `app`, where they are enabled.
   */
  constructor(
    app: Application,
    private readonly debugRoutes: IRouter = app,
  ) {
    this.app = app;
    this.logger = new Logger();
    this.registry = new EngineRegistry();

    // Register built-in adapters
    this.registerBuiltInAdapters();
  }

  /**
   * Configure the render service.
   *
   * @param config - Render configuration or preset name
   */
  async configure(config: RenderConfig | PresetName = {}): Promise<void> {
    // Resolve preset names to a concrete RenderConfig object first, so the
    // rest of the function deals with a single, well-typed shape (TS does
    // not carry parameter narrowing across reassignments reliably).
    let resolved: RenderConfig;
    if (typeof config === "string") {
      resolved = getPreset(config);
    } else {
      resolved = config;
      // Not for a preset by its name: nobody wrote its options.
      const unused = optionsWithoutEffect(config);
      if (unused.length > 0) {
        this.logger.warn(
          `Render options without effect: ${unused.join(", ")}. Remove them. ` +
            "To stream a page with React, call renderStream() of the render service.",
          "render-service",
        );
      }
    }

    // Apply smart defaults
    resolved = this.applyDefaults(resolved);

    // Auto-detect engine if needed
    if (resolved.engine === "auto" || !resolved.engine) {
      const autoDetector = new AutoDetection();
      resolved.engine = await autoDetector.detectEngine((name) =>
        this.registry.has(name),
      );
      this.logger.info(
        `Auto-detected render engine: ${resolved.engine}`,
        "render-service",
      );
    }

    this.config = resolved;

    // Get and configure the engine adapter
    const adapter = this.registry.get(resolved.engine as string);
    if (!adapter) {
      throw new Error(
        `Render engine '${resolved.engine}' not found or not registered. ` +
          `Set the engine option of this.Middleware.render() to one of: ${this.registry.getNames().join(", ")}.`,
      );
    }

    // Build engine-specific options
    const engineOptions = this.buildEngineOptions(resolved);

    await adapter.setup(this.app, engineOptions);
    this.activeEngine = adapter;

    // Enable features based on config
    if (
      resolved.watch === true ||
      (resolved.watch === "auto" && this.isDevelopment())
    ) {
      await this.enableHotReload();
    }

    if (
      resolved.debug === true ||
      (resolved.debug === undefined && this.isNamedDevelopment())
    ) {
      await this.enableViewDebugger();
    }

    this.isConfigured = true;
    this.logConfiguration();
  }

  /**
   * Register a custom engine adapter.
   *
   * @param adapter - Engine adapter to register
   */
  registerEngine(adapter: EngineAdapter): void {
    this.registry.register(adapter);
  }

  /**
   * Get an engine by name.
   *
   * @param name - Engine name
   * @returns Engine adapter or undefined
   */
  getEngine(name: string): EngineAdapter | undefined {
    return this.registry.get(name);
  }

  /**
   * Get the currently active engine.
   *
   * @returns Active engine adapter
   */
  getActiveEngine(): EngineAdapter {
    if (!this.activeEngine) {
      throw new Error("No render engine configured. Call configure() first.");
    }
    return this.activeEngine;
  }

  /**
   * Render a view to string.
   *
   * @param view - View name or path
   * @param data - Data to pass to the template
   * @param options - Additional render options
   * @returns Rendered HTML string
   */
  async render(
    view: string,
    data: any = {},
    options?: RenderOptions,
  ): Promise<string> {
    const adapter = this.getActiveEngine();
    const startTime = Date.now();

    try {
      const html = await adapter.render(view, { ...data, ...options?.locals });

      // Update metrics
      this.updateMetrics(adapter.name, Date.now() - startTime);

      return html;
    } catch (error: any) {
      this.logger.error(
        `Render failed for view '${view}': ${error.message}`,
        "render-service",
      );
      throw error;
    }
  }

  /**
   * Render a view as a stream.
   *
   * @param view - View name or path
   * @param data - Data to pass to the template
   * @param options - Stream options
   * @returns Readable stream of HTML
   */
  renderStream(
    view: string,
    data: any = {},
    options?: StreamOptions,
  ): NodeJS.ReadableStream {
    const adapter = this.getActiveEngine();

    if (!adapter.supportsStreaming || !adapter.renderStream) {
      throw new Error(
        `Engine '${adapter.name}' does not support streaming. Use render() instead.`,
      );
    }

    return adapter.renderStream(view, { ...data, ...options?.locals });
  }

  /**
   * Enable hot reload for views.
   */
  async enableHotReload(): Promise<void> {
    if (this.hotReloader) return;

    this.hotReloader = new HotReload(this.config.viewsDir || "views");
    this.hotReloader.setOnChange(() => {
      // Notify active engine
      this.activeEngine?.onHotReload?.();
    });
    this.hotReloader.start();
  }

  /**
   * Enable view type generation.
   */
  async enableTypeGeneration(): Promise<void> {
    if (this.typeGenerator) return;

    this.typeGenerator = new TypeGenerator();

    const viewsDir = this.config.viewsDir;
    if (viewsDir) {
      const dir = Array.isArray(viewsDir) ? viewsDir[0] : viewsDir;
      await this.typeGenerator.generateViewTypes(dir);
    }
  }

  /**
   * Enable the view debugger endpoint. Within an application, call it in
   * `configureServices()`.
   */
  async enableViewDebugger(): Promise<void> {
    if (this.viewDebugger) return;

    this.viewDebugger = new ViewDebugger(this);
    this.viewDebugger.registerRoutes(this.debugRoutes);
  }

  /**
   * Get list of registered engine names.
   *
   * @returns Array of engine names
   */
  getRegisteredEngines(): Array<string> {
    return this.registry.getNames();
  }

  /**
   * Get list of discovered view files.
   *
   * @returns Array of view file paths
   */
  getViewFiles(): Array<string> {
    const viewsDir = this.config.viewsDir || "views";

    // Return synchronously cached result or empty array
    // Full scan is sync for immediate return
    try {
      const files: Array<string> = [];

      const scanDir = (dirPath: string): void => {
        if (!fs.existsSync(dirPath)) return;

        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dirPath, entry.name);
          if (entry.isDirectory()) {
            scanDir(fullPath);
          } else if (entry.isFile()) {
            files.push(fullPath);
          }
        }
      };

      [viewsDir].flat().forEach(scanDir);
      return files;
    } catch {
      return [];
    }
  }

  /**
   * Get current configuration.
   *
   * @returns Render configuration
   */
  getConfig(): RenderConfig {
    return { ...this.config };
  }

  /**
   * Get render metrics.
   *
   * @returns Render metrics
   */
  getMetrics(): RenderMetrics {
    return { ...this.metrics };
  }

  /**
   * Check if an engine is available (installed).
   *
   * @param engine - Engine type to check
   * @returns Whether the engine is available
   */
  isEngineAvailable(engine: EngineType): boolean {
    const adapter = this.registry.get(engine);
    if (!adapter) return false;

    const resolver = getPackageResolver();
    return resolver.isInstalled(adapter.packageName);
  }

  /**
   * Register built-in engine adapters.
   */
  private registerBuiltInAdapters(): void {
    this.registry.register(new EjsAdapter());
    this.registry.register(new PugAdapter());
    this.registry.register(new HandlebarsAdapter());
    this.registry.register(new ReactAdapter());
  }

  /**
   * Apply default configuration values.
   *
   * @param config - User configuration
   * @returns Configuration with defaults applied
   */
  private applyDefaults(config: RenderConfig): RenderConfig {
    const isDev = this.isDevelopment();

    return {
      ...config,
      engine: config.engine ?? "auto",
      viewsDir: config.viewsDir || path.join(process.cwd(), "views"),
      cache: config.cache === "auto" ? !isDev : (config.cache ?? !isDev),
      watch: config.watch === "auto" ? isDev : (config.watch ?? isDev),
      debug: config.debug ?? this.isNamedDevelopment(),
      streaming: config.streaming ?? true,
    };
  }

  /**
   * Build engine-specific options from config.
   *
   * @param config - Render configuration
   * @returns Engine options
   */
  private buildEngineOptions(config: RenderConfig): any {
    const engine = config.engine as EngineType;

    const baseOptions = {
      viewsDir: config.viewsDir,
      cache: config.cache === true,
    };

    switch (engine) {
      case "ejs":
        return {
          ...baseOptions,
          ...config.ejsOptions,
          serverOptions: {
            cache: config.cache === true,
            ...config.ejsOptions?.serverOptions,
          },
        };
      case "pug":
        return {
          ...baseOptions,
          ...config.pugOptions,
        };
      case "hbs":
        return {
          ...baseOptions,
          partialsDir: config.partialsDir,
          ...config.hbsOptions,
        };
      case "react":
        return {
          ...baseOptions,
          clientBundleDir: config.clientBundleDir,
          ssr: config.ssr,
          streaming: config.streaming,
          ...config.reactOptions,
        };
      default:
        return baseOptions;
    }
  }

  /**
   * Update render metrics.
   *
   * @param engineName - Engine that performed the render
   * @param renderTime - Time taken to render in ms
   */
  private updateMetrics(engineName: string, renderTime: number): void {
    this.metrics.totalRenders++;
    this.renderTimes.push(renderTime);

    // Keep only last 100 render times for average
    if (this.renderTimes.length > 100) {
      this.renderTimes.shift();
    }

    // Calculate average
    this.metrics.avgRenderTime =
      this.renderTimes.reduce((a, b) => a + b, 0) / this.renderTimes.length;

    // Track by engine
    this.metrics.rendersByEngine[engineName] =
      (this.metrics.rendersByEngine[engineName] || 0) + 1;
  }

  /**
   * Whether views are read again when they change: everywhere but in
   * production, as for `bootstrap()`, which takes an unset `NODE_ENV` for
   * development.
   */
  private isDevelopment(): boolean {
    return process.env.NODE_ENV !== "production";
  }

  /**
   * Whether `NODE_ENV` says development by name. What answers requests about
   * the application itself needs that: a server may leave it unset.
   */
  private isNamedDevelopment(): boolean {
    return process.env.NODE_ENV === "development";
  }

  /**
   * Log the current configuration.
   */
  private logConfiguration(): void {
    const engine = this.activeEngine?.name || "unknown";
    const viewsDir = this.config.viewsDir || "views";
    const features: Array<string> = [];

    if (this.config.watch) features.push("hot-reload");
    if (this.config.debug) features.push("debug");
    if (this.config.ssr?.hydrate) features.push("ssr");

    this.logger.info(
      `Render engine: ${engine} | Views: ${viewsDir} | Features: ${features.join(", ") || "none"}`,
      "render-service",
    );
  }
}
