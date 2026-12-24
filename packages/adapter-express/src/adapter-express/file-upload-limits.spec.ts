// The limits of Middleware.upload() count for @FileUpload(). The applications
// start as real ones do: the controller is imported first, and
// configureServices() sets the limits after that. multer is no dependency of the
// adapter, so a stand-in applies the limits with multer's own messages.

import "reflect-metadata";
import { clearGlobalUploadConfig, CreateModule, Logger } from "@expressots/core";
import type { Request, RequestHandler } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const mockBuilt = jest.fn();

// A form is `file=bytes&text=value`: a part named "file" is a file.
jest.mock("./express-utils/resolver-multer", () => {
  class MulterError extends Error {}

  const multer = (options: { limits?: Record<string, number>; dest?: string }) => {
    const limits = options.limits ?? {};
    mockBuilt(limits);
    for (const [name, limit] of Object.entries(limits)) {
      if (limit === undefined) continue; // multer: not a limit
      if (!Number.isInteger(limit)) throw new TypeError(`Expected limits.${name} to be an integer`);
    }
    const read = (): RequestHandler => (req, _res, next) => {
      const chunks: Array<Buffer> = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        const parts = [...new URLSearchParams(Buffer.concat(chunks).toString())];
        const files = parts.filter(([name]) => name === "file");
        const { fileSize = Infinity, files: most = Infinity, fields = Infinity } = limits;
        if (files.some(([, bytes]) => bytes.length > fileSize)) {
          return next(new MulterError("File too large"));
        }
        if (files.length > most) return next(new MulterError("Too many files"));
        if (parts.length - files.length > fields) return next(new MulterError("Too many fields"));
        Object.assign(req, { inMemory: !options.dest, files });
        next();
      });
    };
    return { array: read };
  };
  return { packageResolver: () => Object.assign(multer, { MulterError, diskStorage: () => ({}) }) };
});

import { AppExpress } from "./application-express";
import { controller, FileUpload, Post, request } from "./express-utils/decorators";

const FILES = { fieldName: "file", maxCount: 9 };
const saved = (req: Request) => ({ inMemory: (req as unknown as { inMemory: boolean }).inMemory });

@controller("/upload")
class UploadController {
  @Post("/open") @FileUpload(FILES) open(@request() req: Request) {
    return saved(req);
  }
  @Post("/larger") @FileUpload(FILES, { limits: { fileSize: 20 } }) larger(
    @request() req: Request,
  ) {
    return saved(req);
  }
  @Post("/smaller") @FileUpload(FILES, { limits: { fileSize: 5 } }) smaller(
    @request() req: Request,
  ) {
    return saved(req);
  }
  @Post("/unset") @FileUpload(FILES, { limits: { fileSize: undefined } }) unset(
    @request() req: Request,
  ) {
    return saved(req);
  }
}

type Config = Parameters<AppExpress["Middleware"]["upload"]>[0];

const running: Array<() => Promise<void>> = [];

