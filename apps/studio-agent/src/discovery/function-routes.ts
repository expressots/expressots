/**
 * Routes and middleware registered by calling functions.
 *
 * An application built with `micro()`, from `@expressots/adapter-express`
 * or from `@expressots/micro`, has no controllers. It registers a
 * route with `app.get("/users", listUsers)` and a middleware with
 * `app.use(cors())`. One built with `createMicroAPI()` does it through
 * what `build()` returns: `server.Route.get("/users", listUsers)`.
 *
 * This reads those calls from the source, the way the route scanner
 * reads decorators: by their text, with nothing executed.
 *
 * What it follows, and what it does not:
 *
 * - A variable given the result of `micro()`, in the file that declares
 *   it and in the files that import it by that name.
 * - A parameter or variable typed `MicroApp`, which is how a function
 *   that registers routes is handed the application.
 * - Calls chained on any of those: `app.get(...).post(...)`.
 * - `<anything>.Route.get(...)`, in a project that builds an application
 *   with `createMicroAPI()`.
 * - Not an application reached under another name with no type, and not
 *   a route whose path is not written as a string. The second kind is
 *   returned as unread, so a report can say it is there.
 */

import type {
  ConfiguredMiddlewareInfo,
  FunctionAppInfo,
  FunctionRouteInfo,
  HttpMethod,
  UnreadFunctionRouteInfo,
} from "../types/index.js";
import {
  lineAt,
  middlewareIdentifierFromArg,
  readCallArguments,
  splitTopLevelArgs,
  stringLiteralValue,
} from "./source-text.js";

/** A source file with its comments blanked: see `blankComments`. */
export interface FunctionSource {
  filePath: string;
  code: string;
}

export interface FunctionScan {
  apps: FunctionAppInfo[];
  routes: FunctionRouteInfo[];
  unread: UnreadFunctionRouteInfo[];
  middleware: ConfiguredMiddlewareInfo[];
}

type Factory = "micro" | "createMicroAPI";

const ROUTE_VERBS = ["get", "post", "put", "patch", "delete"] as const;
const APP_CALLS = [...ROUTE_VERBS, "use", "setErrorHandler"].join("|");
/** A call chained on the one before it: `.post(`. */
const CHAINED_CALL = new RegExp(`^\\s*\\.\\s*(${APP_CALLS})\\s*\\(`);
// `server.Route.get(`, and `app.build().Route.get(` where nothing names it.
const ROUTE_MEMBER_CALL = new RegExp(
  `(?:([\\w$.]+)|\\))\\s*\\.\\s*Route\\s*\\.\\s*(${ROUTE_VERBS.join("|")}|define)\\s*\\(`,
  "g",
);
// `micro()` comes from either package: adapter-express's, on Express, and
// @expressots/micro's, on the Fetch API. Both take `globalPrefix` and
// register routes and middleware the same way.
const IMPORT_FROM_ADAPTER =
  /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']@expressots\/(?:adapter-express|micro)["']/g;
