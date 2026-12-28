import type { Interceptor } from "@expressots/core";

/** Logs how long the handler alone took, without middleware and schemas. */
export const timing: Interceptor = {
    name: "timing",
    async intercept({ route }, next) {
        const started = performance.now();
        try {
            return await next();
        } finally {
            const ms = (performance.now() - started).toFixed(2);
            console.info(`${route.controller}.${route.handler} ${ms} ms`);
        }
    },
};
