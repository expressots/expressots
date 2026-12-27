// The client against a real service: what is retried, what counts for the
// circuit breaker, and what the caller gets.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { ServiceClient, type ServiceClientConfig } from "./service-client";

const listen = (server: Server) =>
  new Promise<string>((done) =>
    server.listen(0, "127.0.0.1", () =>
      done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
    ),
  );
const close = (server: Server) =>
  new Promise((done) => {
    server.closeAllConnections();
    server.close(done);
  });

type Received = Pick<IncomingMessage, "method" | "url" | "headers"> & { body: string };

/** A service that answers with `answer` and keeps what it received. */
async function startService(answer: (req: IncomingMessage, res: ServerResponse) => void) {
  const received: Array<Received> = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    received.push({ method: req.method, url: req.url, headers: req.headers, body });
    answer(req, res);
  });
  return { server, received, baseUrl: await listen(server) };
}

describe("ServiceClient", () => {
  let service: Awaited<ReturnType<typeof startService>>;

  beforeAll(async () => {
    service = await startService((req, res) => {
      if (req.url === "/slow") return;
      if (req.url === "/cut") {
        res.writeHead(200, { "content-length": "100" });
        res.write('{"id":', () => res.destroy());
        return;
      }
      res.statusCode = Number(/^\/status\/(\d+)/.exec(req.url!)?.[1] ?? 200);
      res.end(req.url === "/text" ? "not JSON" : res.statusCode === 204 ? "" : '{"id":1}');
    });
  });
  beforeEach(() => {
    service.received.length = 0;
  });
  afterAll(() => close(service.server));

  const client = (config?: Partial<ServiceClientConfig>) =>
    new ServiceClient({
      name: "users",
      baseUrl: service.baseUrl,
      retries: 2,
      circuitBreaker: { failureThreshold: 1 },
      ...config,
    });

  describe("retries and the circuit breaker", () => {
    it("4xx: the caller gets the answer at once, and nothing counts", async () => {
      const users = client();

      await expect(users.get("/status/404")).rejects.toThrow('HTTP 404: Not Found. {"id":1}');
      await expect(users.get("/status/429")).rejects.toThrow("HTTP 429: Too Many Requests.");
      expect(service.received).toHaveLength(2);
      expect(users.getStats()).toMatchObject({
        totalRequests: 2,
        failedRequests: 2,
        circuitBreaker: { state: "CLOSED", failures: 0 },
      });
    });

    it.each(["/text", "/status/204"])("%s: an answer that is not JSON", async (path) => {
      const users = client();

      await expect(users.delete(path)).rejects.toMatchObject({ name: "SyntaxError" });
      expect(service.received).toHaveLength(1);
      expect(users.getStats().circuitBreaker).toMatchObject({ state: "CLOSED", failures: 0 });
    });

    it.each([
      ["the method TRACE", { method: "TRACE" }, "'TRACE' HTTP method is unsupported."],
      ["a body with GET", { body: { a: 1 } }, "Request with GET/HEAD method cannot have body."],
      ["a header value with a line break", { headers: { "x-name": "a\nb" } }, "header value"],
      [
        "a header that fetch does not send",
        { headers: { expect: "100-continue" } },
        "fetch failed",
      ],
      ["a body that is no JSON", { method: "POST", body: { n: BigInt(1) } }, "BigInt"],
    ])("%s: the request is not sent and nothing counts", async (_name, options, message) => {
      const users = client();

      await expect(users.call("/users", options)).rejects.toThrow(message);
      await expect(users.get("/users")).resolves.toEqual({ id: 1 });
      expect(service.received).toHaveLength(1);
      expect(users.getStats().circuitBreaker).toMatchObject({ state: "CLOSED", failures: 0 });
    });

    it.each([
      ["/status/503", "HTTP 503: Service Unavailable."],
      // Under Jest the error of the abort is no `Error` of the test's realm.
      ["/slow", /^Request timeout: users \/slow$|aborted/],
      ["/cut", "terminated"],
    ])("%s: a failure of the service is retried and counted", async (path, message) => {
      const users = client({ timeout: 100 });

      await expect(users.get(path)).rejects.toThrow(message);
      expect(service.received).toHaveLength(2);
      await expect(users.get("/users")).rejects.toThrow("Circuit breaker is OPEN");
    });

    it("a refused connection is retried and counted", async () => {
      const gone = createServer();
      const baseUrl = await listen(gone);
      await close(gone);
      const users = client({ baseUrl });

      await expect(users.get("/users")).rejects.toThrow("fetch failed");
      expect(users.getStats().circuitBreaker).toMatchObject({ state: "OPEN", failures: 1 });
    });

    it("a request that is not sent leaves a half-open circuit as it is", async () => {
      const users = client({
        retries: 1,
        circuitBreaker: { failureThreshold: 1, successThreshold: 1, timeout: 0 },
      });
      await expect(users.get("/status/500")).rejects.toThrow("HTTP 500");

      await expect(users.call("/users", { method: "TRACE" })).rejects.toThrow("TRACE");
      expect(users.getStats().circuitBreaker?.state).toBe("HALF_OPEN");
      await users.get("/users");
      expect(users.getStats().circuitBreaker?.state).toBe("CLOSED");
    });
  });
});
