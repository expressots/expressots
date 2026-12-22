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

@provide(Polite)
export class Polite implements IInterceptor {
    async intercept<T>(_context: ExecutionContext, next: CallHandler<T>): Promise<T> {
        try {
            const result = await next.handle();
            return result;
        } catch {
            throw new AppError("Sorry", StatusCode.ServiceUnavailable);
        }
    }
}

@controller("/fail")
@UseInterceptors(Polite)
export class FailController {
    @Get("/")
    fail(): { ok: boolean } {
        throw new AppError("Broken", StatusCode.Conflict);
    }

    @Get("/not")
    fine() {
        return { ok: true };
    }
}
