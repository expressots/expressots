/**
 * Fluent HTTP Testing API
 *
 * @module testing
 *
 * Provides a chainable, readable, type-safe API for HTTP testing.
 * Better than supertest with built-in performance assertions.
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

import {
  FluentRequestBuilder,
  FluentRequest,
  FluentResponse,
  HttpMethod,
  TimeAssertion,
} from "./testing.interfaces.js";
import { FrameworkError } from "../diagnostics/framework-error.js";
import { send } from "./in-process.js";

interface RequestConfig {
  method: HttpMethod;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
  query: Record<string, string | number | boolean>;
  timeout: number;
  assertions: Array<(response: FluentResponse<unknown>) => void>;
  expectedStatus?: number;
  expectedTime?: TimeAssertion;
}

/** The requests of a test application that have expectations and were not sent. */
export type Unsent = Set<FluentRequestImpl>;

/**
 * Internal fluent request implementation.
 */
class FluentRequestImpl implements FluentRequest {
  private config: RequestConfig;
  private baseUrl: string;
  private unsent?: Unsent;
  /** Where the test made the request. Its `stack` is formatted when read. */
  private made?: Error;

  constructor(
    baseUrl: string,
    method: HttpMethod,
    path: string,
    unsent?: Unsent,
  ) {
    this.baseUrl = baseUrl;
    if (unsent) {
      this.unsent = unsent;
      this.made = new Error();
    }
    this.config = {
      method,
      path,
      headers: {},
      query: {},
      timeout: 30000,
      assertions: [],
    };
  }

  /** `GET /users (/app/test/users.spec.ts:12:6)`, the place where the runtime tells it. */
  describe(): string {
    const { method, path } = this.config;
    // The line after "Error", this constructor and the builder's method.
    const place = this.made?.stack
      ?.split("\n")[3]
      ?.replace(/^\s*at (?:.*? \()?|\)$/g, "");
    return `${method} ${path}${place ? ` (${place})` : ""}`;
  }

  /** Every expectation comes through here: until it is sent, it checks nothing. */
  private check(assertion: RequestConfig["assertions"][number]): this {
    this.config.assertions.push(assertion);
    this.unsent?.add(this);
    return this;
  }

  /**
   * Set request headers.
   */
  set(
    headersOrKey: Record<string, string> | string,
    value?: string,
  ): FluentRequest {
    if (typeof headersOrKey === "string" && value !== undefined) {
      this.config.headers[headersOrKey] = value;
    } else if (typeof headersOrKey === "object") {
      Object.assign(this.config.headers, headersOrKey);
    }
    return this;
  }

  /**
   * Set request body.
   */
  send(body: unknown): FluentRequest {
    this.config.body = body;
    if (!this.config.headers["Content-Type"] && typeof body === "object") {
      this.config.headers["Content-Type"] = "application/json";
    }
    return this;
  }

  /**
   * Set query parameters.
   */
  query(params: Record<string, string | number | boolean>): FluentRequest {
    Object.assign(this.config.query, params);
    return this;
  }

  /**
   * Set authorization header.
   */
  auth(token: string, type: "Bearer" | "Basic" = "Bearer"): FluentRequest {
    this.config.headers["Authorization"] = `${type} ${token}`;
    return this;
  }

  /**
   * Throws: a request made here carries no file.
   */
  attach(field: string, filePath: string): never {
    throw new FrameworkError(
      `attach(${JSON.stringify(field)}, ${JSON.stringify(filePath)}) cannot send the file.`,
      "EXP4006",
      {
        requestedBy: `the test request ${this.config.method} ${this.config.path}`,
        why: "the request builder sends JSON and text only.",
        fix: 'test the upload with fetch(baseUrl + path, { method: "POST", body: form }), where form is a FormData with the file. A v5 application takes such a Request in app.handler().',
      },
    );
  }

  /** Throws: the name here is `set()`. */
  header(): never {
    return this.refuse("header", "set(name, value)");
  }

