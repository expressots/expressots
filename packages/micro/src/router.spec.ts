import { compilePath, matchPath, RouteIndex, suggestRoutes } from "./router";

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
    const literals = ["api", "API", "users", "v1", "a.b", "caf%C3%A9", "x-y", "me"];
    const requestSegments = [
      "api",
      "Api",
      "users",
      "USERS",
      "v1",
      "a.b",
      "axb",
      "caf%c3%a9",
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
    index.addMiddleware(0);
    index.addRoute(1, "GET", "/a");
    index.addMiddleware(2);
    index.addRoute(3, "GET", "/b/:id");
    index.addRoute(4, "POST", "/a");
    expect(index.candidates("GET", "/a")).toEqual([0, 1, 2]);
    expect(index.candidates("HEAD", "/b/1")).toEqual([0, 2, 3]);
    expect(index.candidates("POST", "/A/")).toEqual([0, 2, 4]);
    expect(index.candidates("OPTIONS", "/a")).toEqual([0, 2]);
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
      'Route "/users/:id:": ":id:" has a ":" that does not start a parameter name.',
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
