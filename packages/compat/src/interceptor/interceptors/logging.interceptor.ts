import { inject, injectable } from "../../di/inversify.js";
import { Logger } from "../../provider/logger/logger.provider.js";
import type {
  IInterceptor,
  ExecutionContext,
  CallHandler,
} from "../interceptor.interface.js";
import { Interceptor } from "../interceptor-decorators.js";

/**
 * Built-in logging interceptor: one debug line before the route, one after
 * `next.handle()`.
 *
 * @layer public
 * @audience application-developers
 * @concept logging-interceptor
 * @difficulty beginner
 *
 * @summary Quick Start
 * Use LoggingInterceptor to log the requests of a route. The second line has
 * the time of the handler only on a route without a guard; with one it is
 * written before the guard has decided. It does not log the handler's errors.
 *
 * @example
 * ```typescript
 * @Get("/users")
 * @UseInterceptors(LoggingInterceptor)
 * getUsers() {}
 * ```
 *
 * @public API
 */
@Interceptor({ priority: 5 })
@injectable()
export class LoggingInterceptor implements IInterceptor {
  readonly priority = 5;

  constructor(@inject(Logger) private logger: Logger) {}

  async intercept<T>(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Promise<T> {
    const request = context.getRequest();
    const method = request.method;
    const path = request.path;
    const timestamp = new Date().toISOString();

    this.logger.debug(
      `[${timestamp}] → ${method} ${path}`,
      "logging-interceptor",
    );

    const startTime = Date.now();

    try {
      const result = await next.handle();
      const duration = Date.now() - startTime;

      this.logger.debug(
        `[${timestamp}] ← ${method} ${path} (${duration}ms)`,
        "logging-interceptor",
      );

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;

      this.logger.error(
        `[${timestamp}] ✗ ${method} ${path} (${duration}ms) - ${error}`,
        "logging-interceptor",
      );

      throw error;
    }
  }
}
