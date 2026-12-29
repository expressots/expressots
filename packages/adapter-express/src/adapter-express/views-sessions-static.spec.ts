// Views, sessions and static files of a v4 application, over HTTP, against
// the BUILT packages. The view engines and session packages are optional and
// not installed here, so the application's folder gets small ones.

import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";

// Above the 60 s that runApplication() gives a process: some tests start two.
jest.setTimeout(150_000);

/**
 * The application writes its own folder and its optional packages, then starts
 * once for each case and records what it answers.
 */
const PROLOGUE = `
  const fs = require("node:fs");
  const http = require("node:http");
  const path = require("node:path");
  const put = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  put("node_modules/ejs/index.js", \`
    const fs = require("node:fs");
    exports.renderFile = (file, data, options, done) =>
      (done ?? options)(null, fs.readFileSync(file, "utf8"));
    exports.compile = (text) => () => text;
    exports.render = (text) => text;
  \`);
  // As cookie-session does: the first key signs, every key is accepted.
  put("node_modules/cookie-session/index.js", \`
    const { createHmac } = require("node:crypto");
    module.exports = ({ name, keys }) => {
      const sign = (key, value) => createHmac("sha256", key).update(value).digest("hex");
      return (req, res, next) => {
        const [, value, signature] =
          new RegExp(name + "=(\\\\\\\\d+)\\\\\\\\.(\\\\\\\\w+)").exec(req.headers.cookie ?? "") ?? [];
        const known = keys.some((key) => value && sign(key, value) === signature);
        const n = (known ? Number(value) : 0) + 1;
        req.session = { n };
        res.setHeader("Set-Cookie", name + "=" + n + "." + sign(keys[0], String(n)));
        next();
      };
    };
  \`);
  put("views/home.ejs", "home");
  put("views/users/profile.ejs", "profile");
  put("shared/footer.ejs", "footer");
  put("note.ejs", "note");
  put("public/a.txt", "hello");
  put("public/index.html", "page");

  import { AppExpress, controller, Get } from "@expressots/adapter-express";
  import { bootstrap, CreateModule } from "@expressots/core";

  let middleware: any;
  @controller("/")
  class HomeController {
    @Get("/render") async render(req: any, res: any) {
      const answer = await middleware.getRenderService().render(req.query.view, {})
        .catch((error: Error) => error.message);
      res.type("text").send(answer);
    }
    @Get("/count") count(req: any, res: any) { res.json(req.session.n); }
  }

  const results: any = {};
  type Get = (path: string, headers?: object) =>
    Promise<{ status: number; headers: any; body: string }>;

  async function run(configure: (middleware: any) => any, use: (get: Get) => Promise<void>) {
    class App extends AppExpress {
      modules = this.configContainer([CreateModule([HomeController])]);
      globalConfiguration() {}
      async configureServices() { middleware = this.Middleware; await configure(middleware); }
      async postServerInitialization() {}
      async serverShutdown() {}
    }
    const app: any = await bootstrap(App, { port: 0 } as any);
    const server = await app.getHttpServer();
    if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address();
    await use((path, headers = {}) => new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port, path, headers, agent: false }, (res: any) => {
        let body = "";
        res.on("data", (chunk: any) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
      }).on("error", reject);
    }));
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
`;

const EPILOGUE = `
  main().then(
    () => { fs.writeFileSync("results.json", JSON.stringify(results)); process.exit(0); },
    (error) => { console.error(error); process.exit(1); },
  );
`;

function answersOf(main: string, env: Record<string, string> = {}): Record<string, any> {
  const source = `${PROLOGUE}\nasync function main() {${main}}\n${EPILOGUE}`;
  const run = runApplication({
    files: { "main.js": compileApplication(source, ts.ModuleKind.CommonJS) },
    command: ["main.js"],
    env,
  });
  if (run.status !== 0) throw new Error(run.stdout + run.stderr);
  return run.results as Record<string, any>;
}

describe("the view debugger", () => {
  const ASK = `
    await run((m) => m.render({ engine: "ejs", viewsDir: ["views", "shared"], watch: false }),
      async (get) => { results.list = await get("/__views"); });
  `;

  it.each([[""], ["test"], ["production"]])("is off with NODE_ENV '%s'", (NODE_ENV) => {
    expect(answersOf(ASK, { NODE_ENV }).list.status).toBe(404);
  });

  it("answers this machine by a local name, after the application's middleware", () => {
    const { list, ...rest } = answersOf(
      `${ASK}
      await run((m) => {
        m.add((req: any, res: any, next: any) =>
          req.headers.authorization ? next() : res.status(401).send("sign in"));
        return m.render({ engine: "ejs", watch: false });
      }, async (get) => {
        const authorization = "Bearer t";
        results.checked = (await get("/__views")).status;
        results.preview = await get("/__views/preview/users/profile", { authorization });
        results.otherName = (await get("/__views", { authorization, host: "app.example.com" })).status;
        results.relayed =
          (await get("/__views", { authorization, "x-forwarded-for": "127.0.0.1" })).status;
      });`,
      { NODE_ENV: "development" },
    );

    expect(list.status).toBe(200);
    const answer = JSON.parse(list.body);
    expect(answer.views.sort()).toEqual(["footer.ejs", "home.ejs", "users/profile.ejs"]);
    expect(answer.config).toEqual({ engine: "ejs", viewsDir: ["views", "shared"] });

    expect(rest.preview.status).toBe(200);
    expect(rest.preview.body).toContain("profile");
    expect(rest).toMatchObject({ checked: 401, otherName: 404, relayed: 404 });
  });
});

