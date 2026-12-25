/**
 * Testing Module - Core Interfaces and Types
 *
 * @module testing
 *
 * Provides comprehensive testing utilities for ExpressoTS applications.
 * These interfaces define the contract for all testing utilities.
 */

import { Container } from "../di/inversify.js";
import { Request, Response } from "express";
import type { TypedToken } from "../next/tokens.js";

// ============================================================================
// Test App Interfaces
// ============================================================================

/**
 * Options for creating a test application.
 *
 * @example
 * ```typescript
 * const { app, container, request } = await createTestApp(App, {
 *   mockProviders: [{ provide: UserService, useValue: mockUserService }],
 *   env: { DATABASE_URL: "memory://test" }
 * });
 * ```
 */
export interface CreateTestAppOptions {
  /**
   * Replace providers with mocks, before the application starts: the real one
   * is not made, and its `bootstrap()` does not run.
   */
  mockProviders?: Array<MockProviderConfig>;

  /**
   * Variables set on `process.env` before the application is made; `cleanup()`
   * puts back what they replaced. `NODE_ENV` is `"test"` whatever is given
   * here, and stays so after a v4 application's `cleanup()` unless named here.
   */
  env?: Record<string, string>;

  /**
   * Has no effect: the application loads all its modules. Setting it logs a
   * warning (EXP4015).
   * @deprecated To keep a dependency out of a test, such as a database,
   * replace its provider with `mockProviders`.
   */
  skipModules?: Array<string>;

  /**
   * Has no effect, neither `true` nor `false`. Setting it logs a warning
   * (EXP4015).
   * @deprecated Requests are logged by the application's own middleware: in
   * v4 `this.Middleware.logger({ disableInTest: false })`, which is silent in
   * tests without that option, and in v5 `requestLog()`.
   */
  enableLogging?: boolean;

  /**
   * Clean up after the tests, through the test framework's `afterAll`. Without
   * a global `afterAll` it does nothing: call `cleanup()` yourself. Jest
   * takes one only while tests are being defined: inside `beforeAll`, pass
   * `false` and call `cleanup()` in your own `afterAll`. A v5 application is
   * made that way unless you pass `true`.
   * @default true for a v4 application, false for a v5 one
   */
  autoCleanup?: boolean;

  /**
   * Have `cleanup()` run the providers' `shutdown()` and the application's
   * `serverShutdown()` too, and remove its signal handlers. So does a start
   * that fails. The application needs a `stop()`, which `AppExpress` has since
   * 4.6.0 (EXP4015). A v5 application's `cleanup()` always does.
   * @default false, and true from 5.0
   */
  shutdown?: boolean;

  /**
   * Port for the test server. A v5 application has none: it is called in process.
   * @default 0 (auto-assign)
   */
  port?: number;
}

/**
 * Result of creating a test application.
 */
export interface TestAppResult {
  /**
   * The test application instance.
   */
  app: ITestApp;

  /**
   * The DI container with access to all services. For a v5 application, `get()`
   * and `isBound()` only: `bind()`, `rebind()` and `unbind()` throw (EXP4007).
   */
  container: Container;

  /**
   * Fluent HTTP request builder.
   */
  request: FluentRequestBuilder;

  /**
   * The actual port the server is listening on. 0 for a v5 application.
   */
  port: number;

  /**
   * Base URL for the test server. For a v5 application, one that `request()`,
   * `snapshotRequest()` and `loadTest()` call in process.
   */
  baseUrl: string;

  /**
   * Cleanup function to close the server, and with the `shutdown` option all
   * that the application opened.
   */
  cleanup: () => Promise<void>;
}

/**
 * Test application interface.
 */
export interface ITestApp {
  /**
   * The HTTP server the application listens with. Throws for a v5 application,
   * which has none (EXP4007).
   */
  getHttpServer(): unknown;

  /**
   * Close the test server, as `cleanup()` does. For a v4 application it leaves
   * the variables of `env` set.
   */
  close(): Promise<void>;

  /**
   * Get a service from the container.
   */
  get<T>(serviceIdentifier: ServiceIdentifier<T> | TypedToken<T>): T;

  /**
   * Check if a service is bound in the container.
   */
  isBound<T>(serviceIdentifier: ServiceIdentifier<T> | TypedToken<T>): boolean;

  /**
   * Replace a provider with a mock. A singleton that was already made keeps the
   * provider it was given, so prefer `mockProviders`. Throws for a v5
   * application (EXP4007).
   */
  overrideProvider<T>(
    serviceIdentifier: ServiceIdentifier<T>,
    mock: Partial<T>,
  ): void;
}

