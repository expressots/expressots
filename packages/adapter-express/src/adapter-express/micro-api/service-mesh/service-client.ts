import { CircuitBreaker, CircuitBreakerConfig } from "../gateway/circuit-breaker.js";
import { isServiceFailure } from "../gateway/service-failure.js";

/**
 * Configuration for ServiceClient
 */
export interface ServiceClientConfig {
  /** Service name for logging/metrics */
  name: string;
  /** Base URL of the service */
  baseUrl: string;
  /** Request timeout in ms (default: 5000) */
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

/** What the service answered: the value for the caller, or the error it gets. */
type Answer<T> = { value: T } | { error: unknown };

/** As many redirects as `fetch` follows. */
const MAX_REDIRECTS = 20;

/** Where the answer sends the client, or `undefined` when it is no redirect to follow. */
function redirectTarget(response: Response, from: string): URL | undefined {
  if (![301, 302, 303, 307, 308].includes(response.status)) return undefined;
  const location = response.headers.get("location");
  if (location === null) return undefined;
  try {
    // A header is read as Latin-1; a URL in it is UTF-8.
    const to = new URL(Buffer.from(location, "latin1").toString("utf8"), from);
    return /^https?:$/.test(to.protocol) && !to.username && !to.password ? to : undefined;
  } catch {
    return undefined;
  }
}

/** The request that follows a redirect, with the method and body `fetch` would use. */
function redirectedInit(init: RequestInit, status: number, sameOrigin: boolean): RequestInit {
  const headers = sameOrigin ? new Headers(init.headers) : new Headers(DEFAULT_HEADERS);
  const toGet =
    status === 303
      ? init.method !== "GET" && init.method !== "HEAD"
      : status < 303 && init.method === "POST";
  if (!toGet) return { ...init, headers };
  headers.delete("content-type");
  return { ...init, headers, method: "GET", body: undefined };
}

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
 * No connection, no answer in time and a 5xx are retried and count for the
 * circuit breaker. Any other answer that is no result, such as a 4xx, and a
 * request that cannot be sent are thrown at once and do not count.
 *
 * A path stays on the origin of `baseUrl`; one that leads to another origin is
 * refused. Put a value into a path with `encodeURIComponent()`. A redirect is
 * followed; one to another origin without the headers of the configuration and
 * of the call.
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
    try {
      return await this.executeRequest<T>(path, options, url, init);
    } catch (error) {
      if (attempt < this.config.retries && isServiceFailure(error, url, init)) {
        // Exponential backoff
        await this.delay(Math.pow(2, attempt) * 100);
        return await this.executeWithRetry(path, options, url, init, attempt + 1);
      }
      throw error;
    }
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
    const timeoutId = setTimeout(() => controller.abort(), options.timeout ?? this.config.timeout);

    try {
      const response = await this.fetchFollowing(url, init, controller.signal);

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await response.text();
        const error = new Error(`HTTP ${response.status}: ${response.statusText}. ${errorBody}`);
        if (response.status < 500) return { error };
        throw error;
      }

      return { value: await response.json() };
    } catch (error: unknown) {
      clearTimeout(timeoutId);

      // An answer that is not JSON is an answer all the same.
      if ((error as Partial<Error> | undefined)?.name === "SyntaxError") return { error };

      if (error instanceof Error && error.name === "AbortError") {
        throw new Error(`Request timeout: ${this.config.name} ${path}`);
      }

      throw error;
    }
  }

  /**
   * Send the request and follow redirects. The headers of the configuration and
   * of the call go only to the origin of `baseUrl`.
   */
  private async fetchFollowing(
    url: string,
    init: RequestInit,
    signal: AbortSignal,
  ): Promise<Response> {
    for (let redirects = 0; ; redirects++) {
      const response = await fetch(url, { ...init, redirect: "manual", signal });
      const target = redirectTarget(response, url);
      if (!target || redirects === MAX_REDIRECTS) return response;

      await response.body?.cancel();
      init = redirectedInit(init, response.status, target.origin === new URL(url).origin);
      url = target.href;
    }
  }

  /**
   * Delay helper
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
