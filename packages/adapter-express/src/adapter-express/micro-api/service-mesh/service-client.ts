import { fetchFollowing, type LeaveOrigin } from "../follow-redirects.js";
import { CircuitBreaker, CircuitBreakerConfig } from "../gateway/circuit-breaker.js";
import { isServiceFailure } from "../gateway/service-failure.js";
import { readBody } from "../read-body.js";

/**
 * Configuration for ServiceClient
 */
export interface ServiceClientConfig {
  /** Service name for logging/metrics */
  name: string;
  /** Base URL of the service */
  baseUrl: string;
  /** How long to wait for the answer, and for each next part of it, in ms (default: 5000) */
  timeout?: number;
  /** Number of retries on failure (default: 3) */
  retries?: number;
  /** Enable circuit breaker (default: true) */
  circuitBreaker?: boolean | CircuitBreakerConfig;
  /** Default headers to send with all requests */
  headers?: Record<string, string>;
}

/**
 * Options for individual service calls
 */
export interface ServiceCallOptions {
  /** HTTP method (default: "GET") */
  method?: string;
  /** Request headers */
  headers?: Record<string, string>;
  /** Request body (will be JSON stringified) */
  body?: unknown;
  /** Query parameters */
  params?: Record<string, string>;
  /** Override timeout for this request */
  timeout?: number;
}

const DEFAULT_HEADERS = { "Content-Type": "application/json", Accept: "application/json" };

/** Headers that `fetch` sends to no other origin, also not from http to https. */
const CREDENTIAL_HEADERS = ["authorization", "cookie", "host", "proxy-authorization"];

/** Whether a redirect only changes http to https: the same host, both with the default port. */
function isUpgrade(from: URL, to: URL): boolean {
  return (
    from.protocol === "http:" &&
    to.protocol === "https:" &&
    from.hostname === to.hostname &&
    !from.port &&
    !to.port
  );
}

/**
 * Whether a path has a `..` segment as `new URL()` reads it: also encoded, with
 * `\` for `/`, and without the control characters it removes.
 */