// ============================================================================
// Mock Provider Interfaces
// ============================================================================

/**
 * Service identifier type (class or symbol).
 */
export type ServiceIdentifier<T = unknown> =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (new (...args: Array<any>) => T) | symbol | string;

/**
 * Configuration for mocking a provider: give one of `useValue`, `useFactory`
 * and `useClass`. With none, a v4 application keeps the real provider and
 * says nothing; a v5 one throws (EXP4007).
 */
export interface MockProviderConfig<T = unknown> {
  /**
   * The service identifier to mock. In a v5 application, a class or a `token()`.
   */
  provide: ServiceIdentifier<T> | TypedToken<T>;

  /**
   * The mock implementation.
   * Can be a partial implementation or a complete mock.
   */
  useValue?: Partial<T>;

  /**
   * Factory function to create the mock. Called once, without arguments.
   */
  useFactory?: () => T | Partial<T>;

  /**
   * Class to use as the mock implementation. Made once; for a v4 application
   * with `new` and no arguments, so nothing is injected into its constructor.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  useClass?: new (...args: Array<any>) => T;
}

/**
 * Options for the mockProvider function.
 */
export interface MockProviderOptions<T> {
  /**
   * Mock implementations for dependencies, by the name of the class:
   * `{ UserRepository: { findById: jest.fn() } }`.
   */
  mocks?: MockDependencies<T>;

  /**
   * Additional container bindings.
   */
  additionalBindings?: Array<MockProviderConfig>;

  /**
   * Auto-mock all dependencies not explicitly provided.
   * @default true
   */
  autoMock?: boolean;

  /**
   * Has no effect: `jest.fn()` or `vi.fn()` is used where there is one, and a
   * mock function of this package elsewhere.
   */
  mockFramework?: "jest" | "vitest";
}

/**
 * Result of mockProvider function.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface MockProviderResult<T, D extends Array<any> = Array<any>> {
  /**
   * The mocked service instance.
   */
  service: T;

  /**
   * The mocked dependencies, by the name of the class:
   * `mocks.UserRepository.findById`.
   */
  mocks: MockedDependencies<D>;

  /**
   * The DI container used for the mock.
   */
  container: Container;

  /**
   * Reset all mocks.
   */
  resetAllMocks: () => void;

  /**
   * Clear all mock call history.
   */
  clearAllMocks: () => void;

  /**
   * Log a warning for each mocked method that was never called. It never
   * throws, so it fails no test: use `expect(mock).toHaveBeenCalled()`.
   */
  verifyAllMocks: () => void;
}

/**
 * The mocks a service made with `mockProvider()` got, from the parameters `D`
 * of its constructor. A type cannot know the name of a class, so under every
 * name there are the methods of all the dependencies: a method none of them
 * has does not compile. Each is `any`: it is a mock function of Jest, of Vitest
 * or the one you gave.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type MockedDependencies<D extends Array<any>> = Record<
  string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  unknown extends D[number] ? any : { [K in KeyOfEach<D[number]>]?: any }
>;

/** The keys of every member of a union, where `keyof` gives the common ones. */
type KeyOfEach<T> = T extends object ? keyof T : never;

/**
 * A mock made from a class: it passes for an instance, private members
 * included, and each method is a mock function too. The `Record` is there so
 * that it can be assigned to one, which an instance of a class cannot.
 */
export type MockedObject<T> = T & MockOf<T> & Record<string, unknown>;

/**
 * The mocks `mockProvider()` takes, by the name of the class of a dependency.
 */
export type MockDependencies<T> = {
  [K in keyof ExtractDependencies<T>]?: MockOf<ExtractDependencies<T>[K]>;
};

/**
 * Helper type to extract constructor dependencies.
 */
export type ExtractDependencies<T> = T extends new (...args: infer P) => unknown
  ? P extends Array<unknown>
    ? { [K in keyof P]: P[K] }
    : never
  : Record<string, unknown>;

/**
 * Mock type - makes all methods mockable.
 */
export type MockOf<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? MockFunction<A, R>
    : T[K];
};

/**
 * Mock function interface (compatible with Jest and Vitest).
 */
export interface MockFunction<
  A extends Array<unknown> = Array<unknown>,
  R = unknown,
> {
  (...args: A): R;
  mockReturnValue: (value: R) => MockFunction<A, R>;
  mockResolvedValue: (value: Awaited<R>) => MockFunction<A, R>;
  mockRejectedValue: (error: unknown) => MockFunction<A, R>;
  mockImplementation: (fn: (...args: A) => R) => MockFunction<A, R>;
  mockClear: () => void;
  mockReset: () => void;
  mock: {
    calls: Array<A>;
    results: Array<{ type: "return" | "throw"; value: unknown }>;
  };
}

