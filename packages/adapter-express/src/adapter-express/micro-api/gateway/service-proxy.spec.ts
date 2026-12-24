// The proxy's own answers: the caller reads the status, and the log holds the
// address of the service and the cause.

import { Logger } from "@expressots/core";
import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createProxy, type ServiceProxyConfig } from "./service-proxy";

const listen = (server: Server) =>
  new Promise<number>((done) =>
    server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)),
  );
const close = (server: Server) =>
  new Promise((done) => {
    server.closeAllConnections();
    server.close(done);
  });

describe("ServiceProxy answers", () => {
  let service: Server;
  let refused: string;
  let running: string;
  let logged: jest.SpyInstance;
  let warned: jest.SpyInstance;

  beforeAll(async () => {
    service = createServer((req, res) => {
      if (req.url === "/slow") return;
      res.statusCode = 404;
      res.end("the service's own answer");
    });
    running = `http://127.0.0.1:${await listen(service)}`;
    const gone = createServer();
    refused = `http://127.0.0.1:${await listen(gone)}`;
    await close(gone);
  });
  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    warned = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    logged.mockRestore();
    warned.mockRestore();
  });
  afterAll(() => close(service));

  /** Send `times` requests through one proxy and give the last answer. */
  const ask = async (config: ServiceProxyConfig, path = "/users", times = 1) => {
    const app = express();
    app.use(createProxy(config).handler());
    const gateway = createServer(app);
    const port = await listen(gateway);
    try {
      for (let sent = 1; ; sent++) {
        const answer = await fetch(`http://127.0.0.1:${port}${path}`);
        const text = await answer.text();
        if (sent === times) return { status: answer.status, text };
      }
    } finally {
      await close(gateway);
    }
  };

  const BAD_GATEWAY = {
    error: "Bad gateway",
    message: "The request could not be passed on to the service.",
  };

  it("passes on what the service answers", async () => {
    expect(await ask({ target: running })).toEqual({
      status: 404,
      text: "the service's own answer",
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it("502: a refused connection is named in the log, with its address", async () => {
    // A password in the target must not reach the log either.
    const target = refused.replace("http://", "http://admin:hunter2@");
    const { status, text } = await ask({ target }, "/users?token=t0ken");

    expect(status).toBe(502);
    expect(JSON.parse(text)).toEqual(BAD_GATEWAY);
    expect(logged).toHaveBeenCalledTimes(1);
    const [message, context, error] = logged.mock.calls[0];
    expect(message).toMatch(
      `GET /users: the proxy to ${refused} answered 502: fetch failed: connect ECONNREFUSED`,
    );
    expect(message).not.toMatch(/hunter2|t0ken/);
    expect(context).toBe("service-proxy");
    expect(error.stack).toContain("fetch failed");
  });

  it.each(["user-service:3001", "user service"])(
    "502: a target that is no URL, %s",
    async (target) => {
      const { status, text } = await ask({ target });

      expect(status).toBe(502);
      expect(JSON.parse(text)).toEqual(BAD_GATEWAY);
      expect(logged.mock.calls[0][0]).toMatch(
        "GET /users: the proxy to a target that is not an http:// or https:// URL answered 502: ",
      );
    },
  );

  it("504: a service that takes too long", async () => {
    const { status, text } = await ask({ target: running, timeout: 50 }, "/slow");

    expect(status).toBe(504);
    expect(JSON.parse(text)).toEqual({ error: "Gateway timeout" });
    expect(logged).toHaveBeenCalledWith(
      `GET /slow: the proxy to ${running} answered 504: no answer within 50 ms`,
      "service-proxy",
      expect.objectContaining({ name: "AbortError" }),
    );
  });

  it("503: an open circuit, logged as a warning", async () => {
    const config = { target: refused, circuitBreaker: { failureThreshold: 1 } };
    const { status, text } = await ask(config, "/users", 2);

    expect(status).toBe(503);
    expect(JSON.parse(text)).toEqual({ error: "Service temporarily unavailable" });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(warned).toHaveBeenCalledWith(
      `GET /users: the proxy to ${refused} answered 503: circuit breaker is open`,
      "service-proxy",
    );
  });
});
