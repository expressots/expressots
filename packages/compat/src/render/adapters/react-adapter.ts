/* eslint-disable @typescript-eslint/no-explicit-any */
import * as path from "path";
import * as fs from "fs";
import { PassThrough, type Readable } from "stream";
import { pathToFileURL } from "node:url";
import { types } from "node:util";
import type { Application } from "express";
import express from "express";
import { appRequire } from "../../utils/node-require.js";
import { BaseEngineAdapter } from "./base-adapter.js";
import type { ReactConfig, SSRConfig } from "../render-config.js";

/**
 * Default React configuration.
 */
const REACT_DEFAULTS: ReactConfig = {
  viewsDir: path.join(process.cwd(), "views"),
  clientBundleDir: path.join(process.cwd(), "public", "assets"),
  streaming: true,
  ssr: {
    hydrate: true,
    streaming: true,
    preload: false,
  },
};

/** A value as JavaScript source that a script element can hold. */
function toScriptValue(value: unknown): string {
  return (JSON.stringify(value) ?? "undefined")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

/**
 * An `error` of a stream that nobody listens to ends the process, and
 * `pipe()` does not listen. Without a listener of the caller's, what the page
 * is piped into is closed, so that the client sees that the page broke off.
 */
function closeTargetsOnError(page: Readable): Readable {
  const targets: Array<NodeJS.WritableStream & { destroy?(): unknown }> = [];
  const pipe = page.pipe;
  // React listens as well, to stop its work.
  const own = page.listenerCount("error") + 1;
  page.pipe = function <T extends NodeJS.WritableStream>(
    target: T,
    options?: { end?: boolean },
  ): T {
    targets.push(target);
    pipe.call(this, target, options);
    // It failed before it was piped, and says so only once.
    if (page.errored && page.listenerCount("error") <= own)
      (target as { destroy?(): unknown }).destroy?.();
    return target;
  };
  page.on("error", () => {
    if (page.listenerCount("error") > own) return;
    for (const target of targets) target.destroy?.();
  });
  return page;
}

/**
 * Which version of a view's file is loaded, outside production. For the whole
 * process, as the module loader's own cache is.
 */
const loadedViews = new Map<string, { file: string; version: number }>();

/**
 * Forget a CommonJS view that has loaded a file which was changed since. Hot
 * reload takes a changed file out of `cache`; what has loaded it goes as well.
 *
 * @returns Whether the module is one to load again.
 */
function forgetOutdated(
  module: NodeModule,
  cache: NodeJS.Dict<NodeModule>,
  seen = new Map<NodeModule, boolean>(),
): boolean {
  const known = seen.get(module);
  if (known !== undefined) return known;
  seen.set(module, false);

  let outdated = cache[module.id] !== module;
  for (const child of module.children) {
    if (/[\\/]node_modules[\\/]/.test(child.id)) continue;
    if (forgetOutdated(child, cache, seen)) outdated = true;
  }
  if (outdated && cache[module.id] === module) delete cache[module.id];
  seen.set(module, outdated);
  return outdated;
}

/**
 * Forget a view whose file, or a file it has loaded, was changed.
 *
 * @returns The version to load. The first is 0.
 */
function currentVersion(componentPath: string): number {
  const { cache, resolve } = appRequire();
  const stat = fs.statSync(componentPath, { throwIfNoEntry: false });
  const file = `${stat?.mtimeMs}-${stat?.size}`;
  const loaded = loadedViews.get(componentPath);
  if (!loaded) {
    if (stat) loadedViews.set(componentPath, { file, version: 0 });
    return 0;
  }

  const id = stat ? resolve(componentPath) : componentPath;
  // tsx keeps a file that was imported with a version under both.
  const modules = [cache[id], cache[`${id}?v=${loaded.version}`]];
  let changed = loaded.file !== file;
  if (changed) delete cache[id];
  for (const module of modules)
    if (module && forgetOutdated(module, cache)) changed = true;
  if (changed) {
    loaded.file = file;
    loaded.version++;
  }
  return loaded.version;
}

/** What names a component's file, where a view's name has an extension. */
const COMPONENT_EXTENSIONS = ["", ".tsx", ".jsx", ".ts", ".js"];

/**
 * React Engine Adapter
 *
 * @description Adapter for React Server-Side Rendering (SSR).
 * Provides server rendering with client-side hydration support.
 *
 * @example
 * ```typescript
 * this.Middleware.render({
 *   engine: 'react',
 *   viewsDir: 'src/views',
 *   reactOptions: {
 *     ssr: { hydrate: true },
 *     clientBundleDir: 'public/assets'
 *   }
 * });
 * ```
 *
 * @public API
 */
export class ReactAdapter extends BaseEngineAdapter {
  readonly name = "react";
  readonly extensions = [".tsx", ".jsx"];
  readonly packageName = "react-dom";
  readonly supportsStreaming = true;
  readonly supportsSSR = true;

  private react: any = null;
  private reactDom: any = null;
  private reactDomServer: any = null;
  private options: ReactConfig = REACT_DEFAULTS;
  private app: Application | null = null;
  private componentCache = new Map<string, any>();

  /**
   * Initialize and configure the React engine.
   *
   * @param app - Express application instance
   * @param options - React configuration options
   */
  async setup(app: Application, options: ReactConfig = {}): Promise<void> {
    // Merge with defaults
    this.options = {
      ...REACT_DEFAULTS,
      ...options,
      ssr: {
        ...REACT_DEFAULTS.ssr,
        ...options.ssr,
      },
    };

    // Resolve React packages
    try {
      this.react = this.resolvePackage("react");
      this.reactDom = this.resolvePackage("react-dom");
      this.reactDomServer = this.resolvePackage("react-dom/server");
    } catch (error) {
      if (
        !["react", "react-dom"].every((name) => this.isPackageInstalled(name))
      )
        this.logger.error(
          "React packages not found. Install: npm install react react-dom",
          "render-engine",
        );
      throw error;
    }

    if (this.app !== app) this.renderFor(app);
    this.app = app;
    app.set("view engine", this.name);

    // Set views directory
    const viewsDir = this.options.viewsDir || REACT_DEFAULTS.viewsDir;
    this.setViewsDir(viewsDir!);

    // Serve client bundles if directory exists
    if (
      this.options.clientBundleDir &&
      fs.existsSync(this.options.clientBundleDir)
    ) {
      app.use("/assets", express.static(this.options.clientBundleDir));
    }

    this.isInitialized = true;
    this.logger.info("React SSR engine initialized", "render-engine");
  }

  /**
   * Let `res.render()` and `@Render()` find the components. Express gives an
   * engine the data together with `app.locals` and `res.locals`. The page
   * carries a component's data to the browser, so it gets the data alone.
   */
  private renderFor(app: Application): void {
    const render = app.render;
    app.render = (name: string, options?: any, callback?: any): void => {
      if (
        app.get("view engine") !== this.name ||
        !COMPONENT_EXTENSIONS.includes(path.extname(name))
      ) {
        (render as any).call(app, name, options, callback);
        return;
      }
      const done = typeof options === "function" ? options : callback;
      const data = { ...(done === options ? {} : options) };
      delete data._locals;
      // On a tick of its own: what `done` throws is not this promise's.
      this.render(name, data).then(
        (html) => process.nextTick(done, null, html),
        (error) => process.nextTick(done, error),
      );
    };
  }

  /**
   * Render a React component to string.
   *
   * @param view - Component name or path (without extension)
   * @param data - Props to pass to the component
   * @returns Rendered HTML string
   */
  async render(view: string, data: any): Promise<string> {
    if (!this.reactDomServer) {
      throw new Error("React engine not initialized. Call setup() first.");
    }

    try {
      // Load the component
      const Component = await this.loadComponent(view);

      // Create React element
      const element = this.react.createElement(Component, data);

      // Render to string
      const html = this.reactDomServer.renderToString(element);

      // Wrap with hydration script if enabled
      if (this.options.ssr?.hydrate) {
        return this.wrapWithHydration(html, view, data);
      }

      return html;
    } catch (error: any) {
      this.logger.error(
        `Failed to render React component '${view}': ${error.message}`,
        "render-engine",
      );
      throw error;
    }
  }

  /**
   * Render a React component as a stream.
   *
   * @param view - Component name or path
   * @param data - Props to pass to the component
   * @returns Readable stream of HTML
   */
  renderStream(view: string, data: any): NodeJS.ReadableStream {
    if (!this.reactDomServer) {
      throw new Error("React engine not initialized. Call setup() first.");
    }

    // Note: renderToPipeableStream is available in React 18+
    const renderMethod =
      this.reactDomServer.renderToPipeableStream ||
      this.reactDomServer.renderToNodeStream;

    if (!renderMethod) {
      throw new Error(
        "Streaming render not available. Upgrade to React 18 or use render() instead.",
      );
    }

    // Load component synchronously for streaming
    const Component = this.loadComponentSync(view);
    const element = this.react.createElement(Component, data);

    if (this.reactDomServer.renderToPipeableStream) {
      // React 18+ with Suspense support. React ends the stream itself, or
      // destroys it when there is no page to send.
      const page = new PassThrough();
      this.reactDomServer
        .renderToPipeableStream(element, {
          // Also for a part inside <Suspense>, whose fallback is sent then.
          onError: (error: unknown): void =>
            this.logger.error(
              `Failed to render React component '${view}': ${error instanceof Error ? error.message : String(error)}`,
              "render-engine",
            ),
        })
        .pipe(page);
      return closeTargetsOnError(page);
    } else {
      // React 17 and below
      return closeTargetsOnError(
        this.reactDomServer.renderToNodeStream(element),
      );
    }
  }

  /**
   * Load a React component asynchronously.
   *
   * @param view - Component name or path
   * @returns React component
   */
  private async loadComponent(view: string): Promise<any> {
    const componentPath = this.resolveComponentPath(view);

    // Check cache in production
    if (
      process.env.NODE_ENV === "production" &&
      this.componentCache.has(componentPath)
    ) {
      return this.componentCache.get(componentPath);
    }

    const version =
      process.env.NODE_ENV === "production" ? 0 : currentVersion(componentPath);

    try {
      // Dynamic import for ESM support. It takes a URL: a path is not one on
      // Windows, nor where a name has a character with a meaning in URLs.
      const url = pathToFileURL(componentPath);
      // A URL is imported once, so a changed view needs another one.
      if (version) url.search = `v=${version}`;
      const module = await import(url.href);
      const Component = module.default || module;

      // Cache in production
      if (process.env.NODE_ENV === "production") {
        this.componentCache.set(componentPath, Component);
      }

      return Component;
    } catch (error: any) {
      // Try require for CJS
      try {
        const module = appRequire()(componentPath);
        // Of an ES module, `require()` has the first version only.
        if (version && types.isModuleNamespaceObject(module)) throw error;
        const Component = module.default || module;

        if (process.env.NODE_ENV === "production") {
          this.componentCache.set(componentPath, Component);
        }

        return Component;
      } catch {
        // A failed import is remembered, too: the next one is to try again.
        const loaded = loadedViews.get(componentPath);
        if (loaded) loaded.file = "";
        throw new Error(
          `Failed to load React component '${view}': ${error.message}`,
        );
      }
    }
  }

  /**
   * Load a React component synchronously.
   *
   * @param view - Component name or path
   * @returns React component
   */
  private loadComponentSync(view: string): any {
    const componentPath = this.resolveComponentPath(view);

    if (this.componentCache.has(componentPath)) {
      return this.componentCache.get(componentPath);
    }

    if (process.env.NODE_ENV !== "production") currentVersion(componentPath);
    const module = appRequire()(componentPath);
    const Component = module.default || module;

    if (process.env.NODE_ENV === "production") {
      this.componentCache.set(componentPath, Component);
    }

    return Component;
  }

  /**
   * Resolve the full path to a React component.
   *
   * @param view - Component name or path
   * @returns Full path to the component file
   */
  private resolveComponentPath(view: string): string {
    return this.resolveView(
      view,
      [".tsx", ".jsx", ".ts", ".js"],
      ["", "pages"],
    );
  }

  /**
   * Wrap rendered HTML with hydration script.
   *
   * @param html - Rendered HTML
   * @param view - Component name
   * @param data - Props data
   * @returns Complete HTML document with hydration
   */
  private wrapWithHydration(html: string, view: string, data: any): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <script>
    window.__INITIAL_DATA__ = ${toScriptValue(data)};
    window.__COMPONENT__ = ${toScriptValue(view)};
  </script>
</head>
<body>
  <div id="root">${html}</div>
  <script src="/assets/client.js" defer></script>
</body>
</html>`;
  }

  /**
   * Handle hot reload.
   */
  onHotReload(): void {
    super.onHotReload();
    this.componentCache.clear();
    this.logger.info("React components cache cleared", "render-engine");
  }

  /**
   * Get SSR configuration.
   *
   * @returns SSR configuration
   */
  getSSRConfig(): SSRConfig | undefined {
    return this.options.ssr;
  }
}
