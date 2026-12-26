import { WorkerEntrypoint } from "cloudflare:workers";

type Handler = (request: Request) => Response | Promise<Response>;

/**
 * What the two entrypoints below run: test/sign-in.spec.ts sets it, in the
 * same isolate. They are entrypoints so that each call is a request of its
 * own to workerd, with its own I/O, which ends when its caller leaves.
 */
export const served: { app: Handler; provider: Handler } = {
  app: () => new Response(null, { status: 404 }),
  provider: () => new Response(null, { status: 404 }),
};

export class SignInApp extends WorkerEntrypoint {
  fetch(request: Request): Response | Promise<Response> {
    return served.app(request);
  }
}

export class SignInProvider extends WorkerEntrypoint {
  fetch(request: Request): Response | Promise<Response> {
    return served.provider(request);
  }
}
