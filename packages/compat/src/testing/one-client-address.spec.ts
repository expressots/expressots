// A v4 test application sees one client, also when the connections to
// `localhost` take different addresses. That happens by chance on a busy
// machine; here every connection takes the other address than the one before.
// Nothing here uses a decorator, so one decorator mode is enough.

import type { IWebServer, IWebServerConstructor } from "@expressots/shared";
import dns from "node:dns";
import http from "node:http";
import net from "node:net";
import { Container } from "../di/inversify";
import {
  createTestApp,
  loadTest,
  request,
  type CreateTestAppOptions,
  type TestAppResult,
} from "./index";

const LIMIT = 2;
let listenOn: string | undefined;
let connected: Set<string | undefined>;

/** What createTestApp() uses of AppExpress, with a limit for each address. */
class LimitedApp {
  readonly container = { Container: new Container() };
  private readonly hits = new Map<string, number>();
  private readonly server = http.createServer((req, res) => {
    const ip = req.socket.remoteAddress ?? "";
    const hits = (this.hits.get(ip) ?? 0) + 1;
    this.hits.set(ip, hits);
    // The next request makes a new connection.
    res.setHeader("Connection", "close");
    res.statusCode = req.url === "/limited" && hits > LIMIT ? 429 : 200;
    const { remoteFamily: family } = req.socket;
    res.end(JSON.stringify({ ip, family, host: req.headers.host }));
  });

  async listen(port: number): Promise<void> {
    this.server.prependListener("connection", (socket) =>
      connected.add(socket.remoteAddress),
    );
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(port, listenOn, resolve);
    });
  }
  async getHttpServer(): Promise<http.Server> {
    return this.server;
  }
}

const V4App = LimitedApp as unknown as IWebServerConstructor<IWebServer>;
const V4 = { address: "127.0.0.1", family: 4 };
const V6 = { address: "::1", family: 6 };

let test: TestAppResult | undefined;
const start = async (options?: CreateTestAppOptions): Promise<TestAppResult> =>
  (test = await createTestApp(V4App, { ...options, autoCleanup: false }));

const answersAt = ({ address }: typeof V4, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = net.connect({ host: address, port });
    socket.once("error", () => resolve(false));
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
  });

const MOST_STARTS = 5;

/**
 * An application on one address leaves its port free on the other one, where
 * another program may hold it, such as a test server of another package. That
 * program would answer in its place, so such a port is of no use here.
 */
const startOnlyOn = async (
  own: typeof V4,
  other: typeof V4,
): Promise<TestAppResult> => {
  listenOn = own.address;
  const ports: Array<number> = [];
  while (ports.length < MOST_STARTS) {
    const app = await start();
    if (!(await answersAt(other, app.port))) return app;
    ports.push(app.port);
    test = undefined;
    await app.cleanup();
  }
  throw new Error(
    `No port for a test on ${own.address} alone: in ${MOST_STARTS} starts, another program answered on ${other.address} at the same port each time (${ports.join(", ")}).`,
  );
};

/** A client of its own, that says which address it connects to. */
const from = (
  { address, family }: typeof V4,
  host: string,
): Promise<{ ip: string; family: string; host: string }> =>
  new Promise((resolve, reject) => {
    const port = test!.port;
    const headers = { Host: `${host}:${port}` };
    http
      .get({ host: address, family, port, headers, agent: false }, (res) => {
        let text = "";
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve(JSON.parse(text)));
      })
      .on("error", reject);
  });

let hasIPv6: boolean;
beforeAll(async () => {
  const server = http.createServer();
  hasIPv6 = await new Promise<boolean>((resolve) => {
    server.once("error", () => resolve(false));
    server.listen(0, "::1", () => resolve(true));
  });
  if (hasIPv6) await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  listenOn = undefined;
  connected = new Set();
  let lookups = 0;
  const lookup = dns.lookup as (...args: Array<unknown>) => void;
  jest.spyOn(dns, "lookup").mockImplementation(((
    host: string,
    options: unknown,
    callback: (error: null, addresses: Array<typeof V4>) => void,
  ) => {
    // listen() looks up its address too.
    if (host !== "localhost") return lookup(host, options, callback);
    const addresses = lookups++ % 2 ? [V4, V6] : [V6, V4];
    process.nextTick(callback, null, addresses);
  }) as never);
});

afterEach(async () => {
  jest.restoreAllMocks();
  await test?.cleanup();
  test = undefined;
});

