import { provideSingleton } from "{{{core}}}";

// One per application. Use @provide() only if it keeps per-request state.
@provideSingleton()
export class {{className}}Provider {}