  /** Throws: the name here is `send()`. */
  body(): never {
    return this.refuse("body", "send(value)");
  }

  /** Throws: the name here is `send()`. */
  withBody(): never {
    return this.refuse("withBody", "send(value)");
  }

  private refuse(name: string, use: string): never {
    throw new FrameworkError(
      `A test request has no ${name}(). Use ${use}.`,
      "EXP4006",
      {
        requestedBy: `the test request ${this.describe()}`,
        why: "it has one name for each thing.",
        fix: `Use ${use}.`,
      },
    );
  }

  /**
   * Set content type.
   */
  type(contentType: string): FluentRequest {
    this.config.headers["Content-Type"] = contentType;
    return this;
  }

  /**
   * Set accept header.
   */
  accept(contentType: string): FluentRequest {
    this.config.headers["Accept"] = contentType;
    return this;
  }

  /**
   * Set timeout.
   */
  timeout(ms: number): FluentRequest {
    this.config.timeout = ms;
    return this;
  }

  /**
   * Assert response status code.
   */
  expectStatus(status: number): FluentRequest {
    this.config.expectedStatus = status;
    this.check((response) => {
      if (response.status !== status) {
        throw new Error(
          `Expected status ${status}, but got ${response.status}\n` +
            `Response body: ${JSON.stringify(response.body, null, 2)}`,
        );
      }
    });
    return this;
  }

  /**
   * Assert response body.
   */
  expectBody<T>(
    expected: T | Partial<T> | ((body: T) => boolean),
  ): FluentRequest {
    this.check((response) => {
      const body = response.body as T;

      if (typeof expected === "function") {
        // Predicate assertion
        const predicate = expected as (body: T) => boolean;
        if (!predicate(body)) {
          throw new Error(
            `Body predicate assertion failed.\n` +
              `Body: ${JSON.stringify(body, null, 2)}`,
          );
        }
      } else if (typeof expected === "object" && expected !== null) {
        // Object comparison (partial match for objects)
        if (!deepPartialMatch(body, expected)) {
          throw new Error(
            `Expected body to match:\n${JSON.stringify(expected, null, 2)}\n` +
              `Actual body:\n${JSON.stringify(body, null, 2)}`,
          );
        }
      } else {
        // Exact match for primitives
        if (body !== expected) {
          throw new Error(
            `Expected body: ${JSON.stringify(expected)}\n` +
              `Actual body: ${JSON.stringify(body)}`,
          );
        }
      }
    });
    return this;
  }

  /**
   * Assert response body with JSON path.
   */
  expectBodyPath(path: string, expected: unknown): FluentRequest {
    this.check((response) => {
      const value = getValueByPath(response.body, path);
      if (!deepEqual(value, expected)) {
        throw new Error(
          `Expected body.${path} to be ${JSON.stringify(expected)}, ` +
            `but got ${JSON.stringify(value)}`,
        );
      }
    });
    return this;
  }

  /**
   * Assert response headers.
   */
  expectHeaders(headers: Record<string, string | RegExp>): FluentRequest {
    this.check((response) => {
      for (const [key, expected] of Object.entries(headers)) {
        const actual = response.headers[key.toLowerCase()];
        if (expected instanceof RegExp) {
          if (!expected.test(actual)) {
            throw new Error(
              `Expected header "${key}" to match ${expected}, but got "${actual}"`,
            );
          }
        } else if (actual !== expected) {
          throw new Error(
            `Expected header "${key}" to be "${expected}", but got "${actual}"`,
          );
        }
      }
    });
    return this;
  }

  /**
   * Assert a single header.
   */
  expectHeader(key: string, value: string | RegExp): FluentRequest {
    return this.expectHeaders({ [key]: value });
  }

