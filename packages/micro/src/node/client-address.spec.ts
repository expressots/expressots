import { createServer, request as httpRequest, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { micro } from "../micro";
import { addressReader } from "./client-address";
import { clientAddress, serve, toNodeHandler, type NodeHandlerOptions, type TrustProxy } from ".";

/** What the reader makes of a request, from its socket's address and its header. */
function read(trustProxy: TrustProxy | undefined, socket: string | undefined, header?: string) {
  const headers = header === undefined ? {} : { "x-forwarded-for": header };
  const req = { headers, socket: { remoteAddress: socket } } as unknown as IncomingMessage;
  return addressReader(trustProxy)(req);
}

describe("the client address without trustProxy", () => {
  let warn: jest.SpyInstance;
  beforeEach(() => (warn = jest.spyOn(console, "warn").mockImplementation(() => undefined)));
  afterEach(() => warn.mockRestore());

  it("is the socket's, whatever X-Forwarded-For says", () => {
    expect(read(undefined, "192.0.2.1", "203.0.113.9")).toBe("192.0.2.1");
    expect(read(false, "192.0.2.1", "203.0.113.9")).toBe("192.0.2.1");
    expect(read(0, "192.0.2.1", "203.0.113.9")).toBe("192.0.2.1");
    expect(read(undefined, undefined, "203.0.113.9")).toBeUndefined();
  });

  it("gives an IPv4 client of an IPv6 socket its IPv4 address", () => {
    expect(read(undefined, "::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(read(undefined, "2001:db8::1")).toBe("2001:db8::1");
    expect(read(undefined, "::1")).toBe("::1");
  });

  it("says once that a header is ignored, unless told there is no proxy", () => {
    const reader = addressReader(undefined);
    const req = (headers: object): IncomingMessage =>
      ({ headers, socket: { remoteAddress: "192.0.2.1" } }) as unknown as IncomingMessage;
    reader(req({}));
    expect(warn).not.toHaveBeenCalled();
    reader(req({ "x-forwarded-for": "203.0.113.9" }));
    reader(req({ "x-forwarded-for": "203.0.113.9" }));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("Fix: serve(app, { trustProxy: 1 })");
    read(false, "192.0.2.1", "203.0.113.9");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("trustProxy as a number of proxies", () => {
  it.each<[string, number, string | undefined, string]>([
    ["one proxy", 1, "203.0.113.9", "203.0.113.9"],
    ["one proxy, and entries the client sent", 1, "1.1.1.1, 2.2.2.2, 203.0.113.9", "203.0.113.9"],
    ["two proxies", 2, "1.1.1.1, 203.0.113.9, 10.0.0.2", "203.0.113.9"],
    ["no header", 1, undefined, "10.0.0.1"],
    ["an empty header", 1, "", "10.0.0.1"],
    // Whoever reached the second proxy directly wrote this, not the first proxy.
    ["fewer entries than proxies", 2, "6.6.6.6", "10.0.0.1"],
    ["a number far too large", 1e9, "6.6.6.6, 7.7.7.7", "10.0.0.1"],
    ["an entry that is no address", 1, "203.0.113.9, unknown", "10.0.0.1"],
    ["an empty entry", 1, "203.0.113.9, ", "10.0.0.1"],
    ["only commas", 1, ",,,,", "10.0.0.1"],
    ["no spaces", 2, "203.0.113.9,10.0.0.2", "203.0.113.9"],
    ["spaces and tabs", 1, "1.1.1.1,\t 203.0.113.9 \t", "203.0.113.9"],
    ["an IPv4 address with a port", 1, "203.0.113.9:51234", "203.0.113.9"],
    ["an IPv6 address", 1, "2001:db8::9", "2001:db8::9"],
    ["an IPv6 address in brackets", 1, "[2001:db8::9]", "2001:db8::9"],
    ["an IPv6 address with a port", 1, "[2001:db8::9]:443", "2001:db8::9"],
    ["an IPv4-mapped address", 1, "::ffff:203.0.113.9", "203.0.113.9"],
    ["an IPv4-mapped address in hex", 1, "[::FFFF:cb00:7109]:80", "203.0.113.9"],
    ["an IPv4-mapped address in full", 1, "0:0:0:0:0:ffff:203.0.113.9", "203.0.113.9"],
    ["an address that only looks mapped", 1, "::ffff:0:203.0.113.9", "::ffff:0:203.0.113.9"],
    ["numbers that are no address", 1, "999.1.1.1", "10.0.0.1"],
    ["an octal address", 1, "0177.0.0.1", "10.0.0.1"],
    ["an address with a zone", 1, "fe80::1%eth0", "10.0.0.1"],
    ["markup", 1, "<script>alert(1)</script>", "10.0.0.1"],
  ])("%s", (_, proxies, header, expected) => {
    expect(read(proxies, "::ffff:10.0.0.1", header)).toBe(expected);
  });

  it.each([
    ["the zone of an address in the list", ["fe80::1"], "203.0.113.9"],
    ["the zone of an address in a range", ["10.0.0.0/8", "fe80::/64"], "203.0.113.9"],
    ["an address that is not in the list", ["fe80::2"], "fe80::1%eth0"],
    ["a number of proxies", 1, "203.0.113.9"],
    ["no proxy", false as const, "fe80::1%eth0"],
  ])("reads a link-local peer: %s", (_, trustProxy, expected) => {
    expect(read(trustProxy, "fe80::1%eth0", "203.0.113.9")).toBe(expected);
  });

  it("works for a proxy on a Unix socket, which has no address", () => {
    expect(read(1, undefined, "1.1.1.1, 203.0.113.9")).toBe("203.0.113.9");
    expect(read(1, undefined)).toBeUndefined();
  });
});

describe("trustProxy as a list", () => {
  const list = ["10.0.0.0/8", "192.0.2.7", "2001:db8:1::/48"];

  it.each<[string, string | undefined, string | undefined, string | undefined]>([
    ["a sender that is no proxy", "198.51.100.1", "203.0.113.9", "198.51.100.1"],
    ["a sender with no address", undefined, "203.0.113.9", undefined],
    ["a trusted range", "10.200.1.1", "203.0.113.9", "203.0.113.9"],
    ["a trusted address", "192.0.2.7", "203.0.113.9", "203.0.113.9"],
    ["a trusted IPv4-mapped address", "::ffff:10.0.0.1", "203.0.113.9", "203.0.113.9"],
    ["a trusted IPv6 range", "2001:db8:1:ffff::1", "203.0.113.9", "203.0.113.9"],
    ["an address just outside it", "2001:db8:2::1", "203.0.113.9", "2001:db8:2::1"],
    ["several proxies", "10.0.0.1", "6.6.6.6, 203.0.113.9, 192.0.2.7, 10.0.0.2", "203.0.113.9"],
    ["the client claiming to be a proxy", "10.0.0.1", "10.9.9.9, 203.0.113.9", "203.0.113.9"],
    ["proxies all the way", "10.0.0.1", "10.0.0.3, 10.0.0.2", "10.0.0.3"],
    ["garbage behind a proxy", "10.0.0.1", "6.6.6.6, unknown, 10.0.0.2", "10.0.0.2"],
  ])("%s", (_, socket, header, expected) => {
    expect(read(list, socket, header)).toBe(expected);
  });

  it.each<[string, TrustProxy, (size: number) => string, string]>([
    // As many proxies as entries. Not a list: matching one costs 10 times the walk, and hides it.
    ["all of it trusted", 16_128 / 9 + 1, (size) => "10.0.0.2,".repeat(size / 9), "10.0.0.2"],
    ["one endless entry", 1, (size) => "9".repeat(size), "10.0.0.1"],
  ])("takes time in proportion to the header's length: %s", (_, trustProxy, make, expected) => {
    // The same number of characters, in one header and in 16: at most 1 for a
    // reader that is linear, up to 16 for one that is quadratic, less what it
    // spends per entry. The long one just fits in Node's 16 KiB of headers.
    const [long, short] = [make(16_128), make(1_008)].map((text) => `${text}10.0.0.3`);
    const time = (header: string, times: number): number => {
      const started = performance.now();
      for (let i = 0; i < times; i++) read(trustProxy, "10.0.0.1", header);
      return performance.now() - started;
    };
    expect(read(trustProxy, "10.0.0.1", long)).toBe(expected);
    // The best of many short runs, in turn: a busy machine slows some, not all.
    let [one, sixteen] = [Infinity, Infinity];
    for (let round = 0; round < 15; round++) {
      one = Math.min(one, time(long, 1));
      sixteen = Math.min(sixteen, time(short, 16));
    }
    expect(one / sixteen).toBeLessThan(3);
  });
});

describe("a trustProxy that cannot be used stops the start", () => {
  it.each<[string, unknown, string]>([
    ["true", true, "cannot use true as trustProxy"],
    ["every IPv4 address", ["0.0.0.0/0"], "no wider than 10.0.0.0/8"],
    ["every IPv6 address", ["::/0"], "no wider than 10.0.0.0/8"],
    ["every address in halves", ["0.0.0.0/1", "128.0.0.0/1"], "no wider than 10.0.0.0/8"],
    ["every IPv4 address as IPv6", ["::ffff:0:0/96"], "no wider than 10.0.0.0/8"],
    ["an IPv6 range around them", ["::/64"], "no wider than 10.0.0.0/8"],
    ["every public IPv6 address", ["2000::/3"], "no wider than 10.0.0.0/8"],
    ["a host name", ["proxy.internal"], "Write an address or a range"],
    ["an empty string", [""], "Write an address or a range"],
    ["a wrong length", ["10.0.0.0/33"], "Write an address or a range"],
    ["a number in a list", [1], "Write an address or a range"],
    ["an address with a zone", ["fe80::1%eth0"], "Leave out the zone"],
    ["a range with a zone", ["fe80::%eth0/64"], "Leave out the zone"],
    ["a string", "10.0.0.0/8", "Give the number of proxies"],
    ["a negative number", -1, "Give the number of proxies"],
    ["a fraction", 1.5, "Give the number of proxies"],
    ["Infinity", Infinity, "cannot use Infinity"],
    ["a missing variable as a number", Number(undefined), "cannot use NaN"],
    ["null", null, "Give the number of proxies"],
  ])("%s", async (_, trustProxy, message) => {
    const options = { trustProxy } as NodeHandlerOptions;
    const start = jest.fn();
    const app = { handler: micro().handler, start };
    await expect(serve(app, { ...options, port: 0 })).rejects.toThrow(message);
    await expect(serve(app, { ...options, port: 0 })).rejects.toMatchObject({ code: "EXP4006" });
    expect(start).not.toHaveBeenCalled();
    expect(() => toNodeHandler(app, options)).toThrow("toNodeHandler({ trustProxy })");
    expect(() => toNodeHandler(app, { ...options, lightweight: false })).toThrow(message);
  });

  it("takes the widest private ranges", () => {
    expect(() => addressReader(["10.0.0.0/8", "fc00::/7", "::1", "127.0.0.1/32"])).not.toThrow();
  });
});

describe.each([true, false])("over HTTP, lightweight: %s", (lightweight) => {
  let server: Server;
  afterEach(() => new Promise((resolve) => server.close(resolve)));

  const app = micro();
  app.use((request, ctx, next) => {
    ctx.state.middleware = ctx.clientAddress;
    return next();
  });
  app.get("/", (request, ctx) => ({
    middleware: ctx.state.middleware,
    handler: ctx.clientAddress,
    request: clientAddress(request),
    copy: clientAddress(request.clone()) ?? null,
  }));

  async function get(listen: object, headers: Record<string, string | Array<string>> = {}) {
    return new Promise((resolve, reject) => {
      httpRequest({ ...listen, headers, agent: false }, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk)).on("end", () => resolve(JSON.parse(body)));
      })
        .on("error", reject)
        .end();
    });
  }
  const seen = (address: string) => ({
    middleware: address,
    handler: address,
    request: address,
    copy: null,
  });
  const at = (): object => ({ host: "127.0.0.1", port: (server.address() as AddressInfo).port });

  it("is there for a link-local peer, with a list of proxies too", async () => {
    server = await serve(app, {
      port: 0,
      lightweight,
      trustProxy: ["10.0.0.0/8"],
      shutdown: false,
    });
    server.prependListener("connection", (socket) =>
      Object.defineProperty(socket, "remoteAddress", { value: "fe80::1%eth0" }),
    );
    expect(await get(at())).toEqual(seen("fe80::1%eth0"));
  });

  it("is the socket's in middleware and handlers", async () => {
    server = await serve(app, { port: 0, lightweight, trustProxy: false, shutdown: false });
    expect(await get(at(), { "x-forwarded-for": "203.0.113.9" })).toEqual(seen("127.0.0.1"));
  });

  it("is the proxy's word with trustProxy, over several headers too", async () => {
    server = await serve(app, { port: 0, lightweight, trustProxy: 1, shutdown: false });
    const headers = { "x-forwarded-for": ["6.6.6.6", "7.7.7.7, 203.0.113.9"] };
    expect(await get(at(), headers)).toEqual(seen("203.0.113.9"));
  });

  it("reads a Unix socket's proxy from toNodeHandler()", async () => {
    // Node's Unix sockets are named pipes on Windows, which have a place of their own.
    const directory = process.platform === "win32" ? "\\\\.\\pipe" : tmpdir();
    const path = join(directory, `micro-${process.pid}-${lightweight}.sock`);
    server = createServer(toNodeHandler(app, { lightweight, trustProxy: 1 }));
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject).listen(path, resolve);
    });
    expect(await get({ socketPath: path }, { "x-forwarded-for": "203.0.113.9" })).toEqual(
      seen("203.0.113.9"),
    );
  });
});

it("is undefined for a request no adapter made", async () => {
  const app = micro().get("/", (request, ctx) => ({ none: ctx.clientAddress === undefined }));
  const headers = { "x-forwarded-for": "203.0.113.9", "cf-connecting-ip": "203.0.113.9" };
  const response = await app.handler(new Request("https://example.test/", { headers }));
  expect(await response.json()).toEqual({ none: true });
});
