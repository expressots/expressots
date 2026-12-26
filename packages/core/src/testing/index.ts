/**
 * `@expressots/core/testing`: a v5 application in a test, without a port.
 *
 * @example
 * ```typescript
 * const test = await createTestApp(app);
 * await test.request.get("/users/1").expectStatus(200).execute();
 * await test.cleanup();
 * ```
 *
 * @packageDocumentation
 */

export { createTestApp } from "./create-test-app.js";
export { setupExpressoTSMatchers } from "./removed.js";
export type {
  CreateTestAppOptions,
  FluentRequest,
  FluentRequestBuilder,
  FluentResponse,
  HttpMethod,
  MockProviderConfig,
  TestAppResult,
  TimeAssertion,
} from "./testing.interfaces.js";

/**
 * For `@expressots/compat/testing`, which takes v5 applications too and
 * sends its own requests to them.
 * @internal
 */
export { isV5App, startTestApp } from "./create-test-app.js";
/** @internal */
export { createFluentRequest, request } from "./fluent-request.js";
/** @internal */
export { closeInProcess, openInProcess, send } from "./in-process.js";
