/**
 * What the framework knows about the route that is handling a request:
 * its controller, its method and its guards.
 *
 * The exception filters, the guards and the guard context read these from
 * the request, as `req.__expressotsController` and four more fields. They
 * used to be written onto every request object. Five fields added to an
 * object Node and Express have already filled is enough to move it out of
 * the engine's fast representation, and every later read of any field of
 * the request then pays for it: measured on a route that returns a small
 * JSON object, about 17 microseconds of CPU per request, a tenth of the
 * whole request.
 *
 * They are kept beside the request instead, in a WeakMap, and read
 * through accessors on the request prototype of the application. A reader
 * sees the same five fields as before; the request object itself is not
 * touched.
 */

import type { Application, Request } from "express";

/** One route's facts. Built once when the route is registered. */
export interface RouteInfo {
  readonly controller: NewableFunction;
  readonly method: string;
  readonly controllerName: string;
  readonly controllerGuards: ReadonlyArray<unknown>;
  readonly methodGuards: ReadonlyArray<unknown>;
}

const routeInfoByRequest: WeakMap<object, RouteInfo> = new WeakMap();

/** Record which route is handling a request. */
export function setRouteInfo(req: Request, info: RouteInfo): void {
  routeInfoByRequest.set(req, info);
}

/** The route handling a request, once its handler has started. */
export function getRouteInfo(req: Request): RouteInfo | undefined {
  return routeInfoByRequest.get(req);
}

/** The field names readers use, and what each one returns. */
const ACCESSORS: ReadonlyArray<[string, (info: RouteInfo) => unknown]> = [
  ["__expressotsController", (info): unknown => info.controller],
  ["__expressotsMethod", (info): unknown => info.method],
  ["__expressotsControllerName", (info): unknown => info.controllerName],
  ["__expressotsControllerGuards", (info): unknown => info.controllerGuards],
  ["__expressotsMethodGuards", (info): unknown => info.methodGuards],
];

/**
 * Make the five fields readable on every request of an application.
 *
 * Express gives each request the application's `request` object as its
 * prototype, so an accessor defined there is found on every request and
 * costs nothing until it is read. Assigning to one of the fields still
 * works, and then sets it on that one request, as it always did.
 *
 * @param app - The Express application whose requests carry the fields.
 */
export function installRouteInfoAccessors(app: Application): void {
  // `request` is on every Express application; its typings leave it out.
  const prototype = (app as unknown as { request?: object }).request;
  if (!prototype) return;

  for (const [name, read] of ACCESSORS) {
    if (Object.prototype.hasOwnProperty.call(prototype, name)) continue;
    Object.defineProperty(prototype, name, {
      configurable: true,
      enumerable: false,
      get(this: object) {
        const info = routeInfoByRequest.get(this);
        return info ? read(info) : undefined;
      },
      set(this: object, value: unknown) {
        Object.defineProperty(this, name, {
          configurable: true,
          enumerable: true,
          writable: true,
          value,
        });
      },
    });
  }
}
