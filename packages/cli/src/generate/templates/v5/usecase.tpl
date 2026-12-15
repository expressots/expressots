import { provideSingleton } from "@expressots/core/next";

// One per application: a use case keeps no per-request state.
@provideSingleton()
export class {{className}}UseCase {
    execute(): string {
        return "{{className}}";
    }
}
