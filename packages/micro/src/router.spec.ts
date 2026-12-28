import { compilePath, encodePath, matchPath, RouteIndex, suggestRoutes } from "./router";

/** A small seeded generator, so a failure names a case that comes back. */
function random(seed: number): () => number {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

describe("the route index", () => {
  it("picks the route a scan of every route picks, for any table and path", () => {
    const next = random(42);
    const pick = <T>(items: Array<T>): T => items[Math.floor(next() * items.length)];
    const literals = ["api", "API", "users", "v1", "a.b", "caf%C3%A9", "café", "a b", "x-y", "me"];
    const requestSegments = [
      "api",
      "Api",
      "users",
      "USERS",
      "v1",
      "a.b",
      "axb",
      "caf%c3%a9",
      "CAF%C3%A9",
      "caf%C3%89",
      "a%20b",
      "me",
      "7",
      "x-y",
      "",
    ];
    const methods = ["GET", "POST", "DELETE"];

    for (let table = 0; table < 300; table++) {
      const index = new RouteIndex();
      const routes: Array<{ method: string; compiled: ReturnType<typeof compilePath> }> = [];
      const count = 1 + Math.floor(next() * 25);
      for (let r = 0; r < count; r++) {
        const depth = 1 + Math.floor(next() * 3);
        const segments: Array<string> = [];
        for (let d = 0; d < depth; d++) {
          const roll = next();
          if (roll < 0.6) segments.push(pick(literals));
          else if (roll < 0.85) segments.push(`:p${d}`);
          else if (roll < 0.95) segments.push(`v:p${d}`);
          else {
            segments.push(`*rest`);
            break;
          }
        }
        const compiled = compilePath("/" + segments.join("/"));
        const method = pick(methods);
        routes.push({ method, compiled });
        index.addRoute(r, method, compiled.path);
      }

      for (let request = 0; request < 40; request++) {
        const depth = Math.floor(next() * 4);
        const segments: Array<string> = [];
        for (let d = 0; d < depth; d++) segments.push(pick(requestSegments));
        const pathname = "/" + segments.join("/") + (next() < 0.2 ? "/" : "");
        const method = pick([...methods, "HEAD", "OPTIONS"]);
        const wanted = method === "HEAD" ? "GET" : method;

        const scanned = routes.findIndex(
          (route) => route.method === wanted && matchPath(route.compiled, pathname) !== undefined,
        );
        const indexed =
          index
            .candidates(method, pathname)
            .find((at) => matchPath(routes[at].compiled, pathname) !== undefined) ?? -1;
        if (indexed !== scanned) {
          throw new Error(
            `table ${table}: ${method} ${pathname} -> index ${indexed}, scan ${scanned}; ` +
              routes.map((route) => `${route.method} ${route.compiled.path}`).join(", "),
          );
        }
      }
    }
  });

  it("keeps every middleware layer, in order, among the routes", () => {
    const index = new RouteIndex();
    index.addRoute(0, "", "/");
    index.addRoute(1, "GET", "/a");
    index.addRoute(2, "", "/");
    index.addRoute(3, "GET", "/b/:id");
    index.addRoute(4, "POST", "/a");
    expect(index.candidates("GET", "/a")).toEqual([0, 1, 2]);
    expect(index.candidates("HEAD", "/b/1")).toEqual([0, 2, 3]);
    expect(index.candidates("POST", "/A/")).toEqual([0, 2, 4]);
    expect(index.candidates("OPTIONS", "/a")).toEqual([0, 2]);
  });
});

describe("encodePath()", () => {
  it("encodes each character as the URL parser does, and leaves the rest", () => {
    // Ends or rewrites the path; "^" is encoded by newer runtimes only.
    const others = new Set(["?", "#", "\\", "^", "\t", "\n", "\r"]);
    for (let code = 0; code < 0x11000; code++) {
      if (code >= 0xd800 && code < 0xe000) continue; // half a character
      const letter = String.fromCodePoint(code);
      if (others.has(letter)) continue;
      const written = `/a${letter}b/x`;
      const { pathname } = new URL(`http://host${written}`);
      if (encodePath(written) !== pathname) throw new Error(`U+${code.toString(16)}: ${pathname}`);
      if (encodePath(pathname) !== pathname) throw new Error(`${pathname} is encoded twice`);
    }
  });
});

describe("compilePath()", () => {
  it.each([
    ["/files/:name.:ext", "/files/a.b.txt", { name: "a", ext: "b.txt" }],
    ["/v:major/a+b", "/v2/a+b", { major: "2" }],
    ["/:from-:to", "/1-2", { from: "1", to: "2" }],
    ["/a.b/:id", "/axb/1", undefined],
    ["/x/*rest", "/x/a/b", { rest: "a/b" }],
    ["/:a/:b", "/1+2/caf%C3%A9%2F", { a: "1+2", b: "café/" }],
  ])("matches %s with %s", (path, pathname, params) => {
    expect(matchPath(compilePath(path), pathname)).toEqual(params);
  });

  it("refuses a value that is not valid percent-encoding, naming its parameter", () => {
    expect(() => matchPath(compilePath("/:a/:b"), "/1/2%")).toThrow(
      'The path parameter "b" is not valid percent-encoding.',
    );
  });

  it("refuses a colon that starts no name", () => {
    expect(() => compilePath("/users/:id:")).toThrow(
      'Route "/users/:id:" is no path the router knows.',
    );
  });
});

describe("suggestRoutes()", () => {
  const get = (path: string) => ({ method: "GET", path });

  it("puts the closest first, and routes only below the path last", () => {
    const below = "/a/route/far/longer/than/the/path/asked/for";
    expect(suggestRoutes([get(below), get("/abcd"), get("/ab")], "GET", "/a")).toEqual([
      { method: "GET", path: "/ab", similarity: 67, reason: "Similar route" },
      { method: "GET", path: "/abcd", similarity: 40, reason: "Route starts with this path" },
      { method: "GET", path: below, similarity: 50, reason: "Route starts with this path" },
    ]);
  });

  it("gives three at most, and none that is far", () => {
    const routes = ["/user", "/users", "/userz", "/usera", "/entirely/different"].map(get);
    expect(suggestRoutes(routes, "GET", "/users")).toHaveLength(3);
    expect(suggestRoutes([get("/entirely/different")], "GET", "/users")).toEqual([]);
  });
});

describe("several parameters in one segment", () => {
  const params = (route: string, path: string) => matchPath(compilePath(route), path);

  it.each<[string, string, Record<string, string> | undefined]>([
    ["/:name.:ext", "/a.b.txt", { name: "a", ext: "b.txt" }],
    ["/:name.:ext", "/.env.local", { name: ".env", ext: "local" }],
    ["/:name.:ext", "/..a", { name: ".", ext: "a" }],
    ["/:name.:ext", "/a.", undefined],
    ["/:name.:ext", "/.a", undefined],
    ["/:y-:m-:d", "/2026-12-25", { y: "2026", m: "12", d: "25" }],
    ["/:y-:m-:d", "/2026--12-25", { y: "2026", m: "-12", d: "25" }],
    ["/:y-:m-:d", "/2026-12", undefined],
    ["/:a:b", "/xyz", { a: "x", b: "yz" }],
    ["/:a:b", "/x", undefined],
    ["/:a--:b", "/a---b", { a: "a", b: "-b" }],
    ["/:from(to):to", "/1(to)2(TO)3", { from: "1", to: "2(TO)3" }],
    ["/:w%78:h", "/3%782%781", { w: "3", h: "2x1" }],
    ["/:a-:b.json", "/x-y-z.json.json", { a: "x", b: "y-z.json" }],
    ["/v:major.:minor", "/V1.2", { major: "1", minor: "2" }],
    ["/:a-:b", "/x%2Dy-z", { a: "x-y", b: "z" }],
    ["/:a-:b/:c", "/x-y/z", { a: "x", b: "y", c: "z" }],
  ])("%s reads %s", (route, path, expected) => {
    expect(params(route, path)).toEqual(expected);
  });

  // What the router read before, each parameter as short as it can be.
  it("gives every parameter the shortest value that fits", () => {
    const next = random(7);
    const pick = <T>(items: Array<T>): T => items[Math.floor(next() * items.length)];
    const between = ["", "", "-", ".", "--", "aba", "x", "%2d", "-."];
    const letters = ["a", "b", "A", "x", "X", "-", ".", "%2D", "%2d", "/"];
    let matched = 0;
    for (let index = 0; index < 20_000; index++) {
      const count = 1 + Math.floor(next() * 4);
      const texts = Array.from({ length: count + 1 }, () => pick(between));
      const route = `/${texts
        .map((text, at) => (at < count ? `${text}:${"pqrs"[at]}` : text && `(${text}`))
        .join("")}`;
      const shortest = new RegExp(
        `^${route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:[pqrs]/g, "([^/]+?)")}/?$`,
        "i",
      );
      // A letter after ":p" is part of the name: this route is another one.
      if (/:\w\w/.test(route)) continue;
      const path = `/${Array.from({ length: Math.floor(next() * 12) }, () => pick(letters)).join("")}${pick(["", texts[count] && `(${texts[count]}`])}`;
      const found = shortest.exec(path);
      if (found) matched++;
      expect([route, path, compilePath(route).regex.exec(path)?.slice(1)]).toEqual([
        route,
        path,
        found?.slice(1),
      ]);
    }
    expect(matched).toBeGreaterThan(500);
  });

  it("reads a long segment that does not match in one pass", () => {
    // One extension short of a match. Four times the length may take four times
    // as long; with a second way to read the segment it is sixteen times or
    // more. The shortest of many turns is one in which nothing held it up.
    const compiled = compilePath("/:a-:b-:c-:d.json");
    const shortest = [Infinity, Infinity];
    const paths = [30, 120].map((length) => `/${"-".repeat(length)}`);
    for (let turn = 0; turn < 20; turn++) {
      paths.forEach((path, at) => {
        const start = performance.now();
        for (let again = 0; again < 20; again++) matchPath(compiled, path);
        shortest[at] = Math.min(shortest[at], performance.now() - start);
      });
    }
    for (const path of paths) expect(matchPath(compiled, path)).toBeUndefined();
    expect(shortest[1] / shortest[0]).toBeLessThan(8);
  });
});
