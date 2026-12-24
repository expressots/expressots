// What the caller reads when an upload fails, and what the log holds. multer is
// no dependency of the adapter, so a stand-in does what multer does with the
// errors: it pipes the request into a parser, asks the filter, hands the file to
// the storage, and passes on the first error it sees, wherever it sees it.

import "reflect-metadata";
import { AppError, CreateModule, Logger } from "@expressots/core";
import type { Request, RequestHandler } from "express";
import { createWriteStream, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline, Readable, Writable } from "node:stream";

jest.mock("./express-utils/resolver-multer", () => {
  class MulterError extends Error {}

  const diskStorage = ({ destination }: { destination: string }) => ({
    _handleFile(_req: Request, file: { stream: Readable }, done: (error?: Error | null) => void) {
      pipeline(file.stream, createWriteStream(join(destination, "file")), done);
    },
    _removeFile() {},
  });

  const multer = (options: Record<string, any>) => ({
    single:
      (field: string): RequestHandler =>
      (req, _res, next) => {
        const form = req.get("x-form");
        // busboy's constructor throws, and multer passes that on at once.
        if (form === "unreadable") return next(new Error("Multipart: Boundary not found"));

        let over = false;
        const finish = (error?: unknown) => {
          if (over) return;
          over = true;
          req.unpipe(parser);
          req.resume();
          next(error);
        };
        const stream = new Readable({ read() {} });
        const parser = new Writable({
          write(chunk, _encoding, done) {
            // busboy emits this one and stays open.
            if (form === "malformed") this.emit("error", new Error("Malformed part header"));
            stream.push(chunk);
            done();
          },
          final(done) {
            if (form === "cut off") return done(new Error("Unexpected end of form"));
            stream.push(null);
            done();
          },
          // As busboy does: the file's stream gets the parser's own error.
          destroy(error, done) {
            if (error) stream.destroy(error);
            done(error);
          },
        });
        parser.on("error", finish);
        stream.on("error", finish);

        const file = { fieldname: req.get("x-field") ?? field, stream };
        if (file.fieldname !== field) return finish(new MulterError("Unexpected file field"));
        const filter =
          options.fileFilter ?? ((_r: unknown, _f: unknown, cb: any) => cb(null, true));
        filter(req, file, (refused: unknown) => {
          if (refused) return finish(refused);
          const storage =
            options.storage ??
            (options.dest && diskStorage({ destination: options.dest as string }));
          if (storage) storage._handleFile(req, file, finish);
          else stream.on("end", () => finish()).resume();
        });
        req.pipe(parser);
      },
  });
  return { packageResolver: () => Object.assign(multer, { diskStorage, MulterError }) };
});

import { AppExpress } from "./application-express";
import { controller, FileUpload, Post, type StorageEngine } from "./express-utils/decorators";

const SECRET = "connect ECONNREFUSED 10.0.0.7:9000 bucket=private";
const FIXED = "The upload could not be saved.";
const AVATAR = { fieldName: "avatar" };

const folder = mkdtempSync(join(tmpdir(), "expressots-upload-"));
const removed = mkdtempSync(join(tmpdir(), "expressots-upload-"));

/** A storage that fails once the first bytes of the file have arrived. */
const failsWith = (
  fail: (done: (error?: Error | null) => void, stream: Readable) => unknown,
): StorageEngine => ({
  _handleFile: (_req, file, done) => {
    const { stream } = file as unknown as { stream: Readable };
    stream.once("data", () => fail(done, stream));
  },
  _removeFile: (_req, _file, done) => done(null),
});

const refuses = (error: Error) => ({
  dest: folder,
  fileFilter: (_req: Request, _file: unknown, done: (e: Error | null, ok: boolean) => void) =>
    done(error, false),
});

@controller("/upload")
class UploadController {
  @Post("/memory") @FileUpload(AVATAR) memory() {
    return { saved: true };
  }
  @Post("/disk") @FileUpload(AVATAR, { dest: folder }) disk() {
    return { saved: true };
  }
  @Post("/images") @FileUpload(AVATAR, refuses(new Error("Only images"))) images() {}
  @Post("/plan")
  @FileUpload(AVATAR, refuses(new AppError("Your plan has no uploads", 402)))
  plan() {}

