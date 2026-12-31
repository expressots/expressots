/** What `res.render()` gives an application with React, through Express. */
import type { Application } from "express";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ReactAdapter } from "../adapters/react-adapter";

// By its folder: this name is a mock in the tests of this package.
const express = jest.requireActual(
  path.dirname(require.resolve("express/package.json")),
);

const PACKAGES: Record<string, unknown> = {
  react: {
    createElement: (type: unknown, props: unknown) => ({ type, props }),
  },
  "react-dom": {},
  "react-dom/server": {
    renderToString: (element: any) => element.type(element.props),
  },
};

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "views-")));
  fs.writeFileSync(
    path.join(root, "home.js"),
    "module.exports = (props) => JSON.stringify(props);",
  );
  fs.writeFileSync(path.join(root, "mail.text"), "text");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

async function application(): Promise<Application> {
  const app: Application = express();
  app.set("views", root);
  app.engine("text", (_file, _options, done) => done(null, "another engine"));
  const adapter = new ReactAdapter();
  Object.assign(adapter, {
    logger: { info() {}, error() {} },
    resolvePackage: (name: string) => PACKAGES[name],
  });
  await adapter.setup(app, { viewsDir: root, ssr: { hydrate: false } });
  await adapter.setup(app, { viewsDir: root, ssr: { hydrate: false } });
  return app;
}

const render = (app: any, ...args: Array<unknown>): Promise<unknown> =>
  new Promise((resolve, reject) =>
    app.render(...args, (error: unknown, html: string) =>
      error ? reject(error) : resolve(html),
    ),
  );

describe("React through app.render()", () => {
  it("gives a component its data, and nothing of the locals", async () => {
    const app = await application();
    app.locals.secret = "of the application";
    const data = { name: "Ada", _locals: { secret: "of the answer" } };
    expect(await render(app, "home", data)).toBe('{"name":"Ada"}');
    expect(await render(app, "home")).toBe("{}");
  });

  it("gives an error to the callback", async () => {
    await expect(render(await application(), "missing")).rejects.toThrow(
      "missing",
    );
  });

  it("leaves the views of another engine to Express", async () => {
    const app = await application();
    expect(await render(app, "mail.text")).toBe("another engine");
    app.set("view engine", "text");
    expect(await render(app, "mail")).toBe("another engine");
  });
});
