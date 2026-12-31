// The body of a request is read once, so a route with two upload handlers
// refuses every form. The controller says so when it is declared.

import "reflect-metadata";
import { Logger } from "@expressots/core";
import type { RequestHandler } from "express";

jest.mock("./express-utils/resolver-multer", () => ({
  packageResolver: () => () => ({ single: () => () => {}, fields: () => () => {} }),
}));

import { controller, FileUpload, Get, Post } from "./express-utils/decorators";

/** What `upload.single("a")` of multer gives: the name is multer's. */
const single: RequestHandler = function multerMiddleware() {};
const other: RequestHandler = function other() {};
const A = { fieldName: "a" };
const B = { fieldName: "b" };

describe("a second upload handler on one route", () => {
  let warned: jest.SpyInstance;
  beforeEach(() => {
    warned = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  });
  afterEach(() => warned.mockRestore());

  it("is named with its route, wherever the two are", () => {
    @controller("/two")
    class Two {
      @Post("/decorators") @FileUpload(A) @FileUpload(B) decorators() {}
      @FileUpload(A) @Post("/above") @FileUpload(B) above() {}
      @Post("/mixed", single) @FileUpload(A) mixed() {}
      @Post("/middleware", single, other, single) middleware() {}
    }
    expect(warned.mock.calls.map(([message]) => message.split(" has ")[0])).toEqual([
      'Two.decorators (POST "/decorators")',
      'Two.above (POST "/above")',
      'Two.mixed (POST "/mixed")',
      'Two.middleware (POST "/middleware")',
    ]);
    expect(warned).toHaveBeenCalledWith(
      expect.stringMatching(/has 2 upload handlers\..*Use one, .*@FileUpload\(\[/),
      "file-upload",
    );
    expect(Two).toBeDefined();
  });

  it("counts the one of the controller, also for an inherited route", () => {
    class Base {
      @Post("/inherited") @FileUpload(A) inherited() {}
      @Post("/replaced") @FileUpload(A) replaced() {}
    }
    @controller("/all", single)
    class All extends Base {
      @Post("/own", single) own() {}
      @Get("/none") none() {}
      override replaced() {}
    }
    expect(warned.mock.calls.map(([message]) => message.split(" (")[0])).toEqual([
      "All.own",
      "All.inherited",
    ]);
    expect(All).toBeDefined();
  });

  it("nothing is said of one for each route", () => {
    @controller("/one", other)
    class One {
      @Post("/a") @FileUpload([A, B]) a() {}
      @Post("/b", single) b() {}
      @Get("/c") c() {}
    }
    @controller("/empty")
    class Empty {}
    expect(warned).not.toHaveBeenCalled();
    expect([One, Empty]).toHaveLength(2);
  });
});
