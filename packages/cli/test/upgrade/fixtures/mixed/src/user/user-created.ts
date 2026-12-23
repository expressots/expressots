import { type IEventHandler, OnEvent, provide } from "@expressots/core";

export class UserCreated {
    readonly heard: Array<string> = [];
    constructor(readonly name: string) {}
}

@provide(Greeter)
@OnEvent(UserCreated)
export class Greeter implements IEventHandler<UserCreated> {
    async handle(event: UserCreated): Promise<void> {
        event.heard.push("greeter");
    }
}
