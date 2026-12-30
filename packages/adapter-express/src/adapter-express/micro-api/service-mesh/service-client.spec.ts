// The client against a real service: what is retried, what counts for the
// circuit breaker, what the caller gets, and which address gets which headers.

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
  /** Where each address redirects to: set by the tests, never by a request. */
  const locations = new Map<string, string>();
  const locationOf = (req: IncomingMessage, baseUrl: string) =>
    locations.get(new URL(req.url!, baseUrl).href);
  /** Have the service redirect to `to`, and give the path that does it. */
  const redirect = (status: number, to: string, query = to) => {
    const path = `/status/${status}?to=${query}`;
    locations.set(new URL(path, service.baseUrl).href, to);
    return path;
  };

  beforeAll(async () => {
    service = await startService((req, res) => {
      if (req.url === "/slow") return;
      if (req.url === "/cut") {
        res.writeHead(200, { "content-length": "100" });
        res.write('{"id":', () => res.destroy());
        return;
      }
      if (req.url?.startsWith("/stops/")) {
        res.writeHead(Number(req.url.slice(7)));
        res.write('{"id":');
        return;
      }
      if (req.url === "/long") {
        const parts = [...'\ufeff{"id":"\u00e9"}'];
        const next = () => {
          if (!parts.length) return res.end();
          res.write(parts.shift());
          setTimeout(next, 60);
        };
        return next();
      }
      const to = locationOf(req, service.baseUrl);
      // As UTF-8 bytes: `end()` with a text would encode the header once more.
      if (to) res.setHeader("location", Buffer.from(to).toString("latin1"));
      if (req.url === "/status/302/loop") res.setHeader("location", "/status/302/loop");
      res.statusCode = Number(/^\/status\/(\d+)/.exec(req.url!)?.[1] ?? 200);
      const text = req.url === "/text" ? "not JSON" : res.statusCode === 204 ? "" : '{"id":1}';
      res.end(Buffer.from(text));
    });
  });
  beforeEach(() => {
    service.received.length = 0;
    locations.clear();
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
    it.each([
      [408, "HTTP 408: Request Timeout."],
      [429, "HTTP 429: Too Many Requests."],
    ])("%i is retried and does not count", async (status, message) => {
      const users = client();

      await expect(users.get(`/status/${status}`)).rejects.toThrow(message);
      expect(service.received).toHaveLength(2);
      expect(users.getStats().circuitBreaker).toMatchObject({ state: "CLOSED", failures: 0 });
    });

    it("a retry after 429 gives its result", async () => {
      let asked = 0;
      const busy = await startService((_req, res) => {
        res.statusCode = asked++ ? 200 : 429;
        res.end('{"id":3}');
      });
      try {
        await expect(client({ baseUrl: busy.baseUrl }).get("/users")).resolves.toEqual({ id: 3 });
      } finally {
        await close(busy.server);
      }
    });

    it("4xx: the caller gets the answer at once, and nothing counts", async () => {
      const users = client();

      await expect(users.get("/status/404")).rejects.toThrow('HTTP 404: Not Found. {"id":1}');
      await expect(users.get("/status/409")).rejects.toThrow("HTTP 409: Conflict.");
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
      ["/stops/200", /^Request timeout: users \/stops\/200$|aborted/],
      ["/stops/404", /^Request timeout: users \/stops\/404$|aborted/],
      ["/cut", "terminated"],
    ])("%s: a failure of the service is retried and counted", async (path, message) => {
      const users = client({ timeout: 100 });

      await expect(users.get(path)).rejects.toThrow(message);
      expect(service.received).toHaveLength(2);
      await expect(users.get("/users")).rejects.toThrow("Circuit breaker is OPEN");
    });

    it("an answer that is still coming is not cut", async () => {
      await expect(client({ timeout: 300 }).get("/long")).resolves.toEqual({ id: "\u00e9" });
      expect(service.received).toHaveLength(1);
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

  describe("the address", () => {
    let other: typeof service;

    beforeAll(async () => {
      other = await startService((req, res) => {
        const to = locationOf(req, other.baseUrl);
        if (to) res.writeHead(307, { location: to });
        res.end('{"id":2}');
      });
    });
    beforeEach(() => {
      other.received.length = 0;
    });
    afterAll(() => close(other.server));

    const withKey = () => client({ headers: { "x-api-key": "key", authorization: "Bearer key" } });
    const call = { headers: { "x-tenant": "a" } };

    it.each([
      ["a whole URL", (host: string) => `http://${host}/users`],
      ["two slashes", (host: string) => `//${host}/users`],
      ["a slash and a backslash", (host: string) => `/\\${host}/users`],
    ])("%s: a path to another origin is refused with its fix", async (_name, path) => {
      const users = withKey();

      const refused = users.get(path(new URL(other.baseUrl).host));
      await expect(refused).rejects.toThrow("encodeURIComponent()");
      await expect(refused).rejects.toThrow(
        `The path leads to ${other.baseUrl}, and the ServiceClient "users" calls only ${service.baseUrl}.`,
      );
      expect([...service.received, ...other.received]).toEqual([]);
      expect(users.getStats()).toMatchObject({
        failedRequests: 1,
        circuitBreaker: { state: "CLOSED", failures: 0 },
      });
    });

    it.each([
      `/users/${encodeURIComponent("..")}/teams`,
      "/users/..",
      "../teams",
      "/users/.%2E/teams",
      "/users\\..\\teams",
      "/users/.\t./teams",
      "/users/.. ",
    ])("%j: a path with a .. segment is refused with its fix", async (path) => {
      const users = withKey();

      await expect(users.get(path)).rejects.toThrow('The path has a ".." segment');
      expect(service.received).toEqual([]);
      expect(users.getStats()).toMatchObject({
        failedRequests: 1,
        circuitBreaker: { state: "CLOSED", failures: 0 },
      });
    });

    it("dots that are no .. segment are called", async () => {
      const paths = ["/a..b", "/...", "/users?from=../teams", "/..%2Fteams", "/100%"];
      for (const path of paths) await withKey().get(path);
      await withKey().get("./users");
      expect(service.received.map(({ url }) => url)).toEqual([...paths, "/users"]);
    });

    it("an encoded value, a query and a whole URL of the service are called", async () => {
      const users = withKey();

      await users.get(`/${encodeURIComponent(`/${new URL(other.baseUrl).host}`)}`);
      await users.get("/users", { params: { from: other.baseUrl } });
      await users.get(`${service.baseUrl}/users`);
      expect(service.received).toHaveLength(3);
      expect(other.received).toEqual([]);
    });

    it.each([
      [301, "GET", ""],
      [302, "GET", ""],
      [303, "GET", ""],
      [307, "POST", '{"a":1}'],
      [308, "POST", '{"a":1}'],
    ])(
      "%i within the origin is followed with all headers, a POST as %s",
      async (status, method, body) => {
        await expect(withKey().post(redirect(status, "/users/é"), { a: 1 }, call)).resolves.toEqual(
          { id: 1 },
        );
        expect(service.received).toHaveLength(2);
        expect(service.received[1]).toMatchObject({
          method,
          body,
          url: "/users/%C3%A9",
          headers: { "x-api-key": "key", authorization: "Bearer key", "x-tenant": "a" },
        });
        expect(service.received[1].headers["content-type"]).toBe(
          body ? "application/json" : undefined,
        );
      },
    );

    it("a redirect to another origin is followed without the headers of the client", async () => {
      const users = withKey();

      const path = redirect(302, `${other.baseUrl}/users`);
      await expect(users.get(path, call)).resolves.toEqual({ id: 2 });
      expect(other.received).toHaveLength(1);
      expect(other.received[0].headers).toMatchObject({ accept: "application/json" });
      for (const name of ["x-api-key", "authorization", "x-tenant"]) {
        expect(service.received[0].headers).toHaveProperty(name);
        expect(other.received[0].headers).not.toHaveProperty(name);
      }
    });

    // The default ports are not for a test to open, so `fetch` answers here.
    it.each([
      ["http://users.example", "https://users.example/v2", true],
      ["http://users.example", "https://USERS.example:443/v2", true],
      ["http://users.example", "https://users.example:8443/v2", false],
      ["http://users.example:3001", "https://users.example/v2", false],
      ["http://users.example", "https://other.example/v2", false],
      ["https://users.example", "http://users.example/v2", false],
    ])("from %s to %s the headers of the client are sent: %s", async (baseUrl, location, sent) => {
      const asked: Array<[string, Headers]> = [];
      const fetching = jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
        asked.push([String(url), new Headers(init!.headers)]);
        return asked.length === 1
          ? new Response(null, { status: 307, headers: { location } })
          : new Response('{"id":4}');
      });
      try {
        const users = new ServiceClient({
          name: "users",
          baseUrl,
          headers: { "x-api-key": "key", authorization: "Bearer key", cookie: "a=b" },
        });
        await expect(users.post("/users", { a: 1 }, call)).resolves.toEqual({ id: 4 });
      } finally {
        fetching.mockRestore();
      }

      const [url, headers] = asked[1];
      expect(url).toBe(new URL(location).href);
      expect(headers.get("x-api-key")).toBe(sent ? "key" : null);
      expect(headers.get("x-tenant")).toBe(sent ? "a" : null);
      expect(headers.get("content-type")).toBe("application/json");
      expect(headers.has("authorization") || headers.has("cookie")).toBe(false);
    });

    it("the headers stay off when the other origin sends the client back", async () => {
      const back = `${other.baseUrl}/?to=${service.baseUrl}/users`;
      locations.set(new URL(back).href, `${service.baseUrl}/users`);

      await withKey().get(redirect(307, back, encodeURIComponent(back)), call);
      expect(other.received).toHaveLength(1);
      expect(service.received).toHaveLength(2);
      expect(service.received[1].headers).not.toHaveProperty("x-api-key");
    });

    it("a failure after a redirect to another origin is retried and does not count", async () => {
      const gone = createServer();
      const address = await listen(gone);
      await close(gone);
      const users = client();

      await expect(users.get(redirect(302, `${address}/`))).rejects.toThrow("fetch failed");
      expect(service.received).toHaveLength(2);
      expect(users.getStats().circuitBreaker).toMatchObject({ state: "CLOSED", failures: 0 });
    });

    it.each([
      ["without a Location", () => "/status/302"],
      ["to no http address", () => redirect(302, "ftp://127.0.0.1/")],
    ])("a redirect %s is the answer the caller gets", async (_name, path) => {
      const users = client();

      await expect(users.get(path())).rejects.toThrow("HTTP 302: Found.");
      expect(service.received).toHaveLength(1);
      expect(users.getStats().circuitBreaker).toMatchObject({ state: "CLOSED", failures: 0 });
    });

    it.each([
      ["more than 20 times", () => "/status/302/loop", 21],
      [
        "to an address with a user name or password",
        () => redirect(302, `${service.baseUrl.replace("//", "//user:password@")}/users`),
        1,
      ],
    ])("a service that redirects %s", async (what, path, requests) => {
      const users = client();

      await expect(users.get(path())).rejects.toThrow(`The service redirects ${what}.`);
      expect(service.received).toHaveLength(requests);
      expect(users.getStats().circuitBreaker).toMatchObject({ state: "CLOSED", failures: 0 });
    });
  });
});
