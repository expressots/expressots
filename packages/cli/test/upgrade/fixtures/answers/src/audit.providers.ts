import { type IShutdown, provide, provideSingleton } from "@expressots/core";
import { audited } from "./audited";

/** What one request did. */
@provide(Trail)
export class Trail {
    private readonly entries: Array<string> = [];

    add(entry: string): Array<string> {
        this.entries.push(entry);
        return this.entries;
    }
}

@audited
@provideSingleton(Flusher)
export class Flusher implements IShutdown {
    ready(): boolean {
        return true;
    }

    shutdown(signal?: string): void {
        console.log(`flushed on ${signal}`);
    }
}
