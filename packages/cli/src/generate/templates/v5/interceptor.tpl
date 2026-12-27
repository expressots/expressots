import {
    provideSingleton,
    type Interceptor,
    type InterceptorContext,
} from "{{{core}}}";

/** Runs around each handler it is listed for, in createApp() or a route's options. */
@provideSingleton()
export class {{className}}Interceptor implements Interceptor {
    async intercept(
        context: InterceptorContext,
        next: () => Promise<unknown>,
    ): Promise<unknown> {
        return next();
    }
}
