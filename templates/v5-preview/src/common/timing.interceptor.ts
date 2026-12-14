import {
    Injectable,
    inject,
    type InterceptContext,
    type Interceptor,
} from "@expressots/core/next";
import { Metrics } from "./metrics.service";

/** Records how long each handler takes, by route. */
@Injectable()
export class Timing implements Interceptor {
    private readonly metrics = inject(Metrics);

    async intercept(
        context: InterceptContext,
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
