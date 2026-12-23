import { type CallHandler, type ExecutionContext, type IInterceptor, Interceptor, provide } from "@expressots/core";

@provide(TimingInterceptor)
@Interceptor({ priority: 10 })
export class TimingInterceptor implements IInterceptor {
    async intercept(_context: ExecutionContext, next: CallHandler): Promise<unknown> {
        return next.handle();
    }
}