/** Or the test would show nothing. */
const expectBothFamilies = (): void => {
  if (hasIPv6) expect(connected.size).toBe(2);
};

describe("the client address of a v4 test application", () => {
  it("is one for all requests, so a limit counts them together", async () => {
    const app = await start();
    const answers = [];
    for (let i = 0; i < 4; i++)
      answers.push(await app.request.get("/limited").execute());

    expectBothFamilies();
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 429, 429]);
    const [{ body }] = answers;
    // The base URL and the Host header are what they were.
    expect(app.baseUrl).toBe(`http://localhost:${app.port}`);
    expect(body.host).toBe(`localhost:${app.port}`);
    for (const answer of answers) expect(answer.body).toEqual(body);
  });

  it("is one for request(), fetch() and loadTest() on the base URL", async () => {
    const app = await start();
    const { body } = await app.request.get("/").execute();
    const alone = await request(app.baseUrl).get("/").execute();
    const fetched = await (await fetch(app.baseUrl)).json();
    expectBothFamilies();
    expect([alone.body, fetched]).toEqual([body, body]);

    jest.spyOn(console, "log").mockImplementation(() => undefined);
    const load = await loadTest(app, {
      endpoint: "/limited",
      concurrent: 4,
      duration: "1ms",
    });
    expect(load.successfulRequests).toBe(0);
  });

  it.each([
    ["IPv4", V4, V6],
    ["IPv6", V6, V4],
  ])("is the one there is, with only %s", async (name, own, other) => {
    if (name === "IPv6" && !hasIPv6) return;
    const { address } = own;
    const app = await startOnlyOn(own, other);
    for (let i = 0; i < 3; i++) {
      const { body } = await app.request.get("/").execute();
      expect(body).toMatchObject({ ip: address, family: name });
    }
  });

  it("is the first one, and stays as it is for a client that names an address", async () => {
    if (!hasIPv6) return;
    await start();

    expect((await from(V4, "127.0.0.1")).ip).toMatch(/127\.0\.0\.1$/);
    expect((await from(V6, "localhost")).ip).toBe("::1");
    expect(await from(V4, "localhost")).toMatchObject({
      ip: "::1",
      family: "IPv6",
    });
    expect((await from(V4, "127.0.0.1")).ip).toMatch(/127\.0\.0\.1$/);
    expect((await from(V6, "[::1]")).ip).toBe("::1");
  });

  it("is the same for an upgrade, as of a WebSocket", async () => {
    if (!hasIPv6) return;
    const app = await start();
    const server = app.app.getHttpServer() as http.Server;
    server.on("upgrade", (req, socket) => {
      const { remoteAddress } = req.socket;
      socket.end(`HTTP/1.1 418 No\r\nX-Ip: ${remoteAddress}\r\n\r\n`);
    });
    const upgrade = ({ address }: typeof V4): Promise<unknown> =>
      new Promise((resolve, reject) => {
        http
          .get(
            {
              host: address,
              port: app.port,
              agent: false,
              headers: {
                Host: "localhost",
                Connection: "Upgrade",
                Upgrade: "websocket",
              },
            },
            (res) => resolve(res.resume().headers["x-ip"]),
          )
          .on("error", reject);
      });

    expect([await upgrade(V6), await upgrade(V4)]).toEqual(["::1", "::1"]);
  });

  it("adds no listener, which tests that read the listeners would find", async () => {
    const app = await start();
    const server = app.app.getHttpServer() as http.Server;
    expect(server.listenerCount("request")).toBe(1);
    expect(server.listenerCount("upgrade")).toBe(0);
    // Nor does it need more of a mock than the application does.
    const mock = { socket: { remoteAddress: "::1" } };
    expect(() => server.emit("checkContinue", mock)).not.toThrow();
  });

  it("is left alone when a client chose another one", async () => {
    if (process.platform !== "linux") return; // Others have only 127.0.0.1.
    const app = await start();
    const own = await new Promise<string>((resolve, reject) => {
      http
        .get(
          {
            host: "127.0.0.1",
            localAddress: "127.0.0.2",
            port: app.port,
            headers: { Host: "localhost" },
          },
          (res) => {
            let text = "";
            res.on("data", (chunk) => (text += chunk));
            res.on("end", () => resolve(JSON.parse(text).ip));
          },
        )
        .on("error", reject);
    });
    expect(own).toMatch(/127\.0\.0\.2$/);
  });
});
