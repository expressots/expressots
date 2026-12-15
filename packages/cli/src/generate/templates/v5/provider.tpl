import { provideSingleton } from "@expressots/core/next";

// One per application. Use @provide() only if it keeps per-request state.
@provideSingleton()
export class {{className}}Provider {}
