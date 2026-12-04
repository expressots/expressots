/**
 * Whether the application runs in production, for what an error response
 * may tell: an unexpected error's message and stack, and the routes close
 * to a path that matched none.
 *
 * `NODE_ENV` decides when it is set. When it is not, a Cloudflare Worker and
 * an AWS Lambda function are production: neither runtime sets `NODE_ENV`, so
 * a deployed function would otherwise send its errors' messages and stack
 * traces to every client. Anywhere else an unset `NODE_ENV` is development,
 * as it has always been.
 *
 * To see the details in a local run, set `NODE_ENV=development`: in
 * `.dev.vars` under `wrangler dev`, or in the function's local environment
 * under `sam local` and similar tools, which set `AWS_LAMBDA_FUNCTION_NAME`
 * as Lambda does.
 *
 * @returns `true` in production.
 * @public API
 */
export function isProductionEnvironment(): boolean {
  const runtime = globalThis as {
    process?: { env?: Record<string, string | undefined> };
    navigator?: { userAgent?: string };
  };
  const env = runtime.process?.env;
  const named = env?.NODE_ENV;
  if (named) return named === "production";
  if (env?.AWS_LAMBDA_FUNCTION_NAME) return true;
  return runtime.navigator?.userAgent === "Cloudflare-Workers";
}