// ============================================================================
// Fluent Request Interfaces
// ============================================================================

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
 *   .expectTime({ lessThan: 100 });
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
   * Has no effect: the file is not read and not sent. To test an upload, call
   * `fetch()` with a `FormData` body on the `baseUrl` of a v4 application.
   */
  attach(field: string, filePath: string): FluentRequest;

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
   * Execute the request and return the response. Body type defaults to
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

// ============================================================================
// Snapshot Testing Interfaces
// ============================================================================

/**
 * Options for snapshot testing.
 */
export interface SnapshotOptions {
  /**
   * Fields to ignore in snapshot comparison.
   * Useful for dynamic fields like timestamps, IDs.
   */
  ignore?: Array<string>;

  /**
   * Custom snapshot name.
   * Defaults to the test's name, the method and the path.
   */
  name?: string;

  /**
   * Snapshot directory, from the working directory of the process.
   * @default "__snapshots__"
   */
  directory?: string;

  /**
   * Update existing snapshots.
   * @default false
   */
  update?: boolean;

  /**
   * Custom serializer for the snapshot.
   */
  serializer?: (body: unknown) => string;
}

/**
 * Snapshot request builder.
 *
 * @example
 * ```typescript
 * await snapshotRequest(testApp)
 *   .get("/users")
 *   .expectSnapshot({ ignore: ["createdAt", "updatedAt"] });
 * ```
 */
export interface SnapshotRequestBuilder {
  get(path: string): SnapshotRequest;
  post(path: string): SnapshotRequest;
  put(path: string): SnapshotRequest;
  patch(path: string): SnapshotRequest;
  delete(path: string): SnapshotRequest;
  head(path: string): SnapshotRequest;
  options(path: string): SnapshotRequest;
}

/**
 * Snapshot request chain.
 */
export interface SnapshotRequest {
  // Request configuration methods
  set(headers: Record<string, string>): SnapshotRequest;
  set(key: string, value: string): SnapshotRequest;
  send(body: unknown): SnapshotRequest;
  query(params: Record<string, string | number | boolean>): SnapshotRequest;
  auth(token: string, type?: "Bearer" | "Basic"): SnapshotRequest;
  attach(field: string, filePath: string): SnapshotRequest;
  type(contentType: string): SnapshotRequest;
  accept(contentType: string): SnapshotRequest;
  timeout(ms: number): SnapshotRequest;

  // Assertion methods
  expectStatus(status: number): SnapshotRequest;
  expectHeaders(headers: Record<string, string | RegExp>): SnapshotRequest;
  expectHeader(key: string, value: string | RegExp): SnapshotRequest;
  expectTime(options: TimeAssertion): SnapshotRequest;
  expectContentType(type: string | RegExp): SnapshotRequest;
  expectBodyPath(path: string, expected: unknown): SnapshotRequest;
  expect<T>(assertion: (response: FluentResponse<T>) => void): SnapshotRequest;

  // Execute. Body type defaults to `any` for ergonomic test code — see
  // {@link FluentResponse} for the rationale and how to opt into strict
  // typing via `<T>`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  execute<T = any>(): Promise<FluentResponse<T>>;

  // Snapshot-specific methods
  /**
   * Assert that the response body matches the snapshot. Without one, it is
   * written and the assertion passes, in CI too.
   */
  expectSnapshot(options?: SnapshotOptions): Promise<void>;

  /**
   * Create or update snapshot.
   */
  updateSnapshot(options?: Omit<SnapshotOptions, "update">): Promise<void>;

  /**
   * Read the stored snapshot, or `null` without one. Sends no request.
   */
  getSnapshot(options?: SnapshotOptions): Promise<unknown>;
}

// ============================================================================
// Load Testing Interfaces
// ============================================================================

/**
 * Options for load testing.
 *
 * @example
 * ```typescript
 * const results = await loadTest(testApp, {
 *   endpoint: "/users",
 *   method: "GET",
 *   concurrent: 1000,
 *   duration: "10s",
 *   rampUp: "2s"
 * });
 * ```
 */
export interface LoadTestOptions {
  /**
   * Endpoint to test.
   */
  endpoint: string;

  /**
   * HTTP method.
   * @default "GET"
   */
  method?: HttpMethod;

  /**
   * Number of concurrent requests.
   */
  concurrent: number;

