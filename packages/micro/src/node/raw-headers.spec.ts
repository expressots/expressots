/**
 * One header read from what came, against the same one of `req.headers`,
 * which Node builds: every name on every request has to give the same.
 */

import { createServer, IncomingMessage, type Server, type ServerOptions } from "node:http";
import { connect, Socket, type AddressInfo } from "node:net";
import { micro } from "../micro";
import { toNodeHandler } from "./index";
import { headersOf } from "./light-headers";
import { headerOf, unbuiltHeaders } from "./raw-headers";

type Internals = { _addHeaderLines(raw: Array<string>, count: number): void };

/** A request as Node's parser leaves it, before anyone read `headers`. */
function parsed(raw: Array<string>, count = raw.length): IncomingMessage {
  const req = new IncomingMessage(new Socket());
  (req as unknown as Internals)._addHeaderLines(raw, count);
  return req;
}

const REQUESTS: Array<Array<string>> = [
  [],
  ["Host", "a.test", "Authorization", "Bearer x", "ACCEPT", "*/*", "X-Empty", ""],
  ["host", "a.test", "Host", "b.test", "x-twice", "a", "X-Twice", "b"],
  ["Authorization", "Bearer x", "authorization", "Bearer y", "Cookie", "a=1", "cookie", "b=2"],
  ["Content-Type", "a/b", "content-type", "c/d", "Content-Length", "3", "Age", "1", "age", "2"],
  ["Set-Cookie", "a=1"],
  ["Set-Cookie", "a=1", "set-cookie", "b=2"],
  ["__proto__", "x", "constructor", "y", "toString", "z", "x-spaced", " a "],
  ["X-Latin", "\u00e9", "X-Nul", "a\0b", "Authorization", "Bearer x"],
  ["X-Line", "a\r\nb: c", "Authorization", "Bearer x"],
];
const NAMES = [
  ...new Set(
    REQUESTS.flatMap((raw) => raw.filter((_, i) => i % 2 === 0)).concat("none", "valueOf"),
  ),
].map((name) => name.toLowerCase());

const outcome = (run: () => unknown): unknown => {
  try {
    return { value: run() };
  } catch (error) {
    return { message: (error as Error).message };
  }
};

describe("a header read without the object of all", () => {
  it.each([false, true])("is what req.headers has, joinDuplicateHeaders: %s", (join) => {
    for (const raw of REQUESTS) {
      for (const name of NAMES) {
        const [req, other] = [parsed(raw), parsed(raw)];
        for (const each of [req, other]) Object.assign(each, { joinDuplicateHeaders: join });
        const wanted = other.headers[name];
        // Every object has a "constructor"; what the request sent is a string or an array.
        const sent = typeof wanted === "string" || Array.isArray(wanted) ? wanted : undefined;
        const given = headerOf(req, name);
        expect([
          raw,
          name,
          typeof given === "object" && !Array.isArray(given) ? undefined : given,
        ]).toEqual([raw, name, sent]);
      }
    }
  });

  it("gives request.headers what the object gives it", () => {
    for (const raw of REQUESTS) {
      const built = parsed(raw);
      void built.headers;
      for (const name of NAMES) {
        for (const read of [
          (headers: Headers) => headers.get(name),
          (headers: Headers) => headers.has(name),
          (headers: Headers) => [headers.get(name), ...headers, headers.get(name)],
        ]) {
          expect([raw, name, outcome(() => read(headersOf(parsed(raw))))]).toEqual([
            raw,
            name,
            outcome(() => read(headersOf(built))),
          ]);
        }
      }
    }
  });

  it("does not build the object for a name that came once, or not at all", () => {
    const req = parsed(REQUESTS[1]);
    expect(headerOf(req, "authorization")).toBe("Bearer x");
    expect(headerOf(req, "none")).toBeUndefined();
    expect(headersOf(req).get("Accept")).toBe("*/*");
    // When this fails on a new Node, answers are still right, but slower.
    expect(unbuiltHeaders(req)).toBe(req.rawHeaders);
  });

  it("asks the object once it is there, or was given", () => {
    const changed = parsed(["Host", "a.test"]);
    const headers = headersOf(changed);
    changed.headers.host = "b.test";
    expect(headerOf(changed, "host")).toBe("b.test");
    expect(headers.get("host")).toBe("b.test");

    const replaced = parsed(["Host", "a.test"]);
    Object.defineProperty(replaced, "headers", { value: { host: "b.test" } });
    expect(headerOf(replaced, "host")).toBe("b.test");

    // One beyond the server's `maxHeadersCount` is not in it.
    const few = parsed(["A", "1", "Host", "a.test"], 2);
    expect([headerOf(few, "a"), headerOf(few, "host")]).toEqual(["1", undefined]);

    expect(headerOf({ headers: { host: "a.test" } } as IncomingMessage, "host")).toBe("a.test");
  });

  describe("over a socket", () => {
    let server: Server;
    afterEach(() => new Promise((resolve) => server.close(resolve)));

    /** The body for a request with these lines, whose `req.headers` was read before or was not. */
    async function answer(lines: string, built: boolean, options: ServerOptions): Promise<string> {
      const app = micro().post("/", async ({ headers, url }, ctx) => [
        url,
        headers.get("authorization"),
        headers.get("x-twice"),
        await ctx.body(),
        [...headers],
      ]);
      const listener = toNodeHandler(app);
      server = createServer(options, (req, res) => {
        if (built) void req.headers;
        void listener(req, res);
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      return new Promise((resolve, reject) => {
        const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
        let received = "";
        socket.setEncoding("latin1");
        socket.on("data", (chunk: string) => (received += chunk));
        socket.on("error", reject);
        socket.on("close", () => resolve(received.replace(/^date: .*\r\n/gim, "")));
        socket.write(`POST / HTTP/1.1\r\n${lines}Connection: close\r\n\r\n{"a":1}`, "latin1");
      });
    }

    const body = "Content-Type: application/json\r\nContent-Length: 7\r\n";
    it.each<[string, string, number, ServerOptions?]>([
      ["plain", `Host: a.test\r\nAuthorization: Bearer x\r\n${body}`, 200],
      ["with a host that is none", `Host: a b\r\n${body}`, 400],
      ["with two hosts", `Host: a.test\r\nHost: b.test\r\n${body}`, 200],
      [
        "with joined duplicates",
        `Host: a.test\r\nX-Twice: a\r\nx-twice: b\r\nAuthorization: a\r\nAuthorization: b\r\n${body}`,
        200,
        { joinDuplicateHeaders: true },
      ],
    ])("answers a request %s the same", async (_what, lines, status, options = {}) => {
      const unbuilt = await answer(lines, false, options);
      await new Promise((resolve) => server.close(resolve));
      expect(unbuilt).toBe(await answer(lines, true, options));
      expect(unbuilt).toMatch(new RegExp(`^HTTP/1\\.1 ${status} `));
    });
  });
});
