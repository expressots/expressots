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
import type { AppStructure, RouteInfo } from "../types/index.js";

/** One route, as the application serves it. */
export interface InspectRoute {
  method: string;
  /** Path including the global prefix, when one is set. */
  path: string;
  controller: string;
  /** Method of the controller that handles the route. */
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

export interface InspectMiddleware extends InspectClass {
  /** Where it runs: for every request, a controller's routes, or one route. */
  scope: string;
  /** Controllers it is attached to in their decorators. */
  appliesTo: Array<string>;
}

export interface InspectModule {
  name: string;
  file: string;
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

  const routes = options.routes
    .map((route): InspectRoute => ({
      method: route.method,
      path: route.path,
      controller: route.controller,
      handler: route.controllerMethod,
      ...(route.filePath && { file: relative(route.filePath) }),
      ...(route.lineNumber !== undefined && { line: route.lineNumber }),
      ...(route.middleware?.length && { middleware: [...route.middleware] }),
      ...(route.bodyDto && { body: route.bodyDto }),
    }))
    .sort(
      (a, b) =>
        a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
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

  return {
    schemaVersion: 1,
    source: "static",
    src: options.src,
    ...(options.globalPrefix && { globalPrefix: options.globalPrefix }),
    summary: {
      controllers: structure.controllers.length,
      routes: routes.length,
      services: structure.services.length,
      providers: structure.providers.length,
      middleware: structure.middleware.length,
      modules: structure.modules.length,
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
    middleware: structure.middleware
      .map((item) => ({
        ...describe(item),
        scope: item.scope,
        appliesTo: attachedTo(item.name),
      }))
      .sort(byName),
    modules: structure.modules
      .map((module) => ({
        name: module.name,
        file: relative(module.filePath),
        members: [...module.members],
      }))
      .sort(byName),
    dependencies,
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
      lines.push(
        `  ${entry.method.padEnd(method)}  ${entry.path.padEnd(route)}  ${entry.controller}.${entry.handler}${extras.length ? `  (${extras.join("; ")})` : ""}`,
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
      lines.push(
        `  ${item.name}  (${item.scope}${item.appliesTo.length ? `: ${item.appliesTo.join(", ")}` : ""})`,
      );
    }
  }

  if (report.modules.length > 0) {
    lines.push("", "Modules");
    for (const module of report.modules) {
      lines.push(`  ${module.name}: ${module.members.join(", ") || "(empty)"}`);
    }
  }

  return lines.join("\n");
}
