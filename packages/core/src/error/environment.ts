/**
 * Whether the application runs in production, for what an error response
 * may tell: an unexpected error's message and stack, and the routes close
 * to a path that matched none.
 *
 * `NODE_ENV` decides when it is set. When it is not, a Cloudflare Worker is
 * production: a Worker has no `NODE_ENV` unless one is configured, so a
 * deployed Worker would otherwise send its errors' messages and stack traces
 * to every client. Anywhere else an unset `NODE_ENV` is development, as it
 * has always been.
 *
 * To see the details under `wrangler dev`, set `NODE_ENV=development` in
 * `.dev.vars`, which Wrangler reads locally and never deploys.
 *
 * @returns `true` in production.
 * @public API
 */
export function isProductionEnvironment(): boolean {
  const runtime = globalThis as {
    process?: { env?: Record<string, string | undefined> };
    navigator?: { userAgent?: string };
  };
  const named = runtime.process?.env?.NODE_ENV;
  if (named) return named === "production";
  return runtime.navigator?.userAgent === "Cloudflare-Workers";
}