function climbs(path: string): boolean {
  return path
    .replace(/[^!-\uffff]/g, "")
    .split(/[?#]/, 1)[0]
    .split(/[\\/]/)
    .some((segment) => segment.replace(/%2e/gi, ".") === "..");
}

/**
 * What came back without the service being ill: the value for the caller, or
 * the error it gets, after the retries when `retry` is set.
 */
type Answer<T> = { value: T } | { error: unknown; retry?: boolean };

/** Request Timeout and Too Many Requests: the service asks for another try. */
const ASKS_AGAIN: ReadonlySet<number> = new Set([408, 429]);

/**
 * ServiceClient - HTTP client for service-to-service communication.
 *
 * Features:
 * - Automatic retries with exponential backoff
 * - Circuit breaker integration
 * - Request timeout
 * - JSON request/response handling
 * - Trace context propagation
 *
 * An answer is in time as long as some of it arrives every `timeout` ms.
 * No connection, no answer in time and a 5xx are retried and count for the
 * circuit breaker. A 408 and a 429 are retried and do not count, and neither
 * does a failure after a redirect to another origin. Any other answer that is
 * no result, such as a 404, and a request that cannot be sent are thrown at once
 * and do not count.
 *
 * A path stays on the origin of `baseUrl`; one that leads to another origin is
 * refused, and so is one with a `..` segment, which `encodeURIComponent()` leaves
 * as it is. Put a value into a path with `encodeURIComponent()`. A redirect is
 * followed; one to another origin without the headers of the configuration and
 * of the call. From http to https on the same host, with the default ports,
 * they are sent, without those `fetch` removes, such as `Authorization`.
 *
 * @example
 * ```typescript
 * const userService = new ServiceClient({
 *     name: "user-service",
 *     baseUrl: "http://user-service:3001",
 *     timeout: 5000,
 *     retries: 3,
 *     circuitBreaker: true,
 * });
 *
 * // GET request
 * const user = await userService.call<User>(`/users/${encodeURIComponent(id)}`);
 *
 * // POST request
 * const newUser = await userService.call<User>("/users", {
 *     method: "POST",
 *     body: { name: "John", email: "john@example.com" },
 * });
 *
 * // With query parameters
 * const users = await userService.call<User[]>("/users", {
 *     params: { page: "1", limit: "10" },
 * });
 * ```
 */
export class ServiceClient {
  private config: Required<Omit<ServiceClientConfig, "circuitBreaker">> & {
    circuitBreaker?: CircuitBreaker;
  };
  private stats = {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
  };

  constructor(config: ServiceClientConfig) {
    this.config = {
      name: config.name,
      baseUrl: config.baseUrl.replace(/\/$/, ""), // Remove trailing slash
      timeout: config.timeout ?? 5000,
      retries: config.retries ?? 3,
      headers: config.headers ?? {},
    };

    // Initialize circuit breaker
    if (config.circuitBreaker !== false) {
      const cbConfig =
        typeof config.circuitBreaker === "object" ? config.circuitBreaker : undefined;
      this.config.circuitBreaker = new CircuitBreaker(cbConfig);
    }
  }

  /**
   * Make a request to the service
   * @param path - Request path
   * @param options - Request options
   */
  async call<T>(path: string, options: ServiceCallOptions = {}): Promise<T> {
    this.stats.totalRequests++;

    try {
      const { url, init } = this.buildRequest(path, options);
      const execute = async (): Promise<Answer<T>> => {
        return await this.executeWithRetry<T>(path, options, url, init);
      };

      let answer: Answer<T>;
      if (this.config.circuitBreaker) {
        answer = await this.config.circuitBreaker.execute(execute, (error) =>
          isServiceFailure(error, url, init),
        );
      } else {
        answer = await execute();
      }
      if ("error" in answer) throw answer.error;
      this.stats.successfulRequests++;
      return answer.value;
    } catch (error) {
      this.stats.failedRequests++;
      throw error;
    }
  }

  /**
   * GET request helper
   */
  async get<T>(path: string, options?: Omit<ServiceCallOptions, "method" | "body">): Promise<T> {
    return this.call<T>(path, { ...options, method: "GET" });
  }

  /**
   * POST request helper
   */
  async post<T>(
    path: string,
    body?: unknown,
    options?: Omit<ServiceCallOptions, "method" | "body">,
  ): Promise<T> {
    return this.call<T>(path, { ...options, method: "POST", body });
  }

  /**
   * PUT request helper
   */
  async put<T>(
    path: string,
    body?: unknown,
    options?: Omit<ServiceCallOptions, "method" | "body">,
  ): Promise<T> {
    return this.call<T>(path, { ...options, method: "PUT", body });
  }

  /**
   * PATCH request helper
   */
  async patch<T>(
    path: string,
    body?: unknown,
    options?: Omit<ServiceCallOptions, "method" | "body">,
  ): Promise<T> {
    return this.call<T>(path, { ...options, method: "PATCH", body });
  }

  /**
   * DELETE request helper
   */
  async delete<T>(path: string, options?: Omit<ServiceCallOptions, "method" | "body">): Promise<T> {
    return this.call<T>(path, { ...options, method: "DELETE" });
  }

  /**
   * Get service stats
   */
  getStats(): {
    name: string;
    baseUrl: string;
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    circuitBreaker?: ReturnType<CircuitBreaker["getStats"]>;
  } {
    return {
      name: this.config.name,
      baseUrl: this.config.baseUrl,
      ...this.stats,
      circuitBreaker: this.config.circuitBreaker?.getStats(),
    };
  }

  /**
   * Execute request with retry logic
   */
  private async executeWithRetry<T>(
    path: string,
    options: ServiceCallOptions,
    url: string,
    init: RequestInit,
    attempt: number = 1,
  ): Promise<Answer<T>> {
    const isLast = attempt >= this.config.retries;
    try {
      const answer = await this.executeRequest<T>(path, options, url, init);
      if (isLast || !("error" in answer && answer.retry)) return answer;
    } catch (error) {
      if (isLast || !isServiceFailure(error, url, init)) throw error;
    }
    // Exponential backoff
    await this.delay(Math.pow(2, attempt) * 100);
    return await this.executeWithRetry(path, options, url, init, attempt + 1);
  }

  /**
   * The request to the service, the same one for each attempt
   */
  private buildRequest(
    path: string,
    options: ServiceCallOptions,
  ): { url: string; init: RequestInit } {
    // Build URL
    const { origin } = new URL(this.config.baseUrl);
    const url = new URL(path, this.config.baseUrl);
    if (url.origin !== origin) {
      throw new Error(
        `The path leads to ${url.origin}, and the ServiceClient "${this.config.name}" calls only ${origin}. ` +
          "Put each value into the path with encodeURIComponent(): `/users/${encodeURIComponent(id)}`. " +
          "For another service, create a ServiceClient with its baseUrl.",
      );
    }

    if (climbs(path)) {
      throw new Error(
        `The path has a ".." segment, and the ServiceClient "${this.config.name}" calls only paths without one. ` +
          'Write the path out. If ".." came from a value, refuse the value: encodeURIComponent() does not change it.',
      );
    }

    // Add query parameters
    if (options.params) {
      Object.entries(options.params).forEach(([key, value]) => {
        url.searchParams.append(key, value);
      });
    }

    // Build headers
    const headers: Record<string, string> = {
      ...DEFAULT_HEADERS,
      ...this.config.headers,
      ...options.headers,
    };

    return {
      url: url.toString(),
      init: {
        method: options.method || "GET",
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
      },
    };
  }

  /**
   * Execute a single request
   */
  private async executeRequest<T>(
    path: string,
    options: ServiceCallOptions,
    url: string,
    init: RequestInit,
  ): Promise<Answer<T>> {
    // Setup timeout
    const controller = new AbortController();
    const timeout = options.timeout ?? this.config.timeout;
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    // Another origin gets no header of the configuration or of the call, and
    // its failures are not the service's. The same host with https is no other
    // service, and gets the headers `fetch` would send.
    let isElsewhere = false;
    const leaveOrigin: LeaveOrigin = (request, from, to) => {
      if (isUpgrade(from, to)) {
        const headers = new Headers(request.headers);
        for (const name of CREDENTIAL_HEADERS) headers.delete(name);
        return { ...request, headers };
      }
      isElsewhere = true;
      return { ...request, headers: DEFAULT_HEADERS };
    };

    try {
      const response = await fetchFollowing(url, init, controller.signal, leaveOrigin);

      clearTimeout(timeoutId);

      // Decoded as `response.text()` and `response.json()` do it.
      const body = new TextDecoder().decode(await readBody(response, controller, timeout));

      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}: ${response.statusText}. ${body}`);
        if (response.status < 500) return { error, retry: ASKS_AGAIN.has(response.status) };
        throw error;
      }

      return { value: JSON.parse(body) };
    } catch (error: unknown) {
      clearTimeout(timeoutId);

      // An answer that is not JSON is an answer all the same.
      if ((error as Partial<Error> | undefined)?.name === "SyntaxError") return { error };

      const failure =
        error instanceof Error && error.name === "AbortError"
          ? new Error(`Request timeout: ${this.config.name} ${path}`)
          : error;
      if (isElsewhere && isServiceFailure(error, url, init)) return { error: failure, retry: true };
      throw failure;
    }
  }

  /**
   * Delay helper
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
