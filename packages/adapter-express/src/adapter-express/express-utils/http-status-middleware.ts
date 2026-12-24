import "reflect-metadata";

import { Request, Response, NextFunction } from "express";
import { ExpressoMiddleware } from "@expressots/core";
import { HTTP_CODE_METADATA } from "./constants.js";
import { normalizePrefix } from "./path-middleware.js";

/**
 * Middleware that applies the status code to the response.
 * @returns express.RequestHandler
 */
function isEmpty(record: Record<string, unknown>): boolean {
  for (const _key in record) {
    return false;
  }
  return true;
}

export class HttpStatusCodeMiddleware extends ExpressoMiddleware {
  private readonly globalPrefix: string;
  /** What a path below the prefix begins with. */
  private readonly belowPrefix: string;
  private compiled:
    | { mapping: Record<string, number>; size: number; patterns: Array<[RegExp, number]> }
    | undefined;

  constructor(globalPrefix: string = "/") {
    super();
    this.globalPrefix = normalizePrefix(globalPrefix);
    this.belowPrefix = `${this.globalPrefix}/`;
  }

  use(req: Request, res: Response, next: NextFunction): void | Promise<void> {
    const statusCodeMapping = Reflect.getMetadata(HTTP_CODE_METADATA.httpCode, Reflect) as
      Record<string, number> | undefined;

    // No route declares a status code: there is no path to look up, and
    // the default for the method is the answer.
    if (!statusCodeMapping || isEmpty(statusCodeMapping)) {
      this.setDefaultStatusCode(req, res);
      next();
      return;
    }

    let path = req.path;
    if (
      this.globalPrefix !== "/" &&
      (path === this.globalPrefix || path.startsWith(this.belowPrefix))
    ) {
      path = path.slice(this.globalPrefix.length);
    }

    path = path.endsWith("/") ? path.slice(0, -1) : path;
    const formattedMethod = req.method.toLowerCase();

    path = `${path || "/"}/-${formattedMethod}`;

    const statusCode = statusCodeMapping[path];
    let explicitStatus: number | null = null;

    if (statusCode) {
      res.status(statusCode);
      explicitStatus = statusCode;
    } else {
      const patternMatchStatusCode = this.findMatchingParameterPath(path, statusCodeMapping);

      if (patternMatchStatusCode) {
        res.status(patternMatchStatusCode);
        explicitStatus = patternMatchStatusCode;
      } else {
        this.setDefaultStatusCode(req, res);
      }
    }

    /**
     * When @Http(...) declares an explicit status, honor it even when the
     * client sent conditional headers (If-None-Match / If-Modified-Since).
     *
     * Without this, Express's `res.send()` evaluates `req.fresh` (which is
     * `true` for any 2xx status whose ETag matches the request's
     * If-None-Match) and silently rewrites our 201/202/206/etc. into 304
     * Not Modified. That makes @Http() unreliable in any caching
     * environment — including a developer hitting refresh in their
     * browser. We override `req.fresh` to always return `false` for this
     * one response so the explicit status wins.
     *
     * For the 200 default we leave Express's freshness behavior alone, so
     * normal GET caching still works as expected.
     */
    if (explicitStatus !== null && explicitStatus !== 200) {
      try {
        Object.defineProperty(req, "fresh", {
          configurable: true,
          enumerable: true,
          get: () => false,
        });
      } catch {
        // Some proxied / decorated request objects make this property
        // non-configurable. In that case we fall back to stripping the
        // conditional headers entirely, which has the same effect on
        // Express's freshness check.
        delete req.headers["if-none-match"];
        delete req.headers["if-modified-since"];
      }
    }

    next();
  }

  /**
   * Find the matching parameter path.
   * @param path - The path to match.
   * @param mapping - The mapping to check.
   * @param method - The method to check.
   * @returns The status code if found, otherwise null.
   **/
  private findMatchingParameterPath(path: string, mapping: Record<string, number>): number | null {
    for (const [pattern, statusCode] of this.patternsOf(mapping)) {
      if (pattern.test(path)) {
        return statusCode;
      }
    }

    return null;
  }

  /**
   * The patterns of a mapping, compiled once. They used to be compiled for
   * every request that had no exact match: one regular expression per
   * route that declares a status code, each time.
   *
   * The mapping grows when a controller is decorated later (a module
   * loaded on demand), so the patterns are rebuilt when its size changes.
   */
  private patternsOf(mapping: Record<string, number>): Array<[RegExp, number]> {
    const keys = Object.keys(mapping);
    const cached = this.compiled;
    if (cached && cached.mapping === mapping && cached.size === keys.length) {
      return cached.patterns;
    }
    const patterns = keys.map((pathCode): [RegExp, number] => [
      new RegExp("^" + pathCode.replace(/:[^\s/]+/g, "([^/]+)") + "$"),
      mapping[pathCode],
    ]);
    this.compiled = { mapping, size: keys.length, patterns };
    return patterns;
  }

  /**
   * Set the default status code based on the request method.
   * @param req - The request object.
   * @param res - The response object.
   **/
  private setDefaultStatusCode(req: Request, res: Response): void {
    switch (req.method.toLowerCase()) {
      case "get":
        res.statusCode = 200;
        break;
      case "post":
        res.statusCode = 201;
        break;
      case "put":
        res.statusCode = 204;
        break;
      case "patch":
        res.statusCode = 204;
        break;
      case "delete":
        res.statusCode = 204;
        break;
      default:
        res.statusCode = 200;
        break;
    }
  }
}
