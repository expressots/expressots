import {
    type CallHandler,
    type ExecutionContext,
    type IInterceptor,
    Interceptor,
    provide,
} from "@expressots/core";

@Interceptor({ priority: 10 })
@provide(TimingInterceptor)
export class TimingInterceptor implements IInterceptor {
    /** Outside the others. */
    readonly priority = 10;

    static last = 0;

    async intercept<T>(_context: ExecutionContext, next: CallHandler<T>): Promise<T> {
        const start = Date.now();
        const result = await next.handle();
        TimingInterceptor.last = Date.now() - start;
        return result;
    }
}
