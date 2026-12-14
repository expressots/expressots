import {
    inject,
    provideSingleton,
    type Interceptor,
    type InterceptorContext,
} from "@expressots/core/next";
import { MetricsProvider } from "../providers/metrics.provider";

/** Records how long each handler takes, by route. */
@provideSingleton()
export class TimingInterceptor implements Interceptor {
    private readonly metrics = inject(MetricsProvider);

    async intercept(
        context: InterceptorContext,
        next: () => Promise<unknown>,
    ): Promise<unknown> {
        const started = performance.now();
        try {
            return await next();
        } finally {
            this.metrics.record(
                `${context.route.method} ${context.route.path}`,
                performance.now() - started,
            );
        }
    }
}
