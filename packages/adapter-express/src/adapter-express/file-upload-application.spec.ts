// The body of a request is read once: beside an upload handler of the whole
// application, one of a route refuses every form. The start says so.

import "reflect-metadata";
import { CreateModule, Logger, type MiddlewareOptions } from "@expressots/core";
import type { RequestHandler } from "express";

jest.mock("./express-utils/resolver-multer", () => ({
  packageResolver: () => () => ({ single: () => () => {}, fields: () => () => {} }),
}));

import { AppExpress } from "./application-express";
import { controller, FileUpload, Get, Post } from "./express-utils/decorators";

/** What `upload.single("a")` of multer gives: the name is multer's. */
const upload = (): RequestHandler =>
  function multerMiddleware(_req, _res, next) {
    next();
  };

@controller("/photos")
class PhotoController {
  @Post("/") @FileUpload({ fieldName: "a" }) add() {}
  @Get("/") list() {}
}

@controller("/files", upload())
class FileController {
  @Post("/:id") add() {}
}

/** The warnings about uploads of an application that adds these. */
async function warningsOf(...added: Array<MiddlewareOptions>): Promise<Array<string>> {
  const warned = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  class App extends AppExpress {
    private readonly modules = this.configContainer([
      CreateModule([PhotoController, FileController]),
    ]);
    globalConfiguration(): void {
      void this.modules;
      this.setGlobalRoutePrefix("/api");
    }
    async configureServices(): Promise<void> {
      for (const one of added) this.Middleware.add(one);
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  const app = new App();
  try {
    await app.getRequestListener();
    return warned.mock.calls
      .filter(([, context]) => context === "file-upload")
      .map(([message]) => message);
  } finally {
    await app.stop();
    warned.mockRestore();
  }
}

describe("an upload handler of the application beside one on a route", () => {
  it("is named at the start with the routes and the fix", async () => {
    const warnings = await warningsOf(upload());
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("POST /api/photos (PhotoController.add)");
    expect(warnings[0]).toContain("POST /api/files/:id (FileController.add)");
    expect(warnings[0]).not.toContain("PhotoController.list");
    expect(warnings[0]).toMatch(/Keep one: take it out of this\.Middleware\.add\(\)/);
  });

  it("counts for the routes below its path only", async () => {
    const warnings = await warningsOf({ path: "/files", middlewares: [upload()] });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("runs for POST /api/files/:id (FileController.add), which has");
  });

  it("nothing is said when no route has both", async () => {
    expect(await warningsOf()).toEqual([]);
    expect(await warningsOf({ path: "/other", middlewares: [upload()] })).toEqual([]);
    expect(await warningsOf((_req, _res, next) => next())).toEqual([]);
  });
});
