import {
    IInterceptor,
    ExecutionContext,
    CallHandler,
    Interceptor,
    provide,
} from "@expressots/core";

/**
 * {{className}} Interceptor
 *
 * Priority: {{priority}} (lower = earlier execution)
 *
 * Runs before the route's guards and handler. The route sends its own answer,
 * and exception filters handle its errors.
 *
 * Usage:
 * @UseInterceptors({{className}}Interceptor)
 * @controller("/route")
 * export class MyController { }
 */
@Interceptor({ priority: {{priority}} })
@provide({{className}}Interceptor)
export class {{className}}Interceptor implements IInterceptor {
    async intercept(context: ExecutionContext, next: CallHandler) {
        const { method, path } = context.getRequest();
        const response = context.getResponse();
        const startTime = Date.now();

        // Runs when the answer is sent
        response.once("finish", () => {
            const duration = Date.now() - startTime;
            console.log(`[{{className}}] ${method} ${path} ${response.statusCode} - ${duration}ms`);
        });

        return next.handle();
    }
}

