import { controller, Get } from "@expressots/adapter-express";
import {
    AppError,
    type CallHandler,
    type ExecutionContext,
    type IInterceptor,
    provide,
    StatusCode,
    UseInterceptors,
} from "@expressots/core";

let failures = 0;

@provide(Counted)
export class Counted implements IInterceptor {
    async intercept<T>(_context: ExecutionContext, next: CallHandler<T>): Promise<T> {
        try {
            const result = await next.handle();
            return result;
        } catch (error) {
            // v4 never came here for an error of the handler, and v5 does.
            failures++;
            throw error;
        }
    }
}

@controller("/fail")
@UseInterceptors(Counted)
export class FailController {
    @Get("/")
    fail(): { ok: boolean } {
        throw new AppError("Broken", StatusCode.Conflict);
    }

    @Get("/count")
    count() {
        return { failures };
    }

    @Get("/not")
    fine() {
        return { ok: true };
    }
}