it("render() finds views in viewsDir and nowhere else", () => {
  const results = answersOf(`
    const ask = (key: string, viewsDir: any) =>
      run((m) => m.render({ engine: "ejs", viewsDir, watch: false }), async (get) => {
        results[key] = [];
        for (const view of ["home", "users/profile", "../note", "../shared/footer"])
          results[key].push((await get("/render?view=" + view)).body);
      });
    await ask("one", "views");
    await ask("list", ["views", "shared"]);
  `);
  const outside = expect.stringContaining("is outside viewsDir");

  expect(results.one).toEqual(["home", "profile", outside, outside]);
  expect(results.list).toEqual(["home", "profile", outside, "footer"]);
});

it("session() keeps sessions when a secret is added, and starts with none missing", () => {
  const results = answersOf(`
    let cookie = "";
    const count = (secret: any) =>
      run((m) => m.session({ type: "cookie", secret }), async (get) => {
        const answer = await get("/count", { cookie });
        cookie = String(answer.headers["set-cookie"]);
        (results.counts ??= []).push(Number(answer.body));
      });
    await count("old");
    await count(["new", "old"]);
    await count("new");
    results.refused = [];
    for (const config of [{ type: "cookie", secret: "" }, { type: "store" }]) {
      await run((m) => m.session(config), async () => {}).catch(
        (error) => results.refused.push([error.code, error.message]));
    }
  `);

  expect(results.counts).toEqual([1, 2, 3]);
  expect(results.refused).toEqual([
    ["EXP4023", expect.stringContaining("`secret` is empty")],
    ["EXP4023", expect.stringContaining("`secret` is missing")],
  ]);
});

it("static() sends `headers` and `cacheControl`", () => {
  const results = answersOf(`
    await run((m) => m.static({
      path: "public", spa: true, cacheControl: "public, max-age=60", headers: { "X-One": "1" },
    }), async (get) => {
      for (const path of ["/a.txt", "/some/page"]) {
        const { status, body, headers } = await get(path);
        results[path] = [status, body, headers["cache-control"], headers["x-one"]];
      }
    });
  `);

  expect(results).toEqual({
    "/a.txt": [200, "hello", "public, max-age=60", "1"],
    "/some/page": [200, "page", "public, max-age=0", "1"],
  });
});

it("static() names a header that cannot be sent at the start, and answers on after an error", () => {
  const results = answersOf(`
    results.refused = [];
    for (const headers of [
      { "X-One": process.env.NOT_SET }, { "X-One": "a\\nb" }, { Trailer: "X-One" },
    ]) {
      await run((m) => m.static({ path: "public", headers }), async (get) => { await get("/a.txt"); })
        .catch((error) => results.refused.push([error.code, error.message]));
    }
    await run((m) => m.static({ path: "public", options: { setHeaders: (_res: any, file: string) => {
      if (file.endsWith("a.txt")) throw new Error("own");
    } } }), async (get) => {
      results.failed = await get("/a.txt").then((answer) => answer.status, (error) => error.code);
      results.next = (await get("/index.html")).status;
    });
    await run((m) => m.static({ path: "public", options: { setHeaders: (async (_res: any, file: string) => {
      if (file.endsWith("a.txt")) throw undefined;
    }) as any } }), async (get) => {
      results.promise = await get("/a.txt").then((answer) => answer.status, (error) => error.code);
      results.afterPromise = (await get("/index.html")).status;
    });
  `);

  expect(results.refused).toEqual([
    ["EXP4006", expect.stringMatching(/"X-One" in `headers`[^]*Why:[^]*Fix:/)],
    ["EXP4006", expect.stringContaining('"X-One"')],
    ["EXP4006", expect.stringContaining('"Trailer"')],
  ]);
  expect(results.failed).toBe("ECONNRESET");
  expect(results.next).toBe(200);
  expect(results.promise).toBe("ECONNRESET");
  expect(results.afterPromise).toBe(200);
});

it("the page of SPA mode leaves /__views to the view debugger while that is on", () => {
  const ask = (NODE_ENV: string): Record<string, any> =>
    answersOf(
      `await run((m) => {
        m.static({ path: "public", spa: true });
        return m.render({ engine: "ejs", watch: false });
      }, async (get) => {
        for (const path of ["/__views", "/__viewsold", "/some/page"])
          results[path] = (await get(path)).body;
        results.otherSite =
          (await get("/__views", { "sec-fetch-site": "cross-site" })).status;
      });`,
      { NODE_ENV },
    );

  const on = ask("development");
  expect(JSON.parse(on["/__views"]).activeEngine).toBe("ejs");
  expect(on).toMatchObject({ "/__viewsold": "page", "/some/page": "page", otherSite: 404 });
  expect(ask("production")["/__views"]).toBe("page");
});
