// `res.render()` in a handler that does not wait for it, `@Render()` and
// React's streams, over HTTP, against the BUILT packages. Handlebars and React
// are the real ones. `hbs`, which gives Handlebars to Express, and EJS are not
// installed here: small ones call back when the real ones do, `hbs` after it
// has read the file and EJS at once.

import * as fs from "node:fs";
import * as path from "node:path";
import * as ts from "typescript";
import {
  compileApplication,
  defaultInstalled,
  packageRoot,
  runApplication,
} from "../../test/support/run-application";

// Above the 60 s that runApplication() gives a process.
jest.setTimeout(90_000);

/** The application's folder: its engines and its views. */
const FOLDER = `
  const fs = require("node:fs");
  const path = require("node:path");
  const put = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  put("node_modules/hbs/index.js", \`
    const fs = require("node:fs");
    const handlebars = require("handlebars");
    exports.handlebars = handlebars;
    exports.registerPartials = () => {};
    exports.registerHelper = (name, fn) => handlebars.registerHelper(name, fn);
    exports.__express = (file, options, done) =>
      fs.readFile(file, "utf8", (error, text) => {
        if (error) return done(error);
        let html;
        try { html = handlebars.compile(text)(options); } catch (failure) { return done(failure); }
        done(null, html);
      });
  \`);
  put("node_modules/ejs/index.js", \`
    const fs = require("node:fs");
    exports.compile = (text) => (data) => {
      if (text.includes("throw")) throw new Error("the view failed");
      return text.replace("<%= name %>", data.name);
    };
    exports.__express = (file, data, done) => {
      try { done(null, exports.compile(fs.readFileSync(file, "utf8"))(data)); }
      catch (error) { done(error); }
    };
  \`);
  put("views/hello.hbs", "<p>{{name}}</p>");
  put("views/broken.hbs", "{{#if}}");
  put("views/hello.ejs", "<p><%= name %></p>");
  put("views/broken.ejs", "throw");
  put("views/pages/hello.js", \`
    const { createElement } = require("react");
    module.exports = (props) => createElement("p", { title: Object.keys(props).join() }, props.name);
  \`);
  put("views/broken.js", "module.exports = () => { throw new Error('the view failed'); };");
  put("views/partly.js", \`
    const { createElement, Suspense } = require("react");
    const Fails = () => { throw new Error("a part failed"); };
    module.exports = () => createElement("main", null, "whole",
      createElement(Suspense, { fallback: "waiting" }, createElement(Fails)));
  \`);
`;

