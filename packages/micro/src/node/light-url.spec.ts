import type { IncomingMessage, Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { micro, type MicroApp } from "../micro";
import { serve } from "./index";
import { urlReader } from "./light-url";

/**
 * What the parser says, always, once `Host` and the host in the target hold a
 * name or an address and a port, and nothing else.
 */
function parsed(target: string, host: string | undefined, encrypted: boolean): URL {
  const plain = (name: string): boolean =>
    !/[@\\/?#\s]/.test(name) &&
    /^[^[\]]+$|^\[[^[\]]+\](?::\d*)?$/.test(name) &&
    /^[^:]+(?::\d*)?$/.test(name.replace(/^\[.*\]/, "v6"));
  if (!plain(host ?? "localhost")) throw new TypeError("Invalid URL");
  if (!target.startsWith("/") && !plain(/^https?:\/\/([^/?#\\]*)/i.exec(target)?.[1] ?? "")) {
    throw new TypeError("Invalid URL");
  }
  return target.startsWith("/")
    ? new URL(`${encrypted ? "https" : "http"}://${host ?? "localhost"}${target}`)
    : new URL(target);
}

const request = (url: string, host: string | undefined, encrypted = false): IncomingMessage =>
  ({ url, headers: { host }, socket: { encrypted } }) as unknown as IncomingMessage;

const PARTS = [
  ...["href", "origin", "protocol", "username", "password", "host", "hostname", "port"],
  ...["pathname", "search", "hash"],
] as const;

/** Everything a URL says, or that the parser refused it. */
function reading(make: () => URL): Record<string, unknown> | string {
  let url: URL;
  try {
    url = make();
  } catch (error) {
    return (error as Error).name;
  }
  // The light object's own three first: any other makes the real URL.
  const own = [url.pathname, url.search, url.href];
  const all = Object.fromEntries(PARTS.map((part) => [part, url[part as "href"]]));
  return { own, ...all, query: [...url.searchParams], text: `${url}`, json: JSON.stringify(url) };
}

/** Whether the reader answered without the parser. */
const isLight = (url: URL): boolean => Object.getPrototypeOf(url) !== URL.prototype;

const PIECES = [
  ...["", ".", "..", "...", ".a", "a.", "a..b", "%2e", "%2E", "%2e%2e", ".%2e", "%2E.", "%2ex"],
  ...["a%2eb", "%2f", "%5c", "%5C..", "%", "%zz", "%c3%a9", "%00", "%0a", "%23", "%3f", "%25"],
  ...["a b", "é", "日本", "\u{1f600}", "\\", "\\..", "#", "#/..", ";a=1", ":", "a:b", "@", "u@h"],
  ...['"', "<", ">", "`", "{", "}", "|", "^", "[", "]", "'", "~", "*", "$&+,=", "\t", "\n", "x\t"],
  ...["C:", "C|", "127.0.0.1", "constructor", "__proto__"],
];
const TARGETS = [
  ...["/", "//", "///", "//x", "//x/y", "//evil.test/a", "/a//b", "/a/", "/a//", "/a/b/c"],
  ...PIECES.flatMap((piece) => [
    `/${piece}`,
    `/${piece}/`,
    `/a/${piece}`,
    `/a/${piece}/b`,
    `/a/${piece}?q=1`,
    `/a?${piece}`,
    `/a?q=${piece}&q=2`,
    `/a?q=1/${piece}/b`,
    `/a#${piece}`,
    `/a?q#${piece}`,
  ]),
  // One character at a time: what is encoded differs between path and query.
  ...Array.from({ length: 0x120 }, (_, code) => String.fromCharCode(code)).flatMap((char) => [
    `/a${char}b`,
    `/${char}`,
    `/a?b${char}c`,
    `/a?${char}`,
  ]),
  ...["/a?", "/a??", "/a?b?c", "/?", "/?a=1&a=2", "/a?a=%", "/a?a=+b", "/a?=", "/a?&&", "/?/../x"],
  ...["*", "", "a", "a/b", "?a", "#", "example.com:443", "javascript:alert(1)", "http:", "http://"],
  ...["http://h.test/a/../b", "HTTP://H.test:80/%2e%2e/a?b#c", "https://u:p@h.test/a", "ftp://h/a"],
  ...["http:/a", "http:\\\\h\\a", "http://h.test", "http://[::1]:80/a", "file:///etc/passwd"],
];
const HOSTS = [
  ...[
    undefined,
    "localhost",
    "example.com",
    "example.com:80",
    "example.com:443",
    "example.com:8080",
  ],
  ...[
    "EXAMPLE.com",
    "example.com.",
    ".example.com",
    "a..b",
    "a_b.test",
    "-a.test",
    "a--b.test",
    "*",
  ],
  ...["127.0.0.1", "127.0.0.1:3000", "127.1", "0x7f.1", "0x7f000001", "2130706433", "1.2.3.4.5"],
  ...["256.1.1.1", "01.2.3.4", "1.2.3", "a.1", "a.0x1", "[::1]", "[::1]:3000", "[0:0::1]", "[::1"],
  ...[
    "",
    " ",
    " a.test",
    "a.test ",
    "a b",
    "a\tb",
    "a.test:",
    "a.test:0",
    "a.test:00080",
    "a.test:x",
  ],
  ...[
    "a.test:65535",
    "a.test:65536",
    "a.test:-1",
    ":80",
    "a:b:c",
    "a.test/",
    "a.test/x",
    "a.test/..",
  ],
  ...[
    "a.test?x",
    "a.test?",
    "a.test#x",
    "a.test#",
    "a.test\\x",
    "u@a.test",
    "u:p@a.test",
    "@a.test",
  ],
  ...[
    "a.test@",
    "http://a.test",
    "//a.test",
    "a%2eb",
    "%61.test",
    "a%00b",
    "%",
    "é.test",
    "xn--9ca.test",
  ],
  ...[
    "xn--a",
    "xn--",
    "a^b",
    "a|b",
    "a<b",
    "a[b",
    "日本.test",
    "ａ.test",
    "a\u00adb.test",
    "x".repeat(300),
  ],
];

describe("a request's URL on Node", () => {
  it("is what the URL parser says, for every target and host", () => {
    let light = 0;
    let compared = 0;
    const read = urlReader();
    for (const encrypted of [false, true]) {
      for (const host of HOSTS) {
        // A plain target makes the host known, when it can be.
        for (const target of ["/plain", ...TARGETS]) {
          const got = reading(() => {
            const url = read(request(target, host, encrypted));
            if (isLight(url)) light++;
            return url;
          });
          compared++;
          const wanted = reading(() => parsed(target, host, encrypted));
          // One comparison a million times over is slow in Jest: only a difference is reported.
          if (JSON.stringify(got) !== JSON.stringify(wanted)) {
            expect({ target, host, encrypted, got }).toEqual({
              target,
              host,
              encrypted,
              got: wanted,
            });
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(100_000);
    expect(light).toBeGreaterThan(10_000);
  });

  it("is the parser's for a target it rewrites, two parsers read differently, or a new host", () => {
    const read = urlReader();
    expect(isLight(read(request("/a", "a.test")))).toBe(false);
    expect(isLight(read(request("/a/%c3%a9?b=c%zz", "a.test")))).toBe(true);
    for (const target of [
      "/a/..",
      "/a/%2E%2e/b",
      "/.a",
      "/a\\b",
      "/a#b",
      "/é",
      "/a b",
      "/a?",
      "/a?'",
    ]) {
      expect(isLight(read(request(target, "a.test")))).toBe(false);
    }
    expect(isLight(read(request("/a", "a.test", true)))).toBe(false);
    for (const host of ["b.test:80", "B.test", "u@b.test", "b.test/x", "127.1", ""]) {
      for (let time = 0; time < 2; time++) {
        try {
          expect(isLight(read(request("/a", host)))).toBe(false);
        } catch (error) {
          expect((error as Error).name).toBe("TypeError");
        }
      }
    }
  });

  it("leaves a long target to the parser, which is as fast there", () => {
    const read = urlReader();
    read(request("/a", "a.test"));
    for (const length of [255, 256, 257, 16_000]) {
      const target = "/".padEnd(length, "a");
      const url = read(request(target, "a.test"));
      expect(isLight(url)).toBe(length <= 256);
      expect(url.href).toBe(`http://a.test${target}`);
    }
  });

  it("goes on when more hosts come than it keeps", () => {
    const read = urlReader();
    for (let time = 0; time < 2; time++) {
      for (let host = 0; host < 250; host++) {
        expect(read(request("/a?b=1", `h${host}.test`)).href).toBe(`http://h${host}.test/a?b=1`);
      }
    }
  });

  it("changes and lists as a URL does", () => {
    const read = urlReader();
    read(request("/a", "a.test"));
    const make = (): URL => read(request("/a/b?c=1", "a.test"));
    const real = (): URL => new URL("http://a.test/a/b?c=1");
    for (const change of [
      (url: URL) => (url.pathname = "/x y"),
      (url: URL) => (url.search = "?d='"),
      (url: URL) => (url.href = "https://b.test/z?y#x"),
      (url: URL) => (url.hash = "h"),
      (url: URL) => (url.host = "c.test:81"),
      (url: URL) => url.searchParams.append("c", "2"),
      (url: URL) => url.searchParams.delete("c"),
    ]) {
      const [light, wanted] = [make(), real()];
      expect(isLight(light)).toBe(true);
      change(light);
      change(wanted);
      expect(reading(() => light)).toEqual(reading(() => wanted));
    }
    const url = make();
    expect(() => (url.href = "no url")).toThrow("Invalid URL");
    expect(url).toBeInstanceOf(URL);
    expect(Object.prototype.toString.call(url)).toBe("[object URL]");
    expect(new URL("../d", url).href).toBe("http://a.test/d");
    expect(new Request(url).url).toBe("http://a.test/a/b?c=1");
    const listed = (of: URL): Array<string> => {
      const names: Array<string> = [];
      for (const name in of) names.push(name);
      return names.sort();
    };
    expect(listed(url)).toEqual(listed(real()));
  });

  describe("over a socket", () => {
    let server: Server;
    let app: MicroApp;
    afterEach(() => new Promise((resolve) => server.close(resolve)));

    /** One raw request on a connection of its own: the status line and the body. */
    const raw = (target: string, host: string): Promise<{ status: number; body: string }> =>
      new Promise((resolve, reject) => {
        const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
        let answer = "";
        socket.setEncoding("latin1");
        socket.on("data", (chunk: string) => (answer += chunk));
        socket.on("error", reject);
        socket.on("close", () =>
          resolve({ status: Number(answer.slice(9, 12)), body: answer.split("\r\n\r\n")[1] ?? "" }),
        );
        socket.write(
          `GET ${target} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`,
          "latin1",
        );
      });

    it("answers a malformed Host with 400, before and after a good one", async () => {
      app = micro().get("/a", (incoming, ctx) => ({
        url: incoming.url,
        ctx: ctx.url.href,
        host: ctx.url.hostname,
        query: ctx.query,
      }));
      server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false });
      for (let time = 0; time < 2; time++) {
        const good = await raw("/a?b=1&b=2", "a.test:81");
        expect(good.status).toBe(200);
        expect(JSON.parse(good.body)).toEqual({
          url: "http://a.test:81/a?b=1&b=2",
          ctx: "http://a.test:81/a?b=1&b=2",
          host: "a.test",
          query: { b: ["1", "2"] },
        });
        for (const host of ["a b", "a.test:x", "[::1", "a^b", "256.1.1.1"]) {
          expect(await raw("/a", host)).toEqual({ status: 400, body: "" });
        }
        expect((await raw("/x/../a", "a.test:81")).status).toBe(200);
        expect((await raw("/x\\..\\a", "a.test:81")).status).toBe(200);
        expect((await raw("/x/%2e%2e/a", "a.test:81")).status).toBe(200);
        expect((await raw("//a", "a.test:81")).status).toBe(404);
      }
    });
  });
});
