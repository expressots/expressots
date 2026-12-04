/**
 * The project's structure as one document, for `expressots inspect`.
 *
 * The scanner already finds controllers, routes, services, providers,
 * middleware, modules and who depends on whom, for the Studio UI. This
 * turns one scan into a report a tool can read in a single call instead
 * of opening the source files one by one.
 *
 * Everything in it is read from source. Nothing is executed, so it shows
 * what the code declares, not what a running application registered.
 */

import * as path from "node:path";
import {
  joinPrefixWithRoute,
  normaliseGlobalPrefix,
} from "../openapi/path-utils.js";
import type {
  AppStructure,
  FunctionRouteInfo,
  RouteInfo,
} from "../types/index.js";

/**
 * One route, as the application serves it.
 *
 * A route is declared in one of two ways, and says which by the member
 * it has: `controller` for a decorated method of a controller, `app`
 * for a route registered by a call such as `app.get("/users", listUsers)`.
 */
export interface InspectRoute {
  method: string;
  /** Path including the global prefix, when one is set. */
  path: string;
  /** The controller, for a route declared on one. */
  controller?: string;
  /** What the route is registered on, for a route registered by a call. */
  app?: string;
  /**
   * What handles the route: the controller's method, or the function
   * given in the call, `(inline)` when it is written there.
   */
  handler: string;
  file?: string;
  line?: number;
  /** Middleware named on the route or its controller. */
  middleware?: Array<string>;
  /** Class or schema of the request body, when one is declared. */
  body?: string;
}

/** A class the container builds: a controller, service, provider or middleware. */
export interface InspectClass {
  name: string;
  file: string;
  /** Names of what it asks the container for. */
  dependencies: Array<string>;
}

/**
 * A middleware: a class of the project, or something the application
 * sets up by calling its middleware service, such as
 * `this.Middleware.applyPreset("api")`.
 */
export interface InspectMiddleware extends InspectClass {
  /**
   * Where it runs: `global` for every request, `controller` for a
   * controller's routes, `route` for one route, `registered` for a
   * middleware given a name that routes pick it by.
   */
  scope: string;
  /** Controllers it is attached to in their decorators. */
  appliesTo: Array<string>;
  /** For what the application sets up by a call: the call as written. */
  call?: string;
  /** Line of that call. */
  line?: number;
}

export interface InspectModule {
  /** The module's name, or `(inline)` for one that has none. */
  name: string;
  file: string;
  /** Line of its `CreateModule(` call. */
  line?: number;
  /** True for a module with no name, as in `configContainer([CreateModule([...])])`. */
  inline?: boolean;
  /** Classes the module lists, nested modules expanded. */
  members: Array<string>;
}

export interface InspectDependency {
  /** The class that asks the container for something. */
  from: string;
  /** What it asks for. */
  to: string;
  /** What kind of class `from` is: a controller, service or provider. */
  fromKind: string;
}

/**
 * The report `expressots inspect --json` prints.
 *
 * `schemaVersion` changes when a field is renamed or removed. Fields may
 * be added without changing it.
 */
export interface InspectReport {
  schemaVersion: 1;
  /** How the facts were gathered. */
  source: "static";
  /** The folder that was scanned. */
  src: string;
  /** Global route prefix found in the source, when there is one. */
  globalPrefix?: string;
  summary: {
    controllers: number;
    routes: number;
    services: number;
    providers: number;
    middleware: number;
    modules: number;
    dependencies: number;
  };
  routes: Array<InspectRoute>;
  controllers: Array<InspectClass & { routes: number }>;
  services: Array<InspectClass>;
  providers: Array<InspectClass>;
  middleware: Array<InspectMiddleware>;
  modules: Array<InspectModule>;
  dependencies: Array<InspectDependency>;
  /**
   * What the project holds that the report does not show, in words.
   * Absent when there is nothing to say. Present for a route registered
   * by a call whose path is not written as a string, and for an
   * application built with `micro()` on which no route was found.
   */
  notRead?: Array<string>;
}

export interface InspectReportOptions {
  /** The folder that was scanned, as the user gave it. */
  src: string;
  /** Folder that file paths are made relative to. */
  cwd: string;
  /** Global route prefix, already applied to `routes`. */
  globalPrefix?: string;
  /** The routes to list; pass them with the global prefix applied. */
  routes: ReadonlyArray<RouteInfo>;
}

const byName = <T extends { name: string }>(a: T, b: T): number =>
  a.name.localeCompare(b.name);

