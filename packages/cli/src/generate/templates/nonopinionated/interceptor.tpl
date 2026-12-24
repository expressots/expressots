import {
    IInterceptor,
    ExecutionContext,
    CallHandler,
    Interceptor,
    provide,
} from "@expressots/core";

@Interceptor({ priority: {{priority}} })
@provide({{className}}Interceptor)
export class {{className}}Interceptor implements IInterceptor {
    async intercept(context: ExecutionContext, next: CallHandler) {
        const { method, path } = context.getRequest();
        const startTime = Date.now();

        // Runs when the answer is sent
        context.getResponse().once("finish", () => {
            console.log(`[{{className}}] ${method} ${path} - ${Date.now() - startTime}ms`);
        });

        return next.handle();
    }
}

