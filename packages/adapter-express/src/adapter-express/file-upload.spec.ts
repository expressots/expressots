// @FileUpload() in a running application: one answer, sent once the upload and
// the handler are done. multer is no dependency of the adapter, so a stand-in
// calls back as it does: later, outside of the router's try.

import "reflect-metadata";
import { AppError, CreateModule } from "@expressots/core";
import type { Request, RequestHandler, Response } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

jest.mock("./express-utils/resolver-multer", () => ({
  packageResolver: () => () => ({
    single:
      (field: string): RequestHandler =>
      (req, _res, next) => {
        const chunks: Array<Buffer> = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          const text = Buffer.concat(chunks).toString();
          if (text === "too large") return next(new Error("File too large"));
          Object.assign(req, { file: { fieldname: field, originalname: text } });
          next();
        });
      },
  }),
}));

import { AppExpress } from "./application-express";
import { controller, FileUpload, Post, request, response } from "./express-utils/decorators";

const AVATAR = { fieldName: "avatar" };
const nameOf = (req: Request) =>
  (req as unknown as { file: { originalname: string } }).file.originalname;

@controller("/upload")
class UploadController {
  @Post("/value")
  @FileUpload(AVATAR)
  value(@request() req: Request) {
    return { name: nameOf(req) };
  }

  @Post("/later")
  @FileUpload(AVATAR)
  async later(@request() req: Request) {
    await new Promise((done) => setTimeout(done, 10));
    return { name: nameOf(req) };
  }

  @Post("/response")
  @FileUpload(AVATAR)
  own(@request() req: Request, @response() res: Response) {
    return res.status(202).json({ name: nameOf(req) });
  }

  @Post("/throws")
  @FileUpload(AVATAR)
  throws(@request() _req: Request) {
    throw new AppError("Not today", 418);
  }

  @Post("/rejects")
  @FileUpload(AVATAR)
  async rejects(@request() _req: Request) {
    throw new AppError("Not today", 418);
  }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([UploadController])]);
  globalConfiguration(): void {
    void this.modules;
  }
  async configureServices(): Promise<void> {}
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

describe("@FileUpload()", () => {
  let app: App;
  let server: Server;
  const unhandled = jest.fn();

  beforeAll(async () => {
    process.on("unhandledRejection", unhandled);
    app = new App();
    server = createServer(await app.getRequestListener());
    await new Promise<void>((done) => server.listen(0, done));
  });
  afterAll(async () => {
    process.off("unhandledRejection", unhandled);
    await new Promise((done) => server.close(done));
    await app.stop();
  });

  const upload = async (path: string, body = "me.png") => {
    const { port } = server.address() as AddressInfo;
    const answer = await fetch(`http://127.0.0.1:${port}/upload/${path}`, { method: "POST", body });
    const text = await answer.text();
    return { status: answer.status, body: text && JSON.parse(text) };
  };

  it.each([
    ["value", 201],
    ["later", 201],
    ["response", 202],
  ])("sends what the handler gives once the file is there: %s", async (path, status) => {
    expect(await upload(path)).toEqual({ status, body: { name: "me.png" } });
  });

  it("answers 400 to an upload multer refuses, without the response in the handler", async () => {
    expect(await upload("value", "too large")).toEqual({
      status: 400,
      body: { error: "File too large" },
    });
  });

  it.each(["throws", "rejects"])("passes an error on to the error handler: %s", async (path) => {
    expect((await upload(path)).status).toBe(418);
  });

  it("leaves no error that nobody handles", async () => {
    await new Promise((done) => setTimeout(done, 20));
    expect(unhandled).not.toHaveBeenCalled();
  });
});