  /**
   * Test duration (e.g., "10s", "1m", "30s").
   */
  duration: string;

  /**
   * Ramp-up time to reach full concurrency.
   * @default "0s" (instant)
   */
  rampUp?: string;

  /**
   * Request body (for POST, PUT, PATCH).
   */
  body?: unknown;

  /**
   * Request headers.
   */
  headers?: Record<string, string>;

  /**
   * Timeout per request in milliseconds.
   * @default 30000
   */
  timeout?: number;

  /**
   * Checked once, after the load test. A failed one does not throw: read
   * `assertionsPassed`.
   */
  assertions?: LoadTestAssertions;

  /**
   * Callback for progress updates, at most once a second.
   */
  onProgress?: (progress: LoadTestProgress) => void;

  /**
   * Number of warmup requests before starting the test.
   * @default 10
   */
  warmupRequests?: number;
}

/**
 * Assertions on the results of a load test.
 */
export interface LoadTestAssertions {
  /**
   * Maximum error rate (0-1, e.g., 0.01 = 1%).
   */
  maxErrorRate?: number;

  /**
   * Minimum throughput (requests/second).
   */
  minThroughput?: number;

  /**
   * Maximum p95 response time (ms).
   */
  maxP95?: number;

  /**
   * Maximum p99 response time (ms).
   */
  maxP99?: number;

  /**
   * Maximum average response time (ms).
   */
  maxAverage?: number;
}

/**
 * Progress update during load test.
 */
export interface LoadTestProgress {
  /**
   * Completed requests.
   */
  completed: number;

  /**
   * Failed requests.
   */
  failed: number;

  /**
   * Current requests per second.
   */
  rps: number;

  /**
   * Elapsed time in seconds.
   */
  elapsed: number;

  /**
   * Current p95 response time.
   */
  p95: number;
}

/**
 * Load test results.
 */
export interface LoadTestResults {
  /**
   * Total requests made.
   */
  totalRequests: number;

  /**
   * Successful requests (2xx status).
   */
  successfulRequests: number;

  /**
   * Failed requests (errors or non-2xx status).
   */
  failedRequests: number;

  /**
   * Error count.
   */
  errors: number;

  /**
   * Error rate (0-1).
   */
  errorRate: number;

  /**
   * Average response time (ms).
   */
  averageResponseTime: number;

  /**
   * Minimum response time (ms).
   */
  minResponseTime: number;

  /**
   * Maximum response time (ms).
   */
  maxResponseTime: number;

  /**
   * Median response time (ms).
   */
  medianResponseTime: number;

  /**
   * 95th percentile response time (ms).
   */
  p95ResponseTime: number;

  /**
   * 99th percentile response time (ms).
   */
  p99ResponseTime: number;

  /**
   * Throughput (requests per second).
   */
  throughput: number;

  /**
   * Test duration (ms).
   */
  duration: number;

  /**
   * Response time distribution.
   */
  distribution: ResponseTimeDistribution;

  /**
   * Status code distribution.
   */
  statusCodes: Record<number, number>;

  /**
   * Whether all assertions passed.
   */
  assertionsPassed: boolean;

  /**
   * Failed assertions with details.
   */
  failedAssertions: Array<{
    assertion: string;
    expected: unknown;
    actual: unknown;
  }>;
}

/**
 * Response time distribution buckets.
 */
export interface ResponseTimeDistribution {
  /**
   * Requests < 10ms
   */
  under10ms: number;

  /**
   * Requests 10-50ms
   */
  under50ms: number;

  /**
   * Requests 50-100ms
   */
  under100ms: number;

  /**
   * Requests 100-500ms
   */
  under500ms: number;

  /**
   * Requests 500ms-1s
   */
  under1s: number;

  /**
   * Requests > 1s
   */
  over1s: number;
}

// ============================================================================
// Database Testing Interfaces
// ============================================================================

/**
 * Options for creating a test database.
 *
 * @example
 * ```typescript
 * const db = createTestDatabase({
 *   type: "in-memory",
 *   fixtures: [userFixtures, postFixtures]
 * });
 * ```
 */
export interface CreateTestDatabaseOptions {
  /**
   * Database type. Only `"in-memory"` exists: the others log a warning and give
   * the same in-memory store.
   * @default "in-memory"
   */
  type?: "in-memory" | "sqlite" | "postgres" | "mysql";

  /**
   * Has no effect: there is no connection to a database.
   */
  connectionString?: string;

  /**
   * Fixtures to load.
   */
  fixtures?: Array<DatabaseFixture>;

