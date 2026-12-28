/**
 * The types of `@expressots/core/testing`.
 */

import type { Token } from "../next/tokens.js";

/**
 * A mock for `createTestApp()`: give one of `useValue`, `useFactory` and
 * `useClass`. With none it throws (EXP4007).
 */
export interface MockProviderConfig<T = unknown> {
  /** The class or `token()` to replace. */
  provide: Token<T>;
  /** The mock, whole or in part. */
  useValue?: Partial<T>;
  /** Makes the mock. Called once, without arguments. */
  useFactory?: () => T | Partial<T>;
  /** A class to make the mock of, once. It can `inject()`. */
  useClass?: new () => T;
}

/** Options of `createTestApp()`. */
export interface CreateTestAppOptions {
  /**
   * Replace providers with mocks, before the application starts: the real one
   * is not made, and its `bootstrap()` does not run.
   */
  mockProviders?: ReadonlyArray<MockProviderConfig>;
  /**
   * Variables set on `process.env` before the application is made; `cleanup()`
   * puts back what they replaced, in whatever order test applications close. `NODE_ENV` is `"test"` whatever is given here.
   */
  env?: Record<string, string>;
}

/** What `createTestApp()` returns. */
export interface TestAppResult {
  /** The application that runs: a reader for its providers. */
  app: {
    /** The instance the application uses, by class or `token()`. */
    get<T>(id: Token<T>): T;
    /** Whether the application has a provider for it. */
    isBound(id: Token): boolean;
    /** Same as `cleanup()`. */
    close(): Promise<void>;
  };
  /** Sends requests and checks the answers: `test.request.get("/users").expectStatus(200).execute()`. */
  request: FluentRequestBuilder;
  /** What `request` calls. No server listens there: the application answers in process. */
  baseUrl: string;
  /**
   * Wait for deferred work, run the providers' `shutdown()` and put
   * `process.env` back. Then throws (EXP1015) if a request of `request` has
   * expectations and was never sent.
   */
  cleanup(): Promise<void>;
}

/**
 * HTTP methods supported by the fluent request builder.
 */
export type HttpMethod =
  "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

/**
 * Fluent request builder for testing HTTP endpoints.
 *
 * @example
 * ```typescript
 * await request(testApp)
 *   .get("/users/123")
 *   .expectStatus(200)
 *   .expectBody<User>({ id: 123, name: "John" })
 *   .expectTime({ lessThan: 100 })
 *   .execute();
 * ```
 */
export interface FluentRequestBuilder {
  /**
   * Create a GET request.
   */
  get(path: string): FluentRequest;

  /**
   * Create a POST request.
   */
  post(path: string): FluentRequest;

  /**
   * Create a PUT request.
   */
  put(path: string): FluentRequest;

  /**
   * Create a PATCH request.
   */
  patch(path: string): FluentRequest;

  /**
   * Create a DELETE request.
   */
  delete(path: string): FluentRequest;

  /**
   * Create a HEAD request.
   */
  head(path: string): FluentRequest;

  /**
   * Create an OPTIONS request.
   */
  options(path: string): FluentRequest;

  /**
   * Create a request with any method.
   */
  request(method: HttpMethod, path: string): FluentRequest;
}

/** A name other clients have. The compiler shows what to use. */
type NotHere<Use extends string> = (
  this: Use,
  ...args: Array<unknown>
) => never;

/**
 * Fluent request chain for building and executing HTTP requests.
 */
export interface FluentRequest {
  /**
   * Set request headers.
   */
  set(headers: Record<string, string>): FluentRequest;
  set(key: string, value: string): FluentRequest;

  /**
   * Set request body (for POST, PUT, PATCH).
   */
  send(body: unknown): FluentRequest;

  /**
   * Set query parameters.
   */
  query(params: Record<string, string | number | boolean>): FluentRequest;

  /**
   * Set authorization header.
   */
  auth(token: string, type?: "Bearer" | "Basic"): FluentRequest;

  /**
   * Throws (EXP4006): the file would not be sent.
   * @deprecated To test an upload, call `fetch()` with a `FormData` body on
   * the `baseUrl` of a v4 application, or on `app.handler()` of a v5 one.
   */
  attach(field: string, filePath: string): FluentRequest;

  /** @deprecated Throws (EXP4006): use `set(name, value)`. */
  header: NotHere<"Use set(name, value)">;

  /** @deprecated Throws (EXP4006): use `send(value)`. */
  body: NotHere<"Use send(value)">;

  /** @deprecated Throws (EXP4006): use `send(value)`. */
  withBody: NotHere<"Use send(value)">;

