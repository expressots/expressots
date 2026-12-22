import { type IEventHandler, OnEvent, provide } from "@expressots/core";

export class Placed {
    constructor(readonly ran: Array<string>) {}
}

@provide(SecondHandler)
@OnEvent(Placed)
export class SecondHandler implements IEventHandler<Placed> {
    async handle(event: Placed): Promise<void> {
        event.ran.push("second");
    }
}

/** First by its priority. No module lists it: v4 finds it by its import. */
@provide(FirstHandler)
@OnEvent(Placed, { priority: 10 })
export class FirstHandler implements IEventHandler<Placed> {
    async handle(event: Placed): Promise<void> {
        event.ran.push("first");
    }
}