const IMPORT_FROM_PROJECT =
  /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']\.[^"']*["']/g;

/** A name as text for a regular expression, every special character escaped. */
const escapeForRegExp = (name: string): string =>
  name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether an argument is a function written in place. */
function isInlineFunction(arg: string): boolean {
  const text = arg.trim();
  return (
    /^(?:async\b|function\b|\()/.test(text) ||
    /^[A-Za-z_$][\w$]*\s*=>/.test(text)
  );
}

/** A handler as a report names it. */
function nameOfHandler(arg: string): string {
  const text = arg.trim();
  if (isInlineFunction(text)) return "(inline)";
  // `listUsers`, `users.list`: the name as written.
  if (/^[A-Za-z_$][\w$.]*$/.test(text)) return text;
  // `asyncHandler(listUsers)`: what wraps it.
  return middlewareIdentifierFromArg(text) ?? "(inline)";
}

const oneLine = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 160 ? `${flat.slice(0, 157)}...` : flat;
};

/** The names a file's `import { a, b as c }` statements bring in. */
function importedNames(
  code: string,
  statement: RegExp,
): Array<[string, string]> {
  statement.lastIndex = 0;
  return [...code.matchAll(statement)]
    .flatMap((match) => match[1].split(","))
    .map((entry) => entry.trim().split(/\s+as\s+/))
    .filter(([name]) => Boolean(name))
    .map(([name, alias]) => [name, alias ?? name]);
}

/** What one file says about function applications, before files are put together. */
interface FileFacts extends FunctionSource {
  /** Variables given the result of `micro()`, with the prefix it was built with. */
  declared: Map<string, string | undefined>;
  /** Where a call that builds an application ends, to follow calls chained on it. */
  chainStarts: Array<{
    after: number;
    app: string;
    prefix: string | undefined;
  }>;
}

/**
 * Read every route and middleware that the given files register by
 * calling functions.
 *
 * @param sources - The project's source files, comments blanked.
 * @returns The applications found, their routes, the route calls that
 *   could not be read, and the middleware they set up.
 */
export function scanFunctionApps(
  sources: ReadonlyArray<FunctionSource>,
): FunctionScan {
  const scan: FunctionScan = {
    apps: [],
    routes: [],
    unread: [],
    middleware: [],
  };

  // First what each file builds: an application can be declared in one
  // file and given its routes in another.
  const files = sources.map((source): FileFacts => {
    const facts: FileFacts = {
      ...source,
      declared: new Map(),
      chainStarts: [],
    };
    const factories = importedNames(source.code, IMPORT_FROM_ADAPTER).filter(
      ([name]) => name === "micro" || name === "createMicroAPI",
    );
    // `import { micro as build }` is called as build().
    for (const [name, local] of new Map(
      factories.map(([name, local]) => [name, local]),
    )) {
      const factory = name as Factory;
      const call = new RegExp(
        `(?:(?:const|let|var)\\s+([\\w$]+)\\s*(?::[^=;]+)?=\\s*(?:await\\s+)?)?(?<![\\w$.])${escapeForRegExp(local)}\\s*(?:<[^(;]*>)?\\s*\\(`,
        "g",
      );
      let match: RegExpExecArray | null;
      while ((match = call.exec(source.code)) !== null) {
        const callAt = match.index + match[0].lastIndexOf(local);
        scan.apps.push({
          factory,
          filePath: source.filePath,
          line: lineAt(source.code, callAt),
        });
        if (factory !== "micro") continue;
        const argsStart = match.index + match[0].length;
        const args = readCallArguments(source.code, argsStart);
        if (args === null) continue;
        const prefix =
          /globalPrefix\s*:\s*(["'`])([^"'`$]*)\1/.exec(args)?.[2] || undefined;
        const variable = match[1];
        if (variable) facts.declared.set(variable, prefix);
        facts.chainStarts.push({
          after: argsStart + args.length,
          app: variable ?? `${local}()`,
          prefix,
        });
      }
    }
    return facts;
  });

  const projectApps = new Map<string, string | undefined>();
  for (const file of files) {
    for (const [name, prefix] of file.declared) {
      if (!projectApps.has(name)) projectApps.set(name, prefix);
    }
  }
  // An application handed to a function arrives without its options.
  // With one application in the project, it can only be that one.
  const onlyPrefix =
    projectApps.size === 1 ? [...projectApps.values()][0] : undefined;
  const usesCreateMicroAPI = scan.apps.some(
    (app) => app.factory === "createMicroAPI",
  );

  for (const file of files) {
    const { code, filePath } = file;

    /** Read one call on an application; returns where the call ends. */
    const readCall = (
      app: string,
      prefix: string | undefined,
      verb: string,
      callAt: number,
      argsStart: number,
    ): number => {
      const argsText = readCallArguments(code, argsStart);
      if (argsText === null) return -1;
      const end = argsStart + argsText.length;
      const args = splitTopLevelArgs(argsText);
      const line = lineAt(code, callAt);
      const call = oneLine(`${app}.${verb}(${argsText})`);

      if (verb === "setErrorHandler") {
        scan.middleware.push({
          name: "errorHandler",
          call,
          filePath,
          line,
          scope: "global",
        });
        return end;
      }

      if (verb === "use") {
        const mountedAt = stringLiteralValue(args[0]);
        for (const arg of mountedAt === null ? args : args.slice(1)) {
          scan.middleware.push({
            name: isInlineFunction(arg)
              ? "custom"
              : (middlewareIdentifierFromArg(arg) ?? "custom"),
            call,
            filePath,
            line,
            scope: mountedAt === null ? "global" : "path",
          });
        }
        return end;
      }

      // A route: a path, then middleware, then the handler. With one
      // argument it is something else, such as Express's `app.get("env")`.
      if (args.length < 2) return end;
      const path = stringLiteralValue(args[0]);
      if (path === null) {
        scan.unread.push({ call, filePath, line });
        return end;
      }
      const route: FunctionRouteInfo = {
        method: verb.toUpperCase() as HttpMethod,
        path,
        ...(prefix && { prefix }),
        api: "micro",
        app,
        handler: nameOfHandler(args[args.length - 1]),
        filePath,
        line,
        middleware: [],
      };
      for (const arg of args.slice(1, -1)) addMiddleware(route, arg);
      scan.routes.push(route);
      return end;
    };

    /** Read the calls chained after the one that ends at `end`. */
    const followChain = (
      app: string,
      prefix: string | undefined,
      end: number,
    ): void => {
      let at = end;
      while (at >= 0) {
        const rest = code.slice(at + 1);
        const next = CHAINED_CALL.exec(rest);
        if (!next) return;
        const callAt = at + 1 + next[0].indexOf(next[1]);
        at = readCall(app, prefix, next[1], callAt, at + 1 + next[0].length);
      }
    };

    const receivers = new Map<string, string | undefined>(file.declared);
    for (const match of code.matchAll(
      /([A-Za-z_$][\w$]*)\s*\??\s*:\s*MicroApp\b/g,
    )) {
      if (!receivers.has(match[1])) receivers.set(match[1], onlyPrefix);
    }
    for (const [name, local] of importedNames(code, IMPORT_FROM_PROJECT)) {
      if (projectApps.has(name) && !receivers.has(local)) {
        receivers.set(local, projectApps.get(name));
      }
    }

    for (const [app, prefix] of receivers) {
      const call = new RegExp(
        `(?<![\\w$.])${escapeForRegExp(app)}\\s*\\.\\s*(${APP_CALLS})\\s*\\(`,
        "g",
      );
      let match: RegExpExecArray | null;
      while ((match = call.exec(code)) !== null) {
        const end = readCall(
          app,
          prefix,
          match[1],
          match.index,
          match.index + match[0].length,
        );
        followChain(app, prefix, end);
      }
    }
    for (const start of file.chainStarts) {
      followChain(start.app, start.prefix, start.after);
    }

    if (!usesCreateMicroAPI) continue;
    ROUTE_MEMBER_CALL.lastIndex = 0;
    let member: RegExpExecArray | null;
    while ((member = ROUTE_MEMBER_CALL.exec(code)) !== null) {
      const argsStart = member.index + member[0].length;
      const argsText = readCallArguments(code, argsStart);
      if (argsText === null) continue;
      const all = splitTopLevelArgs(argsText);
      const app = `${member[1] ?? "build()"}.Route`;
      const line = lineAt(code, member.index);
      const call = oneLine(`${app}.${member[2]}(${argsText})`);
      // define(method, path, handler, ...middleware); the others start at the path.
      const method =
        member[2] === "define" ? stringLiteralValue(all[0]) : member[2];
      const args = member[2] === "define" ? all.slice(1) : all;
      if (args.length < 2) continue;
      const path = stringLiteralValue(args[0]);
      if (
        path === null ||
        method === null ||
        !(ROUTE_VERBS as ReadonlyArray<string>).includes(method.toLowerCase())
      ) {
        scan.unread.push({ call, filePath, line });
        continue;
      }
      const route: FunctionRouteInfo = {
        method: method.toUpperCase() as HttpMethod,
        path,
        api: "createMicroAPI",
        app,
        // Here the handler comes first, and middleware after it.
        handler: nameOfHandler(args[1]),
        filePath,
        line,
        middleware: [],
      };
      for (const arg of args.slice(2)) addMiddleware(route, arg);
      scan.routes.push(route);
    }
  }

  return scan;
}

/**
 * Record one middleware of a route. `validateBody(Schema)` is recorded
 * as the route's body: that is what it says about the route.
 */
function addMiddleware(route: FunctionRouteInfo, arg: string): void {
  const validated = /^validateBody\s*\(\s*([A-Za-z_$][\w$.]*)/.exec(arg.trim());
  if (validated) {
    route.body = validated[1];
    return;
  }
  route.middleware.push(
    isInlineFunction(arg)
      ? "(inline)"
      : (middlewareIdentifierFromArg(arg) ?? "(inline)"),
  );
}