  @Post("/no-folder") @FileUpload(AVATAR, { dest: removed }) noFolder() {}
  @Post("/calls-back")
  @FileUpload(AVATAR, { storage: failsWith((done) => done(new Error(SECRET))) })
  callsBack() {}
  // What `pipeline()` does: the error is on the file's stream before the callback.
  @Post("/on-the-stream")
  @FileUpload(AVATAR, { storage: failsWith((_done, stream) => stream.destroy(new Error(SECRET))) })
  onTheStream() {}
  @Post("/throws")
  @FileUpload(AVATAR, {
    storage: {
      _handleFile() {
        throw new Error(SECRET);
      },
      _removeFile() {},
    },
  })
  throws() {}
  @Post("/rejects")
  @FileUpload(AVATAR, {
    storage: {
      async _handleFile() {
        await new Promise((done) => setTimeout(done, 5));
        throw new Error(SECRET);
      },
      _removeFile() {},
    },
  })
  rejects() {}
  @Post("/quota")
  @FileUpload(AVATAR, { storage: failsWith((done) => done(new AppError("Quota used up", 507))) })
  quota() {}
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

describe("an upload that fails", () => {
  let app: App;
  let server: Server;
  let logged: jest.SpyInstance;

  beforeAll(async () => {
    rmSync(removed, { recursive: true });
    app = new App();
    server = createServer(await app.getRequestListener());
    await new Promise<void>((done) => server.listen(0, done));
  });
  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
  });
  afterEach(() => logged.mockRestore());
  afterAll(async () => {
    await new Promise((done) => server.close(done));
    await app.stop();
    rmSync(folder, { recursive: true });
  });

  const upload = async (path: string, headers: Record<string, string> = {}, body = "bytes") => {
    const { port } = server.address() as AddressInfo;
    const answer = await fetch(`http://127.0.0.1:${port}/upload/${path}?token=t0ken`, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(3000),
    });
    return { status: answer.status, body: await answer.json() };
  };

  it.each(["memory", "disk"])("saves a file that has nothing wrong: %s", async (path) => {
    expect(await upload(path)).toEqual({ status: 201, body: { saved: true } });
  });

  it.each([
    ["multer's own error", "disk", { "x-field": "other" }, "Unexpected file field"],
    ["an Error of the fileFilter", "images", {}, "Only images"],
    ["an AppError of the fileFilter", "plan", {}, "Your plan has no uploads"],
    [
      "a form that cannot be read",
      "disk",
      { "x-form": "unreadable" },
      "Multipart: Boundary not found",
    ],
    ["a form cut off, in memory", "memory", { "x-form": "cut off" }, "Unexpected end of form"],
    // The storage is given the parser's error too, and passes it on.
    ["a form cut off, on disk", "disk", { "x-form": "cut off" }, "Unexpected end of form"],
    ["a malformed form, on disk", "disk", { "x-form": "malformed" }, "Malformed part header"],
    ["an AppError of the storage", "quota", {}, "Quota used up"],
  ])("tells the caller %s, word for word", async (_case, path, headers, error) => {
    expect(await upload(path, headers as Record<string, string>)).toEqual({
      status: 400,
      body: { error },
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    ["no-folder", "ENOENT"],
    ["calls-back", SECRET],
    ["on-the-stream", SECRET],
    ["throws", SECRET],
    ["rejects", SECRET],
  ])("answers a fixed sentence and logs the cause: %s", async (path, cause) => {
    // More than one chunk, so the storage fails while the body is on its way.
    expect(await upload(path, {}, "x".repeat(1_000_000))).toEqual({
      status: 400,
      body: { error: FIXED },
    });
    expect(logged).toHaveBeenCalledTimes(1);
    const [message, context, error] = logged.mock.calls[0];
    expect(message).toBe(`POST /upload/${path}: the file in field "avatar" could not be saved`);
    expect(context).toBe("file-upload");
    expect(error.message).toContain(cause);
    expect(error.stack).toContain(cause);
  });
});