  /**
   * Assert response time.
   */
  expectTime(options: TimeAssertion): FluentRequest {
    this.config.expectedTime = options;
    this.check((response) => {
      const time = response.time;

      if (options.lessThan !== undefined && time >= options.lessThan) {
        throw new Error(
          `Expected response time < ${options.lessThan}ms, but got ${time}ms`,
        );
      }

      if (options.greaterThan !== undefined && time <= options.greaterThan) {
        throw new Error(
          `Expected response time > ${options.greaterThan}ms, but got ${time}ms`,
        );
      }

      if (options.between !== undefined) {
        const [min, max] = options.between;
        if (time < min || time > max) {
          throw new Error(
            `Expected response time between ${min}ms and ${max}ms, but got ${time}ms`,
          );
        }
      }
    });
    return this;
  }

  /**
   * Assert content type.
   */
  expectContentType(type: string | RegExp): FluentRequest {
    this.check((response) => {
      const contentType = response.contentType;
      if (type instanceof RegExp) {
        if (!type.test(contentType)) {
          throw new Error(
            `Expected content-type to match ${type}, but got "${contentType}"`,
          );
        }
      } else if (!contentType.includes(type)) {
        throw new Error(
          `Expected content-type to contain "${type}", but got "${contentType}"`,
        );
      }
    });
    return this;
  }

  /**
   * Custom assertion.
   */
  expect<T>(assertion: (response: FluentResponse<T>) => void): FluentRequest {
    this.check(assertion as (response: FluentResponse<unknown>) => void);
    return this;
  }