  /**
   * Has no effect: the in-memory store has no schema.
   */
  autoMigrate?: boolean;

  /**
   * Has no effect: call `reset()` or `clear()` in `beforeEach`.
   */
  cleanBetweenTests?: boolean;
}

/**
 * Database fixture definition.
 */
export interface DatabaseFixture<T = unknown> {
  /**
   * Table/collection name.
   */
  table: string;

  /**
   * Data to insert.
   */
  data: Array<T>;

  /**
   * Generates more data beside `data`. Called with 10.
   */
  factory?: (count: number) => Array<T>;
}

/**
 * Test database interface.
 */
export interface ITestDatabase {
  /**
   * Reset database to initial state (with fixtures).
   */
  reset(): Promise<void>;

  /**
   * Clear all data.
   */
  clear(): Promise<void>;

  /**
   * Run a small subset of SQL. `UPDATE` changes nothing: use `update()`.
   */
  query<T>(sql: string, params?: Array<unknown>): Promise<Array<T>>;

  /**
   * Insert data into a table.
   */
  insert<T>(table: string, data: T): Promise<T>;

  /**
   * Find records.
   */
  find<T>(table: string, where?: Record<string, unknown>): Promise<Array<T>>;

  /**
   * Find one record.
   */
  findOne<T>(table: string, where: Record<string, unknown>): Promise<T | null>;

  /**
   * Update records.
   */
  update<T>(
    table: string,
    where: Record<string, unknown>,
    data: Partial<T>,
  ): Promise<number>;

  /**
   * Delete records.
   */
  delete(table: string, where: Record<string, unknown>): Promise<number>;

  /**
   * Get all tables.
   */
  getTables(): Promise<Array<string>>;

  /**
   * Count records.
   */
  count(table: string, where?: Record<string, unknown>): Promise<number>;

  /**
   * Empty the store: there is no connection to close.
   */
  close(): Promise<void>;
}

// ============================================================================
// Mock Context Interfaces
// ============================================================================

/**
 * Options for mocking request context.
 *
 * @example
 * ```typescript
 * const context = mockContext({
 *   user: { id: 123, role: "admin" },
 *   headers: { "x-api-key": "test-key" },
 *   params: { id: "456" }
 * });
 * ```
 */
export interface MockContextOptions {
  /**
   * Mock user object.
   */
  user?: Record<string, unknown>;

  /**
   * Mock request headers.
   */
  headers?: Record<string, string>;

  /**
   * Mock URL parameters.
   */
  params?: Record<string, string>;

  /**
   * Mock query parameters.
   */
  query?: Record<string, string | Array<string>>;

  /**
   * Mock request body.
   */
  body?: unknown;

  /**
   * Mock cookies.
   */
  cookies?: Record<string, string>;

  /**
   * Mock session.
   */
  session?: Record<string, unknown>;

  /**
   * Request method.
   * @default "GET"
   */
  method?: HttpMethod;

  /**
   * Request path.
   * @default "/"
   */
  path?: string;

  /**
   * Request URL.
   */
  url?: string;

  /**
   * Request IP.
   * @default "127.0.0.1"
   */
  ip?: string;

  /**
   * Custom request properties.
   */
  request?: Partial<Request>;

  /**
   * Custom response properties.
   */
  response?: Partial<Response>;
}

/**
 * Mock context result.
 */
export interface MockContext {
  /**
   * The mocked request object.
   */
  request: Request;

  /**
   * The mocked response object.
   */
  response: Response;

  /**
   * The next function mock.
   */
  next: MockFunction;

  /**
   * Shorthand access to user.
   */
  user: Record<string, unknown> | undefined;

  /**
   * Reset the context to initial state.
   */
  reset(): void;

  /**
   * Make a new request and response from the options so far and these: read
   * them from the context again.
   */
  update(options: Partial<MockContextOptions>): void;
}

// ============================================================================
// Test Lifecycle Interfaces
// ============================================================================

/**
 * Test lifecycle hooks.
 */
export interface TestLifecycleHooks {
  /**
   * Run before all tests in a suite.
   */
  beforeAll?: () => Promise<void> | void;

  /**
   * Run after all tests in a suite.
   */
  afterAll?: () => Promise<void> | void;

  /**
   * Run before each test.
   */
  beforeEach?: () => Promise<void> | void;

  /**
   * Run after each test.
   */
  afterEach?: () => Promise<void> | void;
}

/**
 * Setup function for test lifecycle.
 */
export type SetupTestLifecycle = (hooks: TestLifecycleHooks) => void;
