import { type IBootstrap, provide } from "@expressots/core";

@provide(WarmCache)
export class WarmCache implements IBootstrap {
    private readonly entries = new Map<string, string>();

    async bootstrap(): Promise<void> {
        this.entries.set("a", "b");
    }
}