  /**
   * Set content type.
   */
  type(contentType: string): FluentRequest;

  /**
   * Set accept header.
   */
  accept(contentType: string): FluentRequest;

  /**
   * Fail if the response has not begun after `ms` milliseconds. Reading its
   * body is not limited.
   * @default 30000
   */
  timeout(ms: number): FluentRequest;

  // ---- Assertions ----

  /**
   * Assert response status code.
   */
  expectStatus(status: number): FluentRequest;

  /**
   * Assert response body. An object matches when the body has at least its
   * properties, at every depth; an array needs the same length; any other value
   * must be equal. A function must return `true`: one that only calls
   * `expect()` belongs in `.expect()`.
   */
  expectBody<T>(
    expected: T | Partial<T> | ((body: T) => boolean),
  ): FluentRequest;

  /**
   * Assert one value of the body, by a path such as `users[0].name`. This is
   * not JSONPath.
   */
  expectBodyPath(path: string, expected: unknown): FluentRequest;

  /**
   * Assert response headers. A string must be the whole value: Express sends
   * `application/json; charset=utf-8`, so use a RegExp or `expectContentType()`.
   */
  expectHeaders(headers: Record<string, string | RegExp>): FluentRequest;

  /**
   * Assert a single header.
   */
  expectHeader(key: string, value: string | RegExp): FluentRequest;

  /**
   * Assert response time.
   * Unique ExpressoTS feature: Performance assertions built-in.
   */
  expectTime(options: TimeAssertion): FluentRequest;

  /**
   * Assert content type: a string must be contained in it.
   */
  expectContentType(type: string | RegExp): FluentRequest;

  /**
   * Custom assertion on the response. It fails by throwing: what it returns is
   * ignored, a promise too.
   */
  expect<T>(assertion: (response: FluentResponse<T>) => void): FluentRequest;

  /**
   * Send the request and return the response: without this call nothing is
   * sent and no expectation is checked. Body type defaults to
   * `any` for ergonomic test code — see {@link FluentResponse} for the
   * rationale and how to opt into strict typing via `<T>`.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  execute<T = any>(): Promise<FluentResponse<T>>;

  /**
   * Alias for execute().
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  end<T = any>(): Promise<FluentResponse<T>>;
}

/**
 * Time assertion options for performance testing.
 */
export interface TimeAssertion {
  /**
   * Response time must be less than this value (ms).
   */
  lessThan?: number;

  /**
   * Response time must be greater than this value (ms).
   */
  greaterThan?: number;

  /**
   * Response time must be between these values (ms).
   */
  between?: [number, number];
}

/**
 * Fluent response object.
 *
 * The body type defaults to `any` rather than `unknown` — this is a
 * deliberate ergonomics call for a *test-time* HTTP client API.
 *
 * Tests written against ExpressoTS controllers usually look like:
 *
 *   const r = await testApp.request.get("/users/1").execute();
 *   expect(r.body.id).toBe(1);
 *
 * With `body: unknown` (the type-safe default), every property access
 * trips TS18046 and forces every test to either pass an inline generic
 * (`.execute<{ id: number }>()`) or cast (`(r.body as { id: number })`).
 * That's the right default for *production* code where you don't
 * actually know the response shape — but in a test, the fixture _is_
 * the type contract: the test file already encodes the expected shape
 * in its assertions, so the type check is redundant noise.
 *
 * Users who want strict typing can still parameterise: the generic
 * is preserved on `request.execute<T>()` and on `FluentResponse<T>`
 * itself, so opting into a typed body remains a single keystroke
 * (`.execute<UserDto>()`). This mirrors how `supertest` and `axios`
 * default — both publish `body: any` for the same reason.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface FluentResponse<T = any> {
  /**
   * Response status code.
   */
  status: number;

  /**
   * Response status text.
   */
  statusText: string;

  /**
   * Response headers.
   */
  headers: Record<string, string>;

  /**
   * Parsed response body. Defaults to `any` — see the interface
   * docstring for the rationale and how to opt into strict typing.
   */
  body: T;

  /**
   * Raw response text.
   */
  text: string;

  /**
   * Milliseconds until the response began, without reading its body.
   */
  time: number;

  /**
   * Content type header.
   */
  contentType: string;

  /**
   * Check if response is OK (2xx status).
   */
  ok: boolean;

  /**
   * Check if response is redirect (3xx status).
   */
  redirect: boolean;

  /**
   * Check if response is client error (4xx status).
   */
  clientError: boolean;

  /**
   * Check if response is server error (5xx status).
   */
  serverError: boolean;
}
