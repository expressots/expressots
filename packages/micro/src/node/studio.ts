/**
 * ExpressoTS Studio for a micro application on Node. `serve()` starts the
 * Studio agent the way adapter-express does: in development, or when asked
 * for, and only when `@expressots/studio-agent` is installed. The agent
 * then lists the routes from `app.routes()` and records each request
 * through a wrapper around the fetch handler, so it works whatever server
 * carries the requests.
 */

import { log } from "../log.js";
import type { FetchHandler } from "../micro.js";
import { compilePath, type CompiledPath } from "../router.js";
import type { Fallback } from "./fallback.js";

/**
 * Options of the Studio agent, for {@link ServeOptions.studio}.
 * @public API
 */
export interface StudioOptions {
  /** Port of the agent's own server, which the Studio UI connects to. Defaults to `EXPRESSOTS_STUDIO_PORT`, then 3334. */
  port?: number;
  /** The name Studio shows for the application. */
  serviceName?: string;
}

/** What `serve()` needs from a started agent. */
export interface StudioSession {
  wrap<TEnv>(handler: FetchHandler<TEnv>): FetchHandler<TEnv>;
  /** Record what a fallback answers, its body as its own parser read it. */
  wrapFallback(fallback: Fallback): Fallback;
  listening(port: number): void;
  stop(): Promise<void>;
}

interface AgentLike {
  start(): Promise<void>;
  stop(): Promise<void>;
  wrapFetch<TEnv>(handler: FetchHandler<TEnv>): FetchHandler<TEnv>;
  createMiddleware?(): (req: object, res: object, next: () => void) => void;
  updateRuntimeInfo?(patch: { appPort?: number }): void;
}

type AgentClass = new (options: Record<string, unknown>) => AgentLike;

/** The agent's class, or `undefined` when the package is not installed. Its own module, so tests can replace it. */
export async function loadStudioAgent(
  load: (specifier: string) => Promise<unknown> = (specifier) => import(specifier),
): Promise<AgentClass | undefined> {
  // A variable keeps bundlers and the compiler from resolving the optional package.
  const specifier = "@expressots/studio-agent";
  try {
    const module = (await load(specifier)) as { StudioAgent?: AgentClass };
    return module.StudioAgent;
  } catch (error) {
    if (isMissing(error, specifier)) return undefined;
    // Installed, but it or something it needs does not load: say so.
    throw error;
  }
}

/** Whether the error says the package itself is not installed, not something it imports. */
function isMissing(error: unknown, specifier: string): boolean {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (code !== "ERR_MODULE_NOT_FOUND" && code !== "MODULE_NOT_FOUND") return false;
  return new RegExp(`['"]${specifier}['"]`).test(String(message));
}

/**
 * Start the agent for an application, when the setting and the
 * environment allow it and the package is installed.
 *
 * @param routes - The application's routes, when it can list them.
 * @param describe - The application as data, when it can describe itself.
 * @param environment - The application's, for what this logs.
 * @param setting - `false` never starts it; `true` or options start it in
 *   any environment; left out, it starts in development only.
 */
export async function startStudio(
  routes: (() => Array<{ method: string; path: string }>) | undefined,
  setting: boolean | StudioOptions | undefined,
  load: () => Promise<AgentClass | undefined> = loadStudioAgent,
  describe?: () => unknown,
  environment?: string,
): Promise<StudioSession | undefined> {
  if (setting === false || process.env.EXPRESSOTS_STUDIO === "false") return undefined;
  const nodeEnv = process.env.NODE_ENV;
  const development = nodeEnv === undefined || nodeEnv === "development";
  if (!development && setting === undefined) return undefined;

  let StudioAgent: AgentClass | undefined;
  try {
    StudioAgent = await load();
  } catch (error) {
    log(environment, "warn", "Studio agent could not be loaded", { error });
    return undefined;
  }
  if (!StudioAgent) return undefined;

  const options = typeof setting === "object" ? setting : {};
  const port = options.port ?? Number(process.env.EXPRESSOTS_STUDIO_PORT ?? 3334);
  const agent = new StudioAgent({
    port,
    dbPath: process.env.EXPRESSOTS_STUDIO_DB ?? ".studio/studio.db",
    serviceName: options.serviceName ?? "expressots-app",
    enableRecording: true,
    enableProfiling: true,
    appRoutes: routes,
    // An application that describes itself (ExpressoTS v5) gives Studio its
    // map as data, not by reading the source.
    ...(describe ? { appDescription: describe } : {}),
  });
  try {
    await agent.start();
  } catch (error) {
    log(environment, "warn", "Studio agent did not start", { error });
    await agent.stop().catch(() => undefined);
    return undefined;
  }
  const host = process.env.EXPRESSOTS_STUDIO_HOST?.trim() || "127.0.0.1";
  log(environment, "info", `Studio agent listening on ws://${host}:${port}`);
  return {
    wrap: (handler) => agent.wrapFetch(handler),
    wrapFallback: (fallback): Fallback => {
      const record = agent.createMiddleware?.();
      if (!record) return fallback;
      return (req, res) => {
        const [path, query] = (req.url ?? "/").split("?", 2);
        // What Express adds to a request, which the agent reads before Express
        // has it. On an object of its own: Express's `path` has to stay live.
        const seen = Object.create(req, {
          path: { value: path },
          query: { value: Object.fromEntries(new URLSearchParams(query)) },
        }) as object;
        let result: unknown;
        record(seen, res, () => (result = fallback(req, res)));
        return result as void; // a promise, where the listener is async
      };
    },
    listening: (appPort) => agent.updateRuntimeInfo?.({ appPort }),
    stop: () => agent.stop(),
  };
}

/**
 * A handler that records only the requests a route answers. The others go
 * to `plain`, their body unread, for `serve()`'s fallback: `wrap()` copies the
 * body before the handler runs, and the fallback would find none.
 */
export function onlyRoutes<TEnv>(
  routes: (() => Array<{ method: string; path: string }>) | undefined,
  recorded: FetchHandler<TEnv>,
  plain: FetchHandler<TEnv>,
): FetchHandler<TEnv> {
  const compiled = new Map<string, CompiledPath>();
  const matches = (path: string, pathname: string): boolean => {
    let entry = compiled.get(path);
    if (!entry) compiled.set(path, (entry = compilePath(path)));
    return entry.regex.test(pathname);
  };
  return (request, ...rest) => {
    const method = request.method === "HEAD" ? "GET" : request.method;
    const { pathname } = new URL(request.url);
    const routed = routes?.().some(
      (route) => route.method === method && matches(route.path, pathname),
    );
    return (routed ? recorded : plain)(request, ...rest);
  };
}