/**
 * Build the report from one scan.
 *
 * File paths come out relative to `cwd` with forward slashes, and every
 * list is sorted, so two runs over the same source give the same text on
 * any machine.
 *
 * @param structure - What the scanner found.
 * @param options - Where it looked, and the routes to list.
 */
export function buildInspectReport(
  structure: AppStructure,
  options: InspectReportOptions,
): InspectReport {
  const relative = (file: string): string =>
    path
      .relative(options.cwd, path.resolve(options.cwd, file))
      .split(path.sep)
      .join("/");

  const describe = (item: {
    name: string;
    filePath: string;
    dependencies: Array<string>;
  }): InspectClass => ({
    name: item.name,
    file: relative(item.filePath),
    dependencies: [...item.dependencies].sort(),
  });

  // A route registered by a call gets its application's own prefix:
  // the one micro() was built with, or the project's for createMicroAPI().
  const servedAt = (route: FunctionRouteInfo): string => {
    const prefix = normaliseGlobalPrefix(
      route.api === "micro" ? route.prefix : options.globalPrefix,
    );
    const path = route.path.startsWith("/") ? route.path : `/${route.path}`;
    return prefix ? joinPrefixWithRoute(prefix, path) : path;
  };
  const functionRoutes = structure.functionRoutes ?? [];

  const routes = [
    ...options.routes.map((route): InspectRoute => ({
      method: route.method,
      path: route.path,
      controller: route.controller,
      handler: route.controllerMethod,
      ...(route.filePath && { file: relative(route.filePath) }),
      ...(route.lineNumber !== undefined && { line: route.lineNumber }),
      ...(route.middleware?.length && { middleware: [...route.middleware] }),
      ...(route.bodyDto && { body: route.bodyDto }),
    })),
    ...functionRoutes.map((route): InspectRoute => ({
      method: route.method,
      path: servedAt(route),
      app: route.app,
      handler: route.handler,
      file: relative(route.filePath),
      line: route.line,
      ...(route.middleware.length > 0 && { middleware: [...route.middleware] }),
      ...(route.body && { body: route.body }),
    })),
  ].sort(
    (a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
  );

  // The scanner keeps two kinds of edge in one list: a class asking the
  // container for another, and a middleware attached to a controller.
  // They mean different things, so they are reported apart.
  const dependencies = structure.dependencies
    .filter((edge) => edge.type !== "middleware")
    .map((edge): InspectDependency => ({
      from: edge.source,
      to: edge.target,
      fromKind: edge.type,
    }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  const attachedTo = (middleware: string): Array<string> =>
    structure.dependencies
      .filter(
        (edge) => edge.type === "middleware" && edge.source === middleware,
      )
      .map((edge) => edge.target)
      .sort();

  // By name, and for two of one name by where they are written.
  const byNameThenPlace = <
    T extends { name: string; file: string; line?: number },
  >(
    a: T,
    b: T,
  ): number =>
    a.name.localeCompare(b.name) ||
    a.file.localeCompare(b.file) ||
    (a.line ?? 0) - (b.line ?? 0);

  // Middleware is of two kinds: the project's own classes, and what the
  // application sets up by calling its middleware service. A project
  // that only does the second still has middleware.
  const middleware: Array<InspectMiddleware> = [
    ...structure.middleware.map((item) => ({
      ...describe(item),
      scope: item.scope,
      appliesTo: attachedTo(item.name),
    })),
    ...(structure.configuredMiddleware ?? []).map((item) => ({
      name: item.name,
      file: relative(item.filePath),
      dependencies: [],
      scope: item.scope,
      appliesTo: [],
      call: item.call,
      line: item.line,
    })),
  ].sort(byNameThenPlace);

  // Modules too: the ones with a name, and the ones written where they
  // are used, which is how a new application declares its only module.
  const modules: Array<InspectModule> = [
    ...structure.modules,
    ...(structure.inlineModules ?? []),
  ]
    .map((module) => ({
      name: module.name,
      file: relative(module.filePath),
      ...(module.line !== undefined && { line: module.line }),
      ...(module.inline && { inline: true }),
      members: [...module.members],
    }))
    .sort(byNameThenPlace);

  // What is in the project and not in the report, said in words: zeroes
  // alone would read as "nothing here".
  const place = (item: { filePath: string; line: number }): string =>
    `${relative(item.filePath)}:${item.line}`;
  const inOrder = <T extends { filePath: string; line: number }>(
    items: ReadonlyArray<T>,
  ): Array<T> =>
    [...items].sort(
      (a, b) =>
        relative(a.filePath).localeCompare(relative(b.filePath)) ||
        a.line - b.line,
    );
  const unread = structure.unreadFunctionRoutes ?? [];
  const notRead = [
    ...inOrder(unread).map(
      (item) =>
        `${place(item)} registers a route whose path is not written as a string, so it is not listed: ${item.call}`,
    ),
    // An application with no route found on it: its routes are
    // registered somewhere the scan does not follow.
    ...(functionRoutes.length === 0 && unread.length === 0
      ? inOrder(structure.functionApps ?? []).map(
          (app) =>
            `${place(app)} builds an application with ${app.factory}(), and no route registered on it was found. A route registered on it under another name, or in code the scan does not follow, is not in this report.`,
        )
      : []),
  ];

  // The prefix one micro() application was built with is the project's,
  // when the project sets none in another way.
  const builtWith = new Set(
    functionRoutes
      .filter((route) => route.api === "micro")
      .map((route) => normaliseGlobalPrefix(route.prefix) ?? ""),
  );
  const globalPrefix =
    options.globalPrefix ??
    (builtWith.size === 1 ? [...builtWith][0] || undefined : undefined);

  return {
    schemaVersion: 1,
    source: "static",
    src: options.src,
    ...(globalPrefix && { globalPrefix }),
    summary: {
      controllers: structure.controllers.length,
      routes: routes.length,
      services: structure.services.length,
      providers: structure.providers.length,
      middleware: middleware.length,
      modules: modules.length,
      dependencies: dependencies.length,
    },
    routes,
    controllers: structure.controllers
      .map((controller) => ({
        ...describe(controller),
        routes: controller.routes.length,
      }))
      .sort(byName),
    services: structure.services.map(describe).sort(byName),
    providers: structure.providers.map(describe).sort(byName),
    middleware,
    modules,
    dependencies,
    ...(notRead.length > 0 && { notRead }),
  };
}

/**
 * The report as text for a person: the counts, the routes, and who
 * depends on whom.
 */
export function formatInspectReport(report: InspectReport): string {
  const count = (n: number, one: string, many = `${one}s`): string =>
    `${n} ${n === 1 ? one : many}`;
  const { summary } = report;
  const lines: Array<string> = [
    `${[
      count(summary.controllers, "controller"),
      count(summary.routes, "route"),
      count(summary.services, "service"),
      count(summary.providers, "provider"),
      count(summary.middleware, "middleware", "middleware"),
      count(summary.modules, "module"),
    ].join(", ")}. Read from ${report.src}; nothing was run.`,
  ];
  if (report.globalPrefix) {
    lines.push(`Global prefix: ${report.globalPrefix}`);
  }

  if (report.routes.length > 0) {
    lines.push("", "Routes");
    const method = Math.max(
      ...report.routes.map((route) => route.method.length),
    );
    const route = Math.max(...report.routes.map((entry) => entry.path.length));
    for (const entry of report.routes) {
      const extras = [
        entry.body ? `body ${entry.body}` : "",
        entry.middleware?.length
          ? `middleware ${entry.middleware.join(", ")}`
          : "",
      ].filter(Boolean);
      // A controller's method, or what a call registered on an application.
      const handledBy = entry.controller
        ? `${entry.controller}.${entry.handler}`
        : `${entry.app} -> ${entry.handler}`;
      lines.push(
        `  ${entry.method.padEnd(method)}  ${entry.path.padEnd(route)}  ${handledBy}${extras.length ? `  (${extras.join("; ")})` : ""}`,
      );
    }
  }

  if (report.dependencies.length > 0) {
    lines.push("", "Dependencies (who asks the container for what)");
    for (const edge of report.dependencies) {
      lines.push(`  ${edge.from} -> ${edge.to}`);
    }
  }

  if (report.middleware.length > 0) {
    lines.push("", "Middleware");
    for (const item of report.middleware) {
      // A call is shown with where it is written: that is where to
      // change it. A class is shown with what it is attached to.
      const detail = item.call
        ? `, ${item.file}:${item.line}`
        : item.appliesTo.length
          ? `: ${item.appliesTo.join(", ")}`
          : "";
      lines.push(`  ${item.name}  (${item.scope}${detail})`);
    }
  }

  if (report.modules.length > 0) {
    lines.push("", "Modules");
    for (const module of report.modules) {
      const name = module.inline
        ? `(inline, ${module.file}:${module.line})`
        : module.name;
      lines.push(`  ${name}: ${module.members.join(", ") || "(empty)"}`);
    }
  }

  if (report.notRead?.length) {
    lines.push("", "Not in this report");
    for (const note of report.notRead) lines.push(`  ${note}`);
  }

  return lines.join("\n");
}