  /**
   * Execute the request and return the response.
   *
   * The generic defaults to `any` (see {@link FluentResponse} for the
   * rationale) so test code can read `response.body.foo` directly. Pass
   * an explicit type — `.execute<UserDto>()` — to opt into strict
   * typing.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async execute<T = any>(): Promise<FluentResponse<T>> {
    this.unsent?.delete(this);
    const startTime = Date.now();

    // Build URL with query parameters
    let url = `${this.baseUrl}${this.config.path}`;
    const queryParams = Object.entries(this.config.query);
    if (queryParams.length > 0) {
      const searchParams = new URLSearchParams();
      for (const [key, value] of queryParams) {
        searchParams.append(key, String(value));
      }
      url += `?${searchParams.toString()}`;
    }

    // Prepare request options
    const fetchOptions: RequestInit = {
      method: this.config.method,
      headers: this.config.headers,
    };

    // Add body if present
    if (this.config.body !== undefined) {
      fetchOptions.body =
        typeof this.config.body === "string"
          ? this.config.body
          : JSON.stringify(this.config.body);
    }

    // Create abort controller for timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);
    // Prevent timer from keeping Jest alive
    const timerWithUnref = timeoutId as ReturnType<typeof setTimeout> & {
      unref?: () => void;
    };
    if (typeof timerWithUnref.unref === "function") {
      timerWithUnref.unref();
    }
    fetchOptions.signal = controller.signal;

    try {
      const fetchResponse = await send(url, fetchOptions);
      const endTime = Date.now();
      const responseTime = endTime - startTime;

      clearTimeout(timeoutId);

      // Parse response
      const text = await fetchResponse.text();
      let body: T;
      try {
        body = JSON.parse(text) as T;
      } catch {
        body = text as unknown as T;
      }

      // Build headers object
      const headers: Record<string, string> = {};
      fetchResponse.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });

      // Create response object
      const response: FluentResponse<T> = {
        status: fetchResponse.status,
        statusText: fetchResponse.statusText,
        headers,
        body,
        text,
        time: responseTime,
        contentType: headers["content-type"] || "",
        ok: fetchResponse.ok,
        redirect: fetchResponse.status >= 300 && fetchResponse.status < 400,
        clientError: fetchResponse.status >= 400 && fetchResponse.status < 500,
        serverError: fetchResponse.status >= 500,
      };

      // Run assertions
      for (const assertion of this.config.assertions) {
        assertion(response as FluentResponse<unknown>);
      }

      return response;
    } catch (error) {
      clearTimeout(timeoutId);
      // By name: Jest's Error is not the one the abort is an instance of.
      if ((error as Error | null)?.name === "AbortError") {
        throw new Error(`Request timed out after ${this.config.timeout}ms`);
      }
      throw error;
    }
  }

  /**
   * Alias for execute().
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  end<T = any>(): Promise<FluentResponse<T>> {
    return this.execute<T>();
  }
}

/**
 * Create a fluent request builder for a base URL.
 *
 * @param unsent - Keeps the requests with expectations until they are sent.
 */
export function createFluentRequest(
  baseUrl: string,
  unsent?: Unsent,
): FluentRequestBuilder {
  return {
    get(path: string): FluentRequest {
      return new FluentRequestImpl(baseUrl, "GET", path, unsent);
    },

    post(path: string): FluentRequest {
      return new FluentRequestImpl(baseUrl, "POST", path, unsent);
    },

    put(path: string): FluentRequest {
      return new FluentRequestImpl(baseUrl, "PUT", path, unsent);
    },

    patch(path: string): FluentRequest {
      return new FluentRequestImpl(baseUrl, "PATCH", path, unsent);
    },

    delete(path: string): FluentRequest {
      return new FluentRequestImpl(baseUrl, "DELETE", path, unsent);
    },

    head(path: string): FluentRequest {
      return new FluentRequestImpl(baseUrl, "HEAD", path, unsent);
    },

    options(path: string): FluentRequest {
      return new FluentRequestImpl(baseUrl, "OPTIONS", path, unsent);
    },

    request(method: HttpMethod, path: string): FluentRequest {
      return new FluentRequestImpl(baseUrl, method, path, unsent);
    },
  };
}

/**
 * Create a standalone request builder from an app or URL.
 *
 * @example
 * ```typescript
 * // With app
 * const response = await request(testApp).get("/users").execute();
 *
 * // With URL
 * const response = await request("http://localhost:3000").get("/users").execute();
 * ```
 */
export function request(
  appOrUrl: { baseUrl: string } | string,
): FluentRequestBuilder {
  const baseUrl = typeof appOrUrl === "string" ? appOrUrl : appOrUrl.baseUrl;
  return createFluentRequest(baseUrl);
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Deep partial match - checks if actual contains all properties of expected.
 */
function deepPartialMatch(actual: unknown, expected: unknown): boolean {
  if (expected === actual) return true;

  if (typeof expected !== "object" || expected === null) {
    return expected === actual;
  }

  if (typeof actual !== "object" || actual === null) {
    return false;
  }

  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return false;
    if (expected.length !== actual.length) return false;
    return expected.every((item, index) =>
      deepPartialMatch(actual[index], item),
    );
  }

  // Object comparison
  for (const key of Object.keys(expected)) {
    if (!(key in (actual as Record<string, unknown>))) return false;
    if (
      !deepPartialMatch(
        (actual as Record<string, unknown>)[key],
        (expected as Record<string, unknown>)[key],
      )
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Deep equality check.
 */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;

  if (typeof a !== typeof b) return false;

  if (typeof a !== "object" || a === null || b === null) {
    return a === b;
  }

  if (Array.isArray(a) !== Array.isArray(b)) return false;

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }

  const keysA = Object.keys(a as object);
  const keysB = Object.keys(b as object);

  if (keysA.length !== keysB.length) return false;

  return keysA.every((key) =>
    deepEqual(
      (a as Record<string, unknown>)[key],
      (b as Record<string, unknown>)[key],
    ),
  );
}

/**
 * Get value from object by dot-notation path.
 */
function getValueByPath(obj: unknown, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = obj;

  for (const part of parts) {
    if (current === null || current === undefined) {
      return undefined;
    }

    // Handle array indexing: "users[0]" or "users.0"
    const arrayMatch = part.match(/^(\w+)\[(\d+)\]$/);
    if (arrayMatch) {
      const [, key, index] = arrayMatch;
      current = (current as Record<string, unknown>)[key];
      if (Array.isArray(current)) {
        current = current[parseInt(index, 10)];
      } else {
        return undefined;
      }
    } else {
      current = (current as Record<string, unknown>)[part];
    }
  }

  return current;
}
