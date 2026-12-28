import type { Middleware } from "@expressots/micro";

/** Sends the time a request took to the caller, as browsers' tools show it. */
export const responseTime: Middleware = async (_request, _ctx, next) => {
    const started = performance.now();
    // An error further in is a response here too, so it is timed as well.
    const response = await next();
    const ms = (performance.now() - started).toFixed(2);
    response.headers.set("server-timing", `app;dur=${ms}`);
    return response;
};
