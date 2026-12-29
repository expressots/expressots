// The optional packages, through the two builds that are published.
//
// Jest compiles the source to CommonJS, where `require` always exists. The ESM
// build has none, so only the build itself shows whether an application with
// `"type": "module"` gets the packages it installed. Needs `pnpm build`.

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { MIDDLEWARE_REGISTRY } from "./middleware-resolver";

// A process gets 120 s; a test ends later, so that one that hangs shows its output.
jest.setTimeout(130_000);

const WORKS = "module.exports = () => function handler() {};";

/** Prints, as its last line, what an application gets from each package. */
const PROGRAM = `
  const loaded = await import(process.argv[2]);
  const core = loaded.default ?? loaded;
  const middleware = {};
  for (const name of Object.keys(core.MIDDLEWARE_REGISTRY))
    middleware[name] = typeof core.middlewareResolver(name);

  const render = {};
  const app = { set() {}, use() {}, engine() {}, locals: {} };
  const service = new core.RenderService(app);
  for (const engine of ["ejs", "pug", "hbs", "react"]) {
    try {
      await service.configure({ engine, viewsDir: process.cwd(), watch: engine === "react", debug: false });
      render[engine] = "ready";
    } catch (error) {
      render[engine] = error.message;
    }
  }
  if (render.react === "ready") render.component = await service.render("hello", {});
  console.log("\\n" + JSON.stringify({ middleware, render }));
`;

describe.each([
  ["ESM", "lib/esm/index.mjs"],
  ["CommonJS", "lib/cjs/index.js"],
])("optional packages in the %s build", (_build, entry) => {
  let folder: string;

  beforeEach(() => {
    folder = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "expressots-optional-")),
    );
    fs.writeFileSync(path.join(folder, "app.mjs"), PROGRAM);
    fs.writeFileSync(
      path.join(folder, "hello.js"),
      "module.exports = () => 'hello';",
    );
  });

  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  function install(name: string, files: Record<string, string>): void {
    const target = path.join(folder, "node_modules", name);
    fs.mkdirSync(target, { recursive: true });
    for (const [file, text] of Object.entries(files))
      fs.writeFileSync(path.join(target, file), text);
  }

  function installEngines(): void {
    install("ejs", { "index.js": "exports.renderFile = () => {};" });
    install("pug", { "index.js": "exports.renderFile = () => {};" });
    install("hbs", {
      "index.js": "exports.__express = exports.registerPartials = () => {};",
    });
    install("react", {
      "index.js": "exports.createElement = (component) => component();",
    });
    install("react-dom", {
      "index.js": "",
      "server.js": "exports.renderToString = (html) => html;",
    });
    install("chokidar", {
      "index.js": "exports.watch = () => ({ on() {}, close() {} });",
    });
  }

  function start(): { middleware: any; render: any; output: string } {
    const child = spawnSync(
      process.execPath,
      ["app.mjs", pathToFileURL(path.resolve(__dirname, "../..", entry)).href],
      {
        cwd: folder,
        encoding: "utf8",
        env: {
          ...process.env,
          NODE_ENV: "development",
          NO_COLOR: "1",
          // The CommonJS build loads from its own folder, where an
          // application's packages are above it and here are not.
          NODE_PATH: path.join(folder, "node_modules"),
        },
      },
    );
    const output = child.stdout + child.stderr;
    if (child.status !== 0) throw new Error(output);
    return {
      ...JSON.parse(child.stdout.trim().split("\n").pop() as string),
      output,
    };
  }

  it("loads every package that is installed, and warns of none", () => {
    for (const name of Object.values(MIDDLEWARE_REGISTRY))
      install(name, { "index.js": WORKS });
    installEngines();

    const { middleware, render, output } = start();

    expect(middleware).toEqual(
      Object.fromEntries(
        Object.keys(MIDDLEWARE_REGISTRY).map((name) => [name, "function"]),
      ),
    );
    expect(render).toEqual({
      ejs: "ready",
      pug: "ready",
      hbs: "ready",
      react: "ready",
      component: expect.stringContaining("hello"),
    });
    expect(output).toContain("Hot reload enabled");
    expect(output).not.toMatch(/EXP4011|not installed|not found|Failed/);
  });

  it("says which packages are missing", () => {
    const { middleware, render, output } = start();

    expect(new Set(Object.values(middleware))).toEqual(new Set(["object"]));
    expect(output).toContain("EXP4011");
    for (const name of ["helmet", "cors", "express-rate-limit"])
      expect(output).toContain(`npm install ${name}`);
    expect(render.ejs).toContain("not installed");
    expect(output).toContain("React packages not found");
  });

  it("does not call a package missing that is there and does not load", () => {
    for (const name of ["cors", "express-rate-limit"])
      install(name, { "index.js": WORKS });
    install("helmet", { "index.js": "throw new Error('broken helmet');" });
    // Exports nothing to `require`.
    install("morgan", {
      "package.json": '{"name":"morgan","exports":{"import":"./index.mjs"}}',
      "index.mjs": "export default () => () => {};",
    });
    installEngines();
    install("ejs", { "index.js": "throw new Error('broken ejs');" });
    install("react", { "index.js": "throw new Error('broken react');" });

    const { middleware, render, output } = start();

    expect(middleware).toMatchObject({ helmet: "object", morgan: "object" });
    expect(output).toMatch(/Failed to load middleware \[helmet\].*broken/);
    expect(output).toContain("Failed to load middleware [morgan]");
    expect(output).not.toMatch(/EXP4011|not found\. Install/);
    expect(render.ejs).toMatch(/is installed, but could not .*broken ejs/);
    expect(render.react).toMatch(/is installed, but could not .*broken react/);
  });
});