/** Start an application whose configureServices() calls Middleware.upload(). */
async function start(config?: Config) {
  class App extends AppExpress {
    private readonly modules = this.configContainer([CreateModule([UploadController])]);
    globalConfiguration(): void {
      void this.modules;
    }
    async configureServices(): Promise<void> {
      if (config) this.Middleware.upload(config);
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  const app = new App();
  const server: Server = createServer(await app.getRequestListener());
  await new Promise<void>((done) => server.listen(0, done));
  running.push(async () => {
    await new Promise((done) => server.close(done));
    await app.stop();
  });
  return async (route: string, form: string) => {
    const { port } = server.address() as AddressInfo;
    const answer = await fetch(`http://127.0.0.1:${port}/upload/${route}`, {
      method: "POST",
      body: form,
    });
    return { status: answer.status, body: await answer.json() };
  };
}

const bytes = (size: number) => `file=${"x".repeat(size)}`;
const SAVED = { status: 201, body: { inMemory: true } };
const refused = (error: string) => ({ status: 400, body: { error } });
const FIXED = refused("The upload could not be processed.");

describe("the limits of @FileUpload()", () => {
  let logged: jest.SpyInstance;

  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    // multer is not installed here, and Middleware.upload() says so.
    jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  });
  afterEach(async () => {
    for (const stop of running.splice(0)) await stop();
    clearGlobalUploadConfig();
    jest.restoreAllMocks();
  });

  /** What was logged about uploads. */
  const uploadsLogged = () => logged.mock.calls.filter(([, context]) => context === "file-upload");

  it.each([
    ["within them", `${bytes(10)}&${bytes(10)}&a=1`, SAVED],
    ["fileSize", bytes(11), refused("File too large")],
    ["files", `${bytes(1)}&${bytes(1)}&${bytes(1)}`, refused("Too many files")],
    ["fields", `${bytes(1)}&a=1&b=2`, refused("Too many fields")],
  ])("only global: %s", async (_limit, form, answer) => {
    const post = await start({ limits: { fileSize: 10, files: 2, fields: 1 } });
    expect(await post("open", form)).toEqual(answer);
    expect(uploadsLogged()).toEqual([]);
  });

  it("only local", async () => {
    const post = await start();
    expect(await post("larger", `${bytes(20)}&${bytes(20)}&a=1&b=2`)).toEqual(SAVED);
    expect(await post("larger", bytes(21))).toEqual(refused("File too large"));
    expect(await post("open", bytes(5000))).toEqual(SAVED);
  });

  it("both: the local limit wins, name by name", async () => {
    const post = await start({ limits: { fileSize: 10, files: 1 } });
    expect(await post("larger", bytes(20))).toEqual(SAVED);
    expect(await post("larger", bytes(21))).toEqual(refused("File too large"));
    expect(await post("larger", `${bytes(1)}&${bytes(1)}`)).toEqual(refused("Too many files"));
    expect(await post("smaller", bytes(6))).toEqual(refused("File too large"));
  });

  it("both: a local limit that is not set leaves the global one", async () => {
    const post = await start({ limits: { fileSize: 10 } });
    expect(await post("unset", bytes(11))).toEqual(refused("File too large"));
  });

  it("takes nothing but the limits: the files stay in memory", async () => {
    const post = await start({ destination: "never-made/", limits: { fileSize: 10 } });
    expect(await post("open", bytes(10))).toEqual(SAVED);
  });

  it("builds multer once for the global limits, not for every request", async () => {
    const post = await start({ limits: { fileSize: 10 } });
    mockBuilt.mockClear();
    for (let sent = 0; sent < 3; sent++) await post("open", bytes(10));
    expect(mockBuilt).toHaveBeenCalledTimes(1);
  });

  it("answers a fixed sentence when multer refuses a limit, and logs why", async () => {
    const post = await start({ limits: { fileSize: 1.5 } });
    expect(await post("open", bytes(1))).toEqual(FIXED);
    expect(uploadsLogged()).toEqual([
      [
        "POST /upload/open: the limits given to Middleware.upload() or @FileUpload() cannot be used",
        "file-upload",
        expect.objectContaining({ message: "Expected limits.fileSize to be an integer" }),
      ],
    ]);
  });

  it("takes the limits from a function, and keeps the text of its error", async () => {
    const limits = ((req: Request) => {
      if (req.path.endsWith("smaller")) throw new Error("SECRET");
      return { fileSize: 10 };
    }) as unknown as { fileSize: number };
    const post = await start({ limits });
    expect(await post("open", bytes(11))).toEqual(refused("File too large"));
    expect(await post("larger", bytes(11))).toEqual(SAVED);
    expect(await post("smaller", bytes(1))).toEqual(FIXED);
    expect(uploadsLogged()).toEqual([
      [expect.any(String), "file-upload", expect.objectContaining({ message: "SECRET" })],
    ]);
  });

  it("has one configuration for the process: the last application sets it", async () => {
    const first = await start({ limits: { fileSize: 10 } });
    expect(await first("open", bytes(11))).toEqual(refused("File too large"));

    const second = await start({ limits: { fileSize: 100 } });
    expect(await second("open", bytes(100))).toEqual(SAVED);
    expect(await second("open", bytes(101))).toEqual(refused("File too large"));
    expect(await first("open", bytes(11))).toEqual(SAVED);

    clearGlobalUploadConfig();
    expect(await first("open", bytes(5000))).toEqual(SAVED);
  });
});