const APPLICATION = `
  import { AppExpress, controller, Get, Post, Render }
    from "@expressots/adapter-express";
  import { bootstrap, CreateModule, Logger, UseInterceptors } from "@expressots/core";

  const results: any = { crashes: [], handled: [], logged: [], answers: {} };
  for (const level of ["warn", "error"] as const) {
    (Logger.prototype as any)[level] = (message: string) => { results.logged.push(message); };
  }
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  let middleware: any;
  let after: Array<string> = [];

  class Around {
    async intercept(context: any, next: any) {
      const result = await next.handle();
      after.push("sent: " + context.getResponse().headersSent);
      return result;
    }
  }

  @controller("/")
  class ViewController {
    @Get("/plain") plain(req: any, res: any) { res.render("hello", { name: "Ada" }); }
    @Get("/async") async waits(req: any, res: any) { res.render("hello", { name: "Ada" }); }
    @Get("/slow") async slow(req: any, res: any) { res.render("hello", { name: "Ada" }); await pause(60); }
    @Get("/value") value(req: any, res: any) { res.render("hello", { name: "Ada" }); return { a: 1 }; }
    @Post("/post") post(req: any, res: any) { res.render("hello", { name: "Ada" }); }
    @Get("/callback") async callback(req: any, res: any) {
      const html = await new Promise((resolve, reject) =>
        res.render("hello", { name: "Ada" }, (error: any, page: any) => error ? reject(error) : resolve(page)));
      res.send("mine: " + html);
    }
    @Get("/callback-error") async callbackError(req: any, res: any) {
      await new Promise<void>((resolve) =>
        res.render("missing", (error: any) => { res.status(418).send("mine"); resolve(); }));
    }
    @Get("/missing") missing(req: any, res: any) { res.render("missing"); }
    @Get("/missing-slow") async missingSlow(req: any, res: any) { res.render("missing"); await pause(60); }
    @Get("/broken") broken(req: any, res: any) { res.render("broken"); }
    @Get("/throws") throws(req: any, res: any) {
      res.render("hello", { name: "Ada" });
      throw new Error("the handler failed");
    }
    @Get("/twice") twice(req: any, res: any) { res.render("hello", { name: "Ada" }); res.send("first"); }
    @Get("/too-late") tooLate(req: any, res: any) {
      setTimeout(() => res.render("hello", { name: "Ada" }), 30);
    }
    @Get("/gone") gone(req: any, res: any) { res.destroy(); res.render("hello", { name: "Ada" }); }
    @Get("/around") @UseInterceptors(Around as any)
    around(req: any, res: any) { res.render("hello", { name: "Ada" }); }
    @Get("/nothing") nothing() {}
    @Get("/decorated") @Render("hello") decorated() { return { name: "Ada" }; }
    @Get("/decorated-missing") @Render("missing") decoratedMissing() { return {}; }
    @Get("/decorated-broken") @Render("broken") decoratedBroken() { return {}; }
    @Get("/decorated-redirect") @Render("hello") redirect(req: any, res: any) { res.redirect("/plain"); }
    @Get("/stream") stream(req: any, res: any) {
      middleware.getRenderService().renderStream(req.query.view, { name: "Ada" }).pipe(res);
      return new Promise((resolve) => res.on("close", resolve));
    }
  }

  async function serve(engine: string, use: (get: any) => Promise<void>) {
    // What would have ended the process.
    process.on("uncaughtException", (error) => results.crashes.push(error.message));
    process.on("unhandledRejection", (error: any) => results.crashes.push(error.message));
    class App extends AppExpress {
      modules = this.configContainer([CreateModule([ViewController])]);
      globalConfiguration() {}
      async configureServices() {
        middleware = this.Middleware;
        middleware.add((req: any, res: any, next: any) => { res.locals.secret = "s"; next(); });
        await middleware.render({ engine, watch: false, debug: false, ssr: { hydrate: true } });
        middleware.setErrorHandler({ errorHandler: (error: any, req: any, res: any, next: any) => {
          results.handled.push(req.path);
          if (res.headersSent) return next(error);
          res.status(error.statusCode ?? 500).send("handled");
        } });
      }
      async postServerInitialization() {}
      async serverShutdown() {}
    }
    const app: any = await bootstrap(App, { port: 0 } as any);
    const server = await app.getHttpServer();
    if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
    await use(async (target: string, method = "GET") => {
      try {
        const answer = await fetch("http://127.0.0.1:" + server.address().port + target,
          { method, redirect: "manual", signal: AbortSignal.timeout(3000) });
        results.answers[target] = [answer.status, await answer.text()];
      } catch (error: any) {
        results.answers[target] = [0, error.name === "TimeoutError" ? "no answer" : "closed"];
      }
      await pause(60);
    });
    server.closeAllConnections();
  }
  const finish = () => {
    results.after = after;
    fs.writeFileSync("results.json", JSON.stringify(results));
    process.exit(0);
  };
`;

interface Results {
  crashes: Array<string>;
  handled: Array<string>;
  logged: Array<string>;
  after: Array<string>;
  answers: Record<string, [number, string]>;
}

// Express, linked from this repository, looks for an engine beside itself. An
// installation puts the engine there, and here this variable does.
const NODE_PATH = "node_modules";
const installed = [...defaultInstalled, "handlebars", "react", "react-dom"];

function answersOf(engine: string, targets: Array<string>, NODE_ENV: string): Results {
  const source = `${FOLDER}${APPLICATION}
    serve("${engine}", async (get) => {
      for (const target of ${JSON.stringify(targets)}) await get(target, target === "/post" ? "POST" : "GET");
    }).then(finish, (error) => { console.error(error); process.exit(1); });`;
  const run = runApplication({
    files: { "main.js": compileApplication(source, ts.ModuleKind.CommonJS) },
    command: ["main.js"],
    env: { NODE_ENV, NODE_PATH },
    installed,
  });
  if (run.status !== 0 || !run.results) throw new Error(run.stdout + run.stderr);
  return run.results as Results;
}

const ENVIRONMENTS = ["production", "development"];
const PAGE = [200, "<p>Ada</p>"];

