/* eslint-disable @typescript-eslint/no-explicit-any */
import * as fs from "fs";
import * as path from "path";
import { Logger } from "../../provider/logger/logger.provider.js";
import { appRequire, isInstalled } from "../../utils/node-require.js";
import type { EngineAdapter } from "../render-interface.js";
import type { Application } from "express";

/**
 * Whether a file is inside a folder. Both paths are absolute.
 *
 * @param paths - The path rules, `path.win32` to apply those of Windows.
 * @internal
 */
export function isInsideFolder(
  folder: string,
  file: string,
  paths: Pick<typeof path, "relative" | "isAbsolute" | "sep"> = path,
): boolean {
  const relative = paths.relative(folder, file);
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${paths.sep}`) &&
    // Another drive of Windows.
    !paths.isAbsolute(relative)
  );
}

/** The path without symbolic links, or as it is when nothing is there. */
function realPath(file: string): string {
  try {
    return fs.realpathSync.native(file);
  } catch {
    return file;
  }
}

/**
 * Base Engine Adapter
 *
 * @description Abstract base class for template engine adapters.
 * Provides common functionality like logging, caching, and package resolution.
 *
 * @public API
 */
export abstract class BaseEngineAdapter implements EngineAdapter {
  abstract readonly name: string;
  abstract readonly extensions: Array<string>;
  abstract readonly packageName: string;

  readonly supportsStreaming: boolean = false;
  readonly supportsSSR: boolean = false;

  protected logger: Logger;
  protected cache: Map<string, any> = new Map();
  protected viewsDir: string | Array<string> = "views";
  protected isInitialized: boolean = false;

  constructor() {
    this.logger = new Logger();
  }

  /**
   * Initialize and configure the engine.
   * Must be implemented by subclasses.
   */
  abstract setup(app: Application, options: any): Promise<void>;

  /**
   * Render a view to string.
   * Must be implemented by subclasses.
   */
  abstract render(view: string, data: any): Promise<string>;

  /**
   * Resolve and require a package from the user's project.
   * Provides helpful error messages if the package is not installed.
   *
   * @param packageName - Package name to resolve
   * @param options - Options to pass to the package if it's a function
   * @returns The resolved package module
   */
  protected resolvePackage(packageName: string, ...options: Array<any>): any {
    try {
      const packageResolved = appRequire()(packageName);

      if (typeof packageResolved === "function") {
        return packageResolved(...options);
      }

      if (
        packageResolved.default &&
        typeof packageResolved.default === "function"
      ) {
        return packageResolved.default(...options);
      }
      return packageResolved;
    } catch (error) {
      if (isInstalled(packageName)) {
        const message = `Template engine package '${packageName}' is installed, but could not be loaded: ${error}`;
        this.logger.warn(message, "render-engine");
        throw new Error(message);
      }
      this.logger.warn(
        `Package [${packageName}] not installed. Install it with: npm install ${packageName}`,
        "render-engine",
      );
      throw new Error(
        `Template engine package '${packageName}' is not installed. ` +
          `Run: npm install ${packageName}`,
      );
    }
  }

  /**
   * Check if a package is installed without throwing.
   *
   * @param packageName - Package name to check
   * @returns Whether the package is installed
   */
  protected isPackageInstalled(packageName: string): boolean {
    return isInstalled(packageName);
  }

  /**
   * Cache a compiled template.
   *
   * @param key - Cache key (usually view path)
   * @param compiled - Compiled template
   */
  protected cacheView(key: string, compiled: any): void {
    this.cache.set(key, compiled);
  }

  /**
   * Get a cached template.
   *
   * @param key - Cache key
   * @returns Cached template or undefined
   */
  protected getCachedView(key: string): any {
    return this.cache.get(key);
  }

  /**
   * Check if a template is cached.
   *
   * @param key - Cache key
   * @returns Whether the template is cached
   */
  protected hasCachedView(key: string): boolean {
    return this.cache.has(key);
  }

  /**
   * Clear the template cache.
   */
  protected clearCache(): void {
    this.cache.clear();
  }

  /**
   * Called when hot reload is triggered.
   * Clears the cache by default.
   */
  onHotReload(): void {
    this.clearCache();
    this.logger.info(`Cache cleared for engine: ${this.name}`, "render-engine");
  }

  /**
   * Called when cache should be invalidated.
   */
  onCacheInvalidate(): void {
    this.clearCache();
  }

  /**
   * Set the views directory.
   *
   * @param viewsDir - Views directory path(s)
   */
  protected setViewsDir(viewsDir: string | Array<string>): void {
    this.viewsDir = viewsDir;
  }

  /**
   * Get the views directory.
   *
   * @returns Views directory path(s)
   */
  protected getViewsDir(): string | Array<string> {
    return this.viewsDir;
  }

  /**
   * Find the file of a view. It is always inside one of the views folders,
   * also once symbolic links are followed: any other name is refused.
   *
   * @param view - View name, with or without one of the extensions
   * @param extensions - Extensions to try, in this order
   * @param subfolders - Folders of each views folder to look in, in this order
   * @returns Full path of the file. When there is none, the path it should
   *   have in the first views folder, for the error that names it.
   */
  protected resolveView(
    view: string,
    extensions: ReadonlyArray<string> = this.extensions,
    subfolders: ReadonlyArray<string> = [""],
  ): string {
    const folders = [this.getViewsDir()].flat().map((dir) => path.resolve(dir));
    const nameWith = (extension: string): string =>
      view.endsWith(extension) ? view : `${view}${extension}`;
    let leaves = false;

    for (const subfolder of subfolders) {
      for (const folder of folders) {
        for (const extension of extensions) {
          const file = path.join(folder, subfolder, nameWith(extension));
          if (!folders.some((root) => isInsideFolder(root, file))) {
            leaves = true;
            continue;
          }
          // It was checked when it was compiled.
          if (this.hasCachedView(file)) return file;
          if (!fs.existsSync(file)) continue;

          const real = realPath(file);
          if (!folders.some((root) => isInsideFolder(realPath(root), real))) {
            leaves = true;
            continue;
          }
          return file;
        }
      }
    }

    if (leaves) {
      throw new Error(
        `View '${view}' is outside viewsDir. ` +
          "Name a view inside it, or add the folder of the view to viewsDir, which takes a list.",
      );
    }
    return path.join(folders[0], nameWith(extensions[0]));
  }
}
