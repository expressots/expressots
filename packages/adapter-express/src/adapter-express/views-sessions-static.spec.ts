// Views, sessions and static files of a v4 application, over HTTP, against
// the BUILT packages. The view engines and session packages are optional and
// not installed here, so the application's folder gets small ones.

import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";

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
      // A Keygrip, which has its list inside.
      if (!Array.isArray(keys)) keys = keys.list;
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
  // As express-session does: without its own secret, that of cookie-parser.
  put("node_modules/express-session/index.js", \`
    module.exports = ({ secret }) => (req, res, next) => {
      if (!secret && !req.secret) return next(new Error("secret option required for sessions"));
      req.session = { n: [secret ?? req.secret].flat()[0] };
      next();
    };
  \`);
  // Core, which the folder only links to, finds them there as an installed one does.
  process.env.NODE_PATH = path.resolve("node_modules");
  require("node:module").Module._initPaths();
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

it("the view debugger lists and previews the views of every folder, and nothing else", () => {
  const { list, preview, other } = answersOf(
    `await run((m) => m.render({ engine: "ejs", viewsDir: ["views", "shared"], watch: false }),
      async (get) => {
        results.list = await get("/__views");
        results.preview = await get("/__views/preview/users/profile");
        results.other = await get("/__views/preview/..%2Fnote");
      });`,
    { NODE_ENV: "development" },
  );
  expect(list.status).toBe(200);
  const names = JSON.parse(list.body).views.map((file: string) => file.replace(/\\/g, "/"));
  expect(names.sort()).toEqual(["shared/footer.ejs", "views/home.ejs", "views/users/profile.ejs"]);
  expect(preview.status).toBe(200);
  expect(preview.body).toContain("profile");
  expect(other.status).toBe(500);
});

it("the view debugger that nothing asked for answers only requests made on this machine", () => {
  const run = (env: string, debug?: boolean, after = "") =>
    answersOf(
      `if (process.env.NODE_ENV === "") delete process.env.NODE_ENV;
      await run(async (m) => {
        await m.render({ engine: "ejs", viewsDir: "views", watch: false, debug: ${debug} });
        ${after}
      }, async (get) => {
        for (const path of ["", "/preview/home", "/info/home", "/metrics"])
          results[path] = [
            (await get("/__views" + path)).status,
            (await get("/__views" + path, { host: "app.example.com" })).status,
            (await get("/__views" + path, { "x-forwarded-for": "192.0.2.1" })).status,
          ];
      });`,
      { NODE_ENV: env },
    );
  const routes = ["", "/preview/home", "/info/home", "/metrics"];
  const each = (statuses: Array<number>) =>
    Object.fromEntries(routes.map((route) => [route, statuses]));

  expect(run("")).toEqual(each([200, 404, 404]));
  expect(run("staging")).toEqual(each([200, 404, 404]));
  // Asked for: as before, for every caller.
  expect(run("development")).toEqual(each([200, 200, 200]));
  expect(run("", true)).toEqual(each([200, 200, 200]));
  expect(run("", undefined, "await m.getRenderService().enableViewDebugger();")).toEqual(
    each([200, 200, 200]),
  );
  expect(run("", false)).toEqual(each([404, 404, 404]));
}, 60_000);

it("render() finds views as before, in every folder of a list", () => {
  const results = answersOf(`
    const ask = (key: string, viewsDir: any) =>
      run((m) => m.render({ engine: "ejs", viewsDir, watch: false }), async (get) => {
        results[key] = [];
        for (const view of ["home", "users/profile", "../note", "../shared/footer"])
          results[key].push((await get("/render?view=" + view)).body);
      });
    await ask("one", "views");
    await ask("list", ["views", "shared"]);
    await run((m) => m.render({ engine: "ejs", viewsDir: ["views", "shared"], watch: false }),
      async (get) => { results.footer = (await get("/render?view=footer")).body; });
  `);

  expect(results.one).toEqual(["home", "profile", "note", "footer"]);
  expect(results.list).toEqual(["home", "profile", "note", "footer"]);
  expect(results.footer).toBe("footer");
});

it("session() keeps sessions when a secret is added, and does not start without one", () => {
  const results = answersOf(`
    let cookie = "";
    const count = (secret: any, keys?: any) =>
      run((m) => m.session({ type: "cookie", secret, keys }), async (get) => {
        const answer = await get("/count", { cookie });
        cookie = String(answer.headers["set-cookie"]);
        (results.counts ??= []).push(Number(answer.body));
      });
    await count("old");
    await count(["new", "old"]);
    await count(["new", process.env.NOT_SET]);
    await count(undefined, new (class Keygrip { list = ["new"]; })());
    results.refused = [];
    for (const config of [{ type: "cookie", secret: "" }, { type: "cookie" }, { type: "store", secret: " " }]) {
      await run((m) => m.session(config), async () => {}).catch(
        (error) => results.refused.push([error.code, error.message]));
    }
    const store = async (parser: boolean) => {
      await run((m) => {
        if (parser) m.add((req: any, res: any, next: any) => { req.secret = "parser"; next(); });
        m.session({ type: "store" });
      }, async (get) => {
        const answer = await get("/count");
        (results.store ??= []).push([answer.status, answer.status === 200 && answer.body]);
      });
    };
    await store(true);
    await store(false);
  `);

  expect(results.counts).toEqual([1, 2, 3, 4]);
  expect(results.refused).toEqual([
    ["EXP4023", expect.stringContaining("`secret` is empty")],
    ["EXP4023", expect.stringContaining("`secret` is missing")],
    ["EXP4023", expect.stringContaining("`secret` is empty")],
  ]);
  expect(results.store).toEqual([
    [200, '"parser"'],
    [500, false],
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

it("static() leaves out a header that cannot be sent, and answers on after an error", () => {
  const results = answersOf(`
    await run((m) => m.static({ path: "public", headers: {
      "X-One": process.env.NOT_SET as any, "X-Two": "a\\nb", Trailer: "X-One", "X-Three": "3",
    } }), async (get) => {
      const { status, headers } = await get("/a.txt");
      results.sent = [status, headers["x-one"], headers["x-two"], headers.trailer, headers["x-three"]];
    });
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

  expect(results.sent).toEqual([200, null, null, null, "3"]);
  expect(results.failed).toBe("ECONNRESET");
  expect(results.next).toBe(200);
  expect(results.promise).toBe("ECONNRESET");
  expect(results.afterPromise).toBe(200);
});