describe.each(["hbs", "ejs"])("res.render() without waiting, with %s", (engine) => {
  describe.each(ENVIRONMENTS)("in %s", (environment) => {
    it("is the answer", () => {
      const targets = ["/plain", "/async", "/slow", "/value", "/post", "/around"];
      const { answers, ...rest } = answersOf(engine, [...targets, "/nothing"], environment);

      expect(answers).toEqual({
        ...Object.fromEntries(targets.map((target) => [target, PAGE])),
        "/post": [201, "<p>Ada</p>"],
        "/nothing": [404, "handled"],
      });
      expect(rest).toMatchObject({ crashes: [], handled: ["/nothing"], after: ["sent: true"] });
    });

    it("gives an error of the view to the error handling once", () => {
      const targets = ["/missing", "/missing-slow", "/broken", "/throws"];
      targets.push("/decorated-missing", "/decorated-broken");
      const { answers, crashes, handled } = answersOf(engine, targets, environment);

      expect(answers).toEqual(
        Object.fromEntries(targets.map((target) => [target, [500, "handled"]])),
      );
      expect({ crashes, handled }).toEqual({ crashes: [], handled: targets });
    });

    it("leaves callbacks and @Render() as they are, and ends nothing when it is late", () => {
      const { answers, crashes, handled, logged } = answersOf(
        engine,
        [
          "/callback",
          "/callback-error",
          "/decorated",
          "/decorated-redirect",
          "/twice",
          "/too-late",
          "/gone",
        ],
        environment,
      );

      expect(answers).toEqual({
        "/callback": [200, "mine: <p>Ada</p>"],
        "/callback-error": [418, "mine"],
        "/decorated": PAGE,
        "/decorated-redirect": [302, "Found. Redirecting to /plain"],
        "/twice": [200, "first"],
        "/too-late": [404, "handled"],
        "/gone": [0, "closed"],
      });
      expect({ crashes, handled }).toEqual({ crashes: [], handled: ["/too-late"] });
      expect(logged.filter((line) => String(line).includes('view "hello"'))).toHaveLength(2);
    });
  });
});

describe.each(ENVIRONMENTS)("React in %s", (environment) => {
  it("renders with @Render() and res.render(), and gives a view its data only", () => {
    const targets = ["/decorated", "/plain", "/broken", "/missing"];
    const { answers, crashes, handled } = answersOf("react", targets, environment);

    for (const target of ["/decorated", "/plain"]) {
      expect(answers[target][0]).toBe(200);
      expect(answers[target][1]).toContain('<p title="name">Ada</p>');
      expect(answers[target][1]).toContain('__INITIAL_DATA__ = {"name":"Ada"};');
    }
    expect({ crashes, handled }).toEqual({ crashes: [], handled: ["/broken", "/missing"] });
  });

  it("streams a view, and closes the answer when it fails", () => {
    const targets = ["/stream?view=hello", "/stream?view=partly", "/stream?view=broken"];
    const { answers, crashes } = answersOf("react", targets, environment);

    expect(crashes).toEqual([]);
    expect(answers["/stream?view=hello"]).toEqual([200, '<p title="name">Ada</p>']);
    expect(answers["/stream?view=partly"][1]).toContain("whole");
    expect(answers["/stream?view=broken"]).toEqual([0, "closed"]);
  });
});

describe("under Jest, without --experimental-vm-modules", () => {
  it.each([
    ["hbs", "<p>Ada</p>"],
    ["ejs", "<p>Ada</p>"],
    ["react", '<p title="name">Ada</p>'],
  ])("an application renders with %s", (engine, expected) => {
    const source = `${FOLDER}${APPLICATION}
      it("renders", async () => {
        await serve("${engine}", (get) => get("/plain"));
        // Loads the presets, the detection, and each feature.
        const service = middleware.getRenderService();
        await service.enableHotReload();
        await service.enableViewDebugger();
        await service.enableTypeGeneration();
        await service.configure("development");
        fs.writeFileSync("results.json", JSON.stringify(results));
      });`;
    const run = runApplication({
      files: {
        "main.spec.js": compileApplication(source, ts.ModuleKind.CommonJS),
        // The files are compiled. The packages are links to this repository, out
        // of `node_modules`, and Jest would transform all they load, each time.
        "package.json": '{ "jest": { "transform": {} } }',
      },
      command: [
        path.join(fs.realpathSync(path.join(packageRoot, "node_modules/jest")), "bin/jest.js"),
        "--forceExit",
      ],
      env: { NODE_ENV: "test", NODE_OPTIONS: "", NODE_PATH },
      installed,
    });

    if (!run.results) throw new Error(run.stdout + run.stderr);
    const [status, body] = (run.results as Results).answers["/plain"];
    expect({ status, body }).toEqual({ status: 200, body: expect.stringContaining(expected) });
  });
});

it("an ES module application renders, with every feature that is loaded when asked for", () => {
  const source = `
    import { createRequire } from "node:module";
    const require = createRequire(import.meta.url);
    ${FOLDER}
    const { RenderService } = await import("@expressots/core");
    const express = require(require.resolve("express", {
      paths: [fs.realpathSync("node_modules/@expressots/adapter-express")],
    }));
    const service = new RenderService(express());
    await service.configure("development");
    await service.enableTypeGeneration();
    put("results.json", JSON.stringify(await service.render("hello", { name: "Ada" })));
    process.exit(0);`;
  const run = runApplication({
    files: { "main.mjs": compileApplication(source, ts.ModuleKind.ESNext) },
    command: ["main.mjs"],
    env: { NODE_ENV: "development" },
    installed,
  });
  if (run.status !== 0 || !run.results) throw new Error(run.stdout + run.stderr);
  expect(run.results).toBe("<p>Ada</p>");
});
