// What the caller reads when an upload fails, and what the log holds. multer is
// no dependency of the adapter, so a stand-in does what multer does with the
// errors: it pipes the request into a parser, asks the filter, hands the file to
// the storage, and passes on the first error it sees, wherever it sees it, once
// the request is read. A "|" in the body starts the form's next file.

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

  type Option = (req: Request, file: unknown, done: (e: unknown, text?: any) => void) => void;
  let stored = 0;
  class DiskStorage {
    getDestination: Option;
    getFilename: Option;
    constructor({ destination, filename }: { destination?: string | Option; filename?: Option }) {
      this.getDestination =
        typeof destination === "function" ? destination : (_r, _f, done) => done(null, destination);
      this.getFilename = filename ?? ((_r, _f, done) => done(null, `file-${stored++}`));
    }
    _handleFile(req: Request, file: { stream: Readable }, done: (error?: unknown) => void) {
      this.getDestination(req, file, (error, folder) => {
        if (error) return done(error);
        this.getFilename(req, file, (failed, name) => {
          if (failed) return done(failed);
          pipeline(file.stream, createWriteStream(join(folder, name)), done);
        });
      });
    }
    _removeFile() {}
  }
  const diskStorage = (options: any) => new DiskStorage(options);

  const multer = (options: Record<string, any>) => {
    const storage = options.storage ?? (options.dest && diskStorage({ destination: options.dest }));
    const filter =
      options.fileFilter ?? ((_r: unknown, _f: unknown, done: any) => done(null, true));
    const read =
      (field: string): RequestHandler =>
      (req, _res, next) => {
        const form = req.get("x-form");
        // busboy's constructor throws, and multer passes that on at once.
        if (form === "unreadable") return next(new Error("Multipart: Boundary not found"));

        let over = false;
        let unsettled = 0;
        let stream: Readable;
        const fail = (error: unknown) => {
          if (over) return;
          over = true;
          req.unpipe(parser);
          req.resume();
          if (req.readableEnded) next(error);
          else req.once("end", () => next(error));
        };
        const settle = (error?: unknown) => {
          unsettled--;
          if (error) return fail(error);
          complete();
        };
        const complete = () => {
          if (over || unsettled > 0 || !parser.writableFinished) return;
          over = true;
          next();
        };
        const openFile = () => {
          const file = {
            fieldname: req.get("x-field") ?? field,
            stream: new Readable({ read() {} }),
          };
          stream = file.stream;
          stream.on("error", fail);
          if (file.fieldname !== field) return fail(new MulterError("Unexpected file field"));
          unsettled++;
          filter(req, file, (refused: unknown) => {
            if (refused || over) return settle(refused);
            if (storage) storage._handleFile(req, file, settle);
            else file.stream.on("end", () => settle()).resume();
          });
        };
        const parser = new Writable({
          write(chunk, _encoding, done) {
            if (form === "malformed") {
              // busboy emits these and stays open.
              this.emit("error", new Error("Malformed part header"));
              this.emit("error", new Error("Malformed part header"));
            }
            chunk
              .toString()
              .split("|")
              .forEach((bytes: string, index: number) => {
                if (index > 0) {
                  stream.push(null);
                  openFile();
                }
                stream.push(bytes);
              });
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
        parser.on("error", fail);
        parser.on("finish", complete);
        openFile();
        req.pipe(parser);
      };
    return { single: read, array: read };
  };
  return { packageResolver: () => Object.assign(multer, { diskStorage, MulterError }) };
});

import { AppExpress } from "./application-express";
import {
  controller,
  FileUpload,
  Post,
  type FileFilterCallback,
  type StorageEngine,
} from "./express-utils/decorators";
import { packageResolver } from "./express-utils/resolver-multer";

const SECRET = "connect ECONNREFUSED 10.0.0.7:9000 bucket=private";
const FIXED = "The upload could not be processed.";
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

const THREE = { fieldName: "avatar", maxCount: 3 };
const soon = () => new Promise((done) => setTimeout(done, 5));

/** Accept the files of a form, but for the one at `place`, which `answer` answers. */
const filterAt = (place: number, answer: (done: FileFilterCallback) => unknown) => ({
  dest: folder,
  fileFilter: (req: Request, _file: unknown, done: FileFilterCallback) => {
    const seen = req as unknown as { seen?: number };
    seen.seen = (seen.seen ?? 0) + 1;
    // Returned, as an async filter returns its promise.
    return (seen.seen === place ? answer(done) : done(null, true)) as void;
  },
});
const throws = (error: unknown) => () => {
  throw error;
};

const disk = (options: Record<string, unknown>): { storage: StorageEngine } => ({
  storage: packageResolver("multer").diskStorage({ destination: folder, ...options }),
});
const folderLater = (_req: unknown, _file: unknown, done: (e: null, folder: string) => void) =>
  void setTimeout(() => done(null, folder), 5);

let count = 0;

@controller("/filter")
class FilterController {
  @Post("/throws-at-1") @FileUpload(THREE, filterAt(1, throws(new Error(SECRET)))) a() {}
  @Post("/throws-at-2") @FileUpload(THREE, filterAt(2, throws(new Error(SECRET)))) b() {}
  @Post("/rejects-at-1")
  @FileUpload(THREE, filterAt(1, () => soon().then(throws(new Error(SECRET)))))
  c() {}
  @Post("/rejects-at-2")
  @FileUpload(THREE, filterAt(2, () => soon().then(throws(new Error(SECRET)))))
  d() {}
  @Post("/in-memory")
  @FileUpload(THREE, { fileFilter: throws(new Error(SECRET)) })
  e() {}
  @Post("/throws-app-error")
  @FileUpload(THREE, filterAt(2, throws(new AppError("Your plan has no uploads", 402))))
  f() {}
  @Post("/rejects-app-error")
  @FileUpload(
    THREE,
    filterAt(1, () => soon().then(throws(new AppError("Your plan has no uploads", 402)))),
  )
  g() {}
  @Post("/accepts-then-throws")
  @FileUpload(
    THREE,
    filterAt(1, (done) => {
      done(null, true);
      throw new Error(SECRET);
    }),
  )
  h() {
    return { saved: true };
  }
  @Post("/refuses-then-rejects")
  @FileUpload(
    THREE,
    filterAt(1, async (done) => {
      done(new Error("Only images"), false);
      throw new Error(SECRET);
    }),
  )
  i() {}
  @Post("/fails-for-each")
  @FileUpload(THREE, {
    fileFilter: () => {
      throw new Error(`${SECRET} ${++count}`);
    },
  })
  j() {}
  @Post("/refuses-the-rest")
  @FileUpload(THREE, {
    dest: folder,
    fileFilter: (_req, _file, done) =>
      ++count === 1 ? done(null, true) : done(new Error(`Refused ${count}`), false),
  })
  k() {}

  @Post("/destination-rejects")
  @FileUpload(THREE, disk({ destination: () => soon().then(throws(new Error(SECRET))) }))
  l() {}
  @Post("/filename-throws")
  @FileUpload(THREE, disk({ destination: folderLater, filename: throws(new Error(SECRET)) }))
  m() {}
  @Post("/filename-is-no-path")
  @FileUpload(
    THREE,
    disk({
      destination: folderLater,
      filename: (_r: unknown, _f: unknown, done: (e: null, name: string) => void) =>
        done(null, "a\0b"),
    }),
  )
  n() {}
}

@controller("/upload")
class UploadController {
  @Post("/memory") @FileUpload(AVATAR) memory() {
    return { saved: true };
  }
  @Post("/disk") @FileUpload(AVATAR, { dest: folder }) disk() {
    return { saved: true };
  }
  @Post("/images") @FileUpload(AVATAR, refuses(new Error("Only images"))) images() {}
  @Post("/exposed")
  @FileUpload(
    AVATAR,
    refuses(Object.assign(new Error("Only photos"), { status: 415, expose: true })),
  )
  exposed() {}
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
  private readonly modules = this.configContainer([
    CreateModule([UploadController, FilterController]),
  ]);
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
    const route = path.includes("/") ? path : `upload/${path}`;
    const answer = await fetch(`http://127.0.0.1:${port}/${route}?token=t0ken`, {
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

  describe("in production", () => {
    const environment = process.env.NODE_ENV;
    beforeEach(() => (process.env.NODE_ENV = "production"));
    afterEach(() => (process.env.NODE_ENV = environment));

    // In memory no storage of the application was at work before the filter.
    it.each([
      ["upload/images", "bytes"],
      ["filter/refuses-the-rest", "1|2|3"],
    ])("withholds and logs an Error of the fileFilter: %s", async (path, body) => {
      count = 0;
      expect(await upload(path, {}, body)).toEqual({ status: 400, body: { error: FIXED } });
      expect(logged.mock.calls).toEqual([
        [
          `POST /${path}: the fileFilter failed for the file in field "avatar"`,
          "file-upload",
          expect.objectContaining({ message: expect.stringMatching(/^Only images$|^Refused 2$/) }),
        ],
      ]);
    });

    it.each([
      ["an AppError of the fileFilter", "plan", {}, "Your plan has no uploads"],
      ["an Error with expose: true", "exposed", {}, "Only photos"],
      ["multer's own error", "disk", { "x-field": "other" }, "Unexpected file field"],
      ["a form cut off", "disk", { "x-form": "cut off" }, "Unexpected end of form"],
    ])("tells the caller %s", async (_case, path, headers, error) => {
      expect(await upload(path, headers as Record<string, string>)).toEqual({
        status: 400,
        body: { error },
      });
      expect(logged).not.toHaveBeenCalled();
    });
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
    expect(message).toBe(`POST /upload/${path}: the storage failed for the file in field "avatar"`);
    expect(context).toBe("file-upload");
    expect(error.message).toContain(cause);
    expect(error.stack).toContain(cause);
  });

  describe("a form of three files", () => {
    const FILES = `one|${"2".repeat(500_000)}|three`;

    beforeEach(() => (count = 0));
    // Whatever happened to a form, the application answers the next one.
    afterEach(async () => {
      expect(await upload("disk")).toEqual({ status: 201, body: { saved: true } });
    });

    it.each([
      ["throws-at-1", "fileFilter", SECRET],
      ["throws-at-2", "fileFilter", SECRET],
      ["rejects-at-1", "fileFilter", SECRET],
      ["rejects-at-2", "fileFilter", SECRET],
      ["in-memory", "fileFilter", SECRET],
      ["destination-rejects", "storage", SECRET],
      ["filename-throws", "storage", SECRET],
      ["filename-is-no-path", "storage", "null bytes"],
    ])("answers a fixed sentence and logs the cause: %s", async (path, part, cause) => {
      expect(await upload(`filter/${path}`, {}, FILES)).toEqual({
        status: 400,
        body: { error: FIXED },
      });
      expect(logged.mock.calls).toEqual([
        [
          `POST /filter/${path}: the ${part} failed for the file in field "avatar"`,
          "file-upload",
          expect.objectContaining({ stack: expect.stringContaining(cause) }),
        ],
      ]);
    });

    it.each(["throws-app-error", "rejects-app-error"])(
      "tells the caller an AppError, word for word: %s",
      async (path) => {
        expect(await upload(`filter/${path}`, {}, FILES)).toEqual({
          status: 400,
          body: { error: "Your plan has no uploads" },
        });
        expect(logged).not.toHaveBeenCalled();
      },
    );

    it.each([
      ["accepts-then-throws", { status: 201, body: { saved: true } }],
      ["refuses-then-rejects", { status: 400, body: { error: "Only images" } }],
    ])("keeps the filter's answer, and logs what follows it: %s", async (path, answer) => {
      expect(await upload(`filter/${path}`, {}, FILES)).toEqual(answer);
      expect(logged.mock.calls).toEqual([
        [
          `POST /filter/${path}: the fileFilter failed for the file in field "avatar" after it had called back`,
          "file-upload",
          expect.objectContaining({ message: SECRET }),
        ],
      ]);
    });

    it("reports the first of several failures", async () => {
      expect((await upload("filter/fails-for-each", {}, "1|2|3")).body).toEqual({ error: FIXED });
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0][2].message).toBe(`${SECRET} 1`);
    });

    it("tells the caller the first of several refusals", async () => {
      expect((await upload("filter/refuses-the-rest", {}, "1|2|3")).body).toEqual({
        error: "Refused 2",
      });
      expect(logged).not.toHaveBeenCalled();
    });
  });
});
