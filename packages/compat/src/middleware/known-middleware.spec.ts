// The framework knows a middleware of helmet or cors without its name, which
// helmet 9 does not give, and without calling it.

import type { RequestHandler } from "express";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  headerPackageOf,
  markMiddleware,
  middlewareNameOf,
} from "./known-middleware";
import { Middleware } from "./middleware-service";

type Factory = (options?: object) => RequestHandler;

const helmetOf = (major: string): Factory =>
  jest.requireActual(`helmet-${major}`);

let folder: string;

/** Makes the working directory one where this major is installed. */
function installHelmet(major: string): Factory {
  symlinkSync(
    join(__dirname, "../../node_modules", `helmet-${major}`),
    join(folder, "node_modules", "helmet"),
    "junction",
  );
  return helmetOf(major);
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "known-middleware-"));
  mkdirSync(join(folder, "node_modules"));
  jest.spyOn(process, "cwd").mockReturnValue(folder);
});

afterEach(() => {
  jest.restoreAllMocks();
  rmSync(folder, { recursive: true });
});

describe("the package of a middleware", () => {
  it.each(["8", "9"])("is helmet, for what helmet %s made", (major) => {
    const helmet = installHelmet(major);
    expect(headerPackageOf(helmet())).toBe("helmet");
    expect(headerPackageOf(helmet({ hsts: false }))).toBe("helmet");
    expect(middlewareNameOf(helmet())).toBe("helmetMiddleware");
  });

  it("is cors, for what cors made", () => {
    expect(headerPackageOf(jest.requireActual<Factory>("cors")())).toBe("cors");
  });

  it("is found beside the script that was started, too", () => {
    const helmet = installHelmet("9");
    jest.spyOn(process, "cwd").mockReturnValue(tmpdir());
    const [, script] = process.argv;
    process.argv[1] = join(folder, "main.js");
    try {
      expect(headerPackageOf(helmet())).toBe("helmet");
    } finally {
      process.argv[1] = script;
    }
  });

  it("is what the framework marked, where no installed one is found", () => {
    const middleware = helmetOf("9")();
    expect(headerPackageOf(middleware)).toBeUndefined();
    expect(middlewareNameOf(middleware)).toBe("");
    expect(headerPackageOf(markMiddleware(middleware, "helmet"))).toBe(
      "helmet",
    );
    expect(headerPackageOf(markMiddleware(() => {}, "morgan"))).toBeUndefined();
  });

  it("is unknown for any other, which is not called", () => {
    installHelmet("9");
    const called = jest.fn();
    function helmetMiddleware(): void {
      called("a middleware of the application, with the name helmet 8 gave");
      called("and a text long enough to be compared with that of the package");
      called("so that only what it is made of tells the two from each other");
    }
    for (const other of [
      helmetMiddleware,
      () => called(),
      undefined,
      null,
      { use: called },
    ]) {
      expect(headerPackageOf(other)).toBeUndefined();
    }
    expect(called).not.toHaveBeenCalled();
  });
});

describe.each(["8", "9"])("the pipeline with add(helmet()) of %s", (major) => {
  it("shows helmet by its name, as security", () => {
    const helmet = installHelmet(major);
    const middleware = new Middleware();
    middleware.add(helmet());
    expect(middleware.getPipelineInfo().entries[0]).toMatchObject({
      name: "helmetMiddleware",
      category: "security",
    });
    expect(middleware.visualizePipeline()).toMatch(
      /helmetMiddleware +\[security\]/,
    );
    const table = jest.spyOn(console, "table").mockImplementation(() => {});
    middleware.add({ path: "/a", middlewares: [helmet()] });
    middleware.viewMiddlewarePipeline();
    expect(table.mock.calls[0][0]).toMatchObject([
      { middleware: "helmetMiddleware" },
      { middleware: "[helmetMiddleware]" },
    ]);
  });

  it("does not advise to add helmet in production", () => {
    const helmet = installHelmet(major);
    const environment = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const middleware = new Middleware();
      const advice = (): string =>
        JSON.stringify(middleware.getRecommendations());
      expect(advice()).toContain("Helmet");
      middleware.add(helmet());
      expect(advice()).not.toContain("Helmet");
    } finally {
      process.env.NODE_ENV = environment;
    }
  });
});
