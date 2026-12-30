/**
 * The light request's headers against the `Headers` made for every request
 * before: the same reads, on what Node parsed, are compared.
 */

import { createServer, type IncomingMessage, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { inspect } from "node:util";
import { micro } from "../micro";
import { toNodeHandler } from "./index";
import { headersOf } from "./light-headers";

type Record_ = IncomingMessage["headers"];

/** What the adapter did for every request before. */
function native(record: Record_): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(record)) {
    if (value === undefined) continue;
    for (const item of [value].flat()) headers.append(name, item);
  }
  return headers;
}

const light = (record: Record_): Headers => headersOf({ headers: record } as IncomingMessage);

function outcome(run: () => unknown): unknown {
  try {
    return { value: run() };
  } catch (error) {
    return { name: (error as Error).name, message: (error as Error).message };
  }
}

const RECORDS: Array<Record_> = [
  {},
  { host: "a.test", authorization: "Bearer x", accept: "*/*", "x-empty": "" },
  { "x-latin": "é", "x-tab": "a\tb", "x-spaced": " a ", "x-control": "a\u0001b", "x-high": "ÿ" },
  { cookie: "a=1; b=2", "set-cookie": ["a=1", "b=2"], "x-gone": undefined },
  { "set-cookie": ["a=1"], "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
  { "x-nul": "a\0b", authorization: "Bearer x" },
  { "x-line": "a\r\nb: c", authorization: "Bearer x" },
  { "x-end": "a\r\n", authorization: "Bearer x" },
  { "x-wide": "日本" },
  { "x-tabbed": "\ta\t", "x-only": " \t ", "x-nbsp": "\u00a0a\u00a0", constructor: "x" },
  { ":method": "GET", authorization: "Bearer x" },
  { authorization: " Bearer x", cookie: "a=1\t", "x-api-key": "" },
  { authorization: "Bearer x\r\nb: c", "x-api-key": "k" },
  { authorization: ["Bearer x", "Bearer y"] as unknown as string, "x-api-key": "日本" },
];
const NAMES = [
  ...["authorization", "Authorization", "x-api-key", "X-API-Key", "Cookie", "authorization "],
  ...["host", "Host", "AUTHORIZATION", "accept", "x-empty", "x-latin", "x-tab", "x-spaced"],
  ...[
    "x-control",
    "x-high",
    "cookie",
    "Set-Cookie",
    "x-gone",
    "x-forwarded-for",
    "x-nul",
    "x-line",
  ],
  ...[
    "x-end",
    "x-wide",
    "x-tabbed",
    "x-only",
    "x-nbsp",
    "none",
    "constructor",
    "toString",
    "__proto__",
    "hasOwnProperty",
  ],
  ...["", " ", "a b", "a:b", ":method", "é", "a\n", "K", undefined, null, 1, {}, Symbol.iterator],
];

describe("a request's headers on Node", () => {
  it("read as the native ones do, every name on every request", () => {
    for (const record of RECORDS) {
      for (const name of NAMES as Array<string>) {
        for (const method of ["get", "has"] as const) {
          expect([record, name, method, outcome(() => light(record)[method](name))]).toEqual([
            record,
            name,
            method,
            outcome(() => native(record)[method](name)),
          ]);
        }
      }
      for (const read of [
        (headers: Headers) => [...headers],
        (headers: Headers) => [...headers.keys(), ...headers.values()],
        (headers: Headers) => headers.getSetCookie(),
        (headers: Headers) => Object.fromEntries(headers.entries()),
        (headers: Headers) => (headers as unknown as { get(): unknown }).get(),
        (headers: Headers) => [...new Headers(headers)],
        (headers: Headers) => [...new Response(null, { headers }).headers],
        (headers: Headers) => [...new Request("http://a.test", { headers }).headers],
      ]) {
        expect(outcome(() => read(light(record)))).toEqual(outcome(() => read(native(record))));
      }
    }
  });

  it("print as the native ones do", () => {
    for (const record of RECORDS.slice(0, 5)) {
      expect(inspect(light(record))).toBe(inspect(native(record)));
    }
  });

  it("change as the native ones do, and stay changed", () => {
    const record = { host: "a.test", "x-a": "1" };
    const [ours, real] = [light(record), native(record)];
    expect(ours.get("x-a")).toBe("1");
    for (const headers of [ours, real]) {
      headers.set("X-A", "2");
      headers.append("x-a", "3");
      headers.delete("host");
    }
    expect(ours.get("x-a")).toBe("2, 3");
    expect(ours.get("host")).toBeNull();
    expect([...ours]).toEqual([...real]);
    expect(record).toEqual({ host: "a.test", "x-a": "1" });
    expect(ours).toBeInstanceOf(Headers);
    expect(Object.prototype.toString.call(ours)).toBe("[object Headers]");
  });

  it("read the names known without a look again after each change, and per request", () => {
    for (const name of ["authorization", "cookie", "x-api-key"]) {
      const [first, second, none] = [light({ [name]: "a" }), light({ [name]: "b" }), light({})];
      expect([first.get(name), second.get(name), none.get(name)]).toEqual(["a", "b", null]);
      first.set(name, "c");
      expect([first.get(name), second.get(name), none.get(name)]).toEqual(["c", "b", null]);
      first.delete(name);
      expect([first.get(name), second.get(name)]).toEqual([null, "b"]);
    }
  });

  describe("over a socket", () => {
    let server: Server;
    afterEach(() => new Promise((resolve) => server.close(resolve)));

    const raw = (lines: Array<string>): Promise<string> =>
      new Promise((resolve, reject) => {
        const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
        let answer = "";
        socket.setEncoding("latin1");
        socket.on("data", (chunk: string) => (answer += chunk));
        socket.on("error", reject);
        socket.on("close", () => resolve(Buffer.from(answer, "latin1").toString()));
        const head = ["GET / HTTP/1.1", "Host: a.test", "Connection: close", ...lines];
        socket.write(`${head.join("\r\n")}\r\n\r\n`, "latin1");
      });

    it("are the caller's, also in the Request made from it and in fetch()", async () => {
      const app = micro().get("/", async (request) => {
        const { headers } = request;
        const before = headers.get("X-Token");
        const copy = new Request("http://b.test/", { headers });
        return [
          before,
          headers.get("x-latin"),
          headers.get("x-twice"),
          headers === request.headers,
          copy.headers.get("x-token"),
          request.clone().headers.get("x-token"),
          request.headers.get("x-token"),
        ];
      });
      server = createServer(toNodeHandler(app));
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const lines = ["X-Token:  t 1 ", "X-Latin: \u00e9", "X-Twice: a", "x-twice: b"];
      expect(JSON.parse((await raw(lines)).split("\r\n\r\n")[1])).toEqual([
        "t 1",
        "é",
        "a, b",
        true,
        "t 1",
        "t 1",
        "t 1",
      ]);
    });
  });
});
