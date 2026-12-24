import { type GuardContext, type IGuard, provide } from "@expressots/core";

/**
 * Attach it with @UseGuards({{className}}Guard), in an application that calls
 * setupAuthorizationForExpress() in configureServices().
 */
@provide({{className}}Guard)
export class {{className}}Guard implements IGuard {
    async canActivate(context: GuardContext): Promise<boolean> {
        // TODO: it refuses all. Return true for who may pass, as in
        // context.principal.isInRole("admin").
        return false;
    }
}
